-- Ponto.IA — Jornada salva "a partir de" uma data passa a valer dali em diante, mesmo que já houvesse
-- outra jornada agendada para depois (ex.: salva para 16/12 e depois corrigida para valer desde hoje).
--
-- O histórico é somente-inserção (private.bloquear_alteracao), então não dá para apagar a agendada.
-- Todas as consultas escolhem a jornada por "vigente_desde desc, criado_em desc"; por isso a nova
-- jornada é repetida em cada data agendada posterior: na mesma data, o registro mais novo vence.

create or replace function public.definir_jornada(
  p_funcionario   uuid,
  p_vigente_desde date,
  p_tipo          text,
  p_dias          jsonb,
  p_carga_min     integer,
  p_observacao    text default null
)
returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_f public.funcionarios;
  v_id uuid;
  v_data date;
begin
  if not private.pode_gerir_funcionario(p_funcionario) then
    raise exception 'Sem permissão para alterar a jornada deste funcionário.' using errcode = '42501';
  end if;
  select * into v_f from public.funcionarios where id = p_funcionario;
  if p_vigente_desde is null or p_vigente_desde < date '2020-01-01' or p_vigente_desde > current_date + 400 then
    raise exception 'Data de início da jornada inválida.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_dias) <> 'array' or jsonb_array_length(p_dias) <> 7 or not private.jornada_dias_validos(p_dias) then
    raise exception 'Horários da jornada inválidos. Confira entrada, intervalo e saída de cada dia.' using errcode = 'P0001';
  end if;

  -- Datas agendadas depois da nova data (antes de inserir, para não pegar a própria jornada).
  for v_data in
    select distinct j.vigente_desde from public.jornadas_funcionario j
     where j.funcionario_id = v_f.id and j.vigente_desde > p_vigente_desde
     order by 1
  loop
    insert into public.jornadas_funcionario (empresa_id, funcionario_id, vigente_desde, tipo, dias, carga_semanal_min, observacao, criado_por)
    values (v_f.empresa_id, v_f.id, v_data, p_tipo, p_dias, p_carga_min,
            'Substitui a jornada que estava agendada (alteração salva para valer desde ' || to_char(p_vigente_desde, 'DD/MM/YYYY') || ').', auth.uid());
  end loop;

  insert into public.jornadas_funcionario (empresa_id, funcionario_id, vigente_desde, tipo, dias, carga_semanal_min, observacao, criado_por)
  values (v_f.empresa_id, v_f.id, p_vigente_desde, p_tipo, p_dias, p_carga_min, nullif(trim(p_observacao), ''), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.definir_jornada(uuid, date, text, jsonb, integer, text) from public, anon;
grant execute on function public.definir_jornada(uuid, date, text, jsonb, integer, text) to authenticated;
