-- =============================================================================
-- Ponto.IA — Migration 016: escala de folgas (Fase 4 / Módulo B, Parte 1)
--
--   * Folgas por dia e por funcionário (planejamento do mês, editável até o mês
--     ser fechado). Complementa a jornada: dia sem horário na jornada já é folga
--     fixa; a escala marca folgas em dias que teriam trabalho (escala rotativa,
--     revezamento de sábados/domingos).
--   * Na apuração, folga da escala = dia de repouso: não vira falta; trabalho nele
--     é extra em folga (dobro), até a Parte 2 tratar a folga compensatória.
--   * Montam a escala: dono/admin/RH (com 2FA) e gestor da filial. Contador não.
--   * Conferência das regras (2 folgas/semana, 6 dias seguidos no máximo,
--     domingos 1x a cada 3 semanas no comércio / 4 nas demais) no painel, com o
--     mesmo verificador da skill escala-5x2-ec141.
-- =============================================================================

create table public.escala_folgas (
  id              uuid primary key default gen_random_uuid(),
  empresa_id      uuid not null references public.empresas(id) on delete restrict,
  funcionario_id  uuid not null,
  data            date not null,
  origem          text not null default 'manual' check (origem in ('manual', 'gerador')),
  criado_por      uuid,
  criado_em       timestamptz not null default now(),
  unique (funcionario_id, data),
  foreign key (empresa_id, funcionario_id) references public.funcionarios (empresa_id, id)
);
create index escala_folgas_empresa_data_idx on public.escala_folgas (empresa_id, data);

create trigger escala_folgas_auditoria after insert or delete on public.escala_folgas
  for each row execute function private.auditar();

create or replace function private.pode_montar_escala(p_funcionario uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select private.pode_acessar_filial(f.empresa_id, f.filial_id)
       and private.perfil_na_empresa(f.empresa_id) in ('dono', 'admin', 'rh', 'gestor')
       and (private.perfil_na_empresa(f.empresa_id) = 'gestor' or private.sessao_aal2())
      from public.funcionarios f where f.id = p_funcionario
  ), false);
$$;
revoke all on function private.pode_montar_escala(uuid) from public, anon;
grant execute on function private.pode_montar_escala(uuid) to authenticated;

alter table public.escala_folgas enable row level security;
create policy escala_select on public.escala_folgas for select to authenticated
  using (exists (
    select 1 from public.funcionarios f
     where f.id = escala_folgas.funcionario_id
       and private.pode_acessar_filial(f.empresa_id, f.filial_id)
  ));
create policy escala_insert on public.escala_folgas for insert to authenticated
  with check (
    private.pode_montar_escala(funcionario_id)
    and exists (select 1 from public.funcionarios f where f.id = funcionario_id and f.empresa_id = escala_folgas.empresa_id)
    and criado_por = auth.uid()
  );
create policy escala_delete on public.escala_folgas for delete to authenticated
  using (private.pode_montar_escala(funcionario_id));
revoke all on public.escala_folgas from anon, authenticated;
grant select, insert, delete on public.escala_folgas to authenticated;

-- Mês fechado também trava a escala
create or replace function private.travar_mes_fechado()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_empresa uuid; v_de date; v_ate date; v_t record;
  v_msg constant text := 'Este mês já foi fechado. Faça a correção como ajuste no mês seguinte ou peça ao dono para reabrir o mês.';
begin
  if tg_table_name = 'banco_horas_lancamentos' then
    if new.origem = 'sistema' then return new; end if;
    v_empresa := new.empresa_id; v_de := new.data; v_ate := new.data;
  elsif tg_table_name = 'tratamentos' then
    v_empresa := new.empresa_id; v_de := new.data_inicio; v_ate := new.data_fim;
  elsif tg_table_name = 'tratamentos_decisoes' then
    select empresa_id, data_inicio, data_fim into v_t from public.tratamentos where id = new.tratamento_id;
    v_empresa := v_t.empresa_id; v_de := v_t.data_inicio; v_ate := v_t.data_fim;
  elsif tg_table_name = 'feriados' then
    if tg_op = 'DELETE' then v_empresa := old.empresa_id; v_de := old.data;
    else v_empresa := new.empresa_id; v_de := new.data; end if;
    v_ate := v_de;
    if v_empresa is null then
      if tg_op = 'DELETE' then return old; end if;
      return new;
    end if;
  elsif tg_table_name = 'escala_folgas' then
    if tg_op = 'DELETE' then v_empresa := old.empresa_id; v_de := old.data;
    else v_empresa := new.empresa_id; v_de := new.data; end if;
    v_ate := v_de;
  elsif tg_table_name = 'jornadas_funcionario' then
    v_empresa := new.empresa_id; v_de := new.vigente_desde; v_ate := new.vigente_desde;
  end if;
  if private.periodo_tem_mes_fechado(v_empresa, v_de, v_ate) then
    raise exception '%', v_msg using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create trigger escala_mes_fechado before insert or delete on public.escala_folgas
  for each row execute function private.travar_mes_fechado();

-- Recalcula o dia (se já passou) quando a escala muda
create or replace function private.reapurar_por_escala()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    perform private.apurar_funcionario_dia(old.funcionario_id, old.data);
  else
    perform private.apurar_funcionario_dia(new.funcionario_id, new.data);
  end if;
  return null;
end;
$$;
revoke all on function private.reapurar_por_escala() from public, anon, authenticated;
create trigger escala_reapurar after insert or delete on public.escala_folgas
  for each row execute function private.reapurar_por_escala();

-- Apuração e aviso de hora extra passam a respeitar a folga da escala
create or replace function private.apurar_funcionario_dia(p_func uuid, p_data date)
returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  f record; j record; r record;
  v_marc int[]; v_feriado boolean; v_inteiro boolean; v_min int; v_compensa boolean;
  v_res jsonb; v_desejado int := 0; v_lancado int; v_ja_lancou boolean; v_diff int;
  v_regime text := case when p_data < date '2026-12-16' then 'ate_15_12_2026' else 'novo' end;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_func::text || p_data::text, 0));

  select fu.id, fu.empresa_id, fu.filial_id, fl.fuso into f
    from public.funcionarios fu join public.filiais fl on fl.id = fu.filial_id
   where fu.id = p_func;
  if f.id is null or p_data >= (now() at time zone f.fuso)::date then return false; end if;
  -- Mês fechado: nada muda (correções entram como ajuste no mês seguinte).
  if private.mes_fechado(f.empresa_id, p_data) then return false; end if;

  select re.tolerancia_marcacao_min tm, re.tolerancia_dia_min td, re.destino_saldo destino, re.prazo_banco prazo into r
    from public.regras_empresa re where re.empresa_id = f.empresa_id;

  select id, dias into j from public.jornadas_funcionario
   where funcionario_id = p_func and vigente_desde <= p_data
   order by vigente_desde desc, criado_em desc limit 1;

  if j.id is null then
    delete from public.apuracao_diaria where funcionario_id = p_func and data = p_data;
  else
    select coalesce(array_agg(
             extract(hour from (m.data_hora at time zone m.fuso))::int * 60 + extract(minute from (m.data_hora at time zone m.fuso))::int
             order by m.data_hora), '{}')
      into v_marc
      from public.marcacoes m
     where m.funcionario_id = p_func
       and m.data_hora >= (p_data - 1)::timestamp at time zone 'UTC'
       and m.data_hora <  (p_data + 2)::timestamp at time zone 'UTC'
       and (m.data_hora at time zone m.fuso)::date = p_data;

    select exists (
      select 1 from public.feriados fe
       where fe.data = p_data and fe.tipo = 'feriado'
         and (fe.empresa_id is null or (fe.empresa_id = f.empresa_id and (fe.filial_id is null or fe.filial_id = f.filial_id)))
    ) into v_feriado;

    select bool_or(t.dia_inteiro), sum(t.minutos) filter (where not t.dia_inteiro), bool_and(t.tipo = 'folga_banco')
      into v_inteiro, v_min, v_compensa
      from public.tratamentos t
     where t.funcionario_id = p_func and p_data between t.data_inicio and t.data_fim
       and (select d.status from public.tratamentos_decisoes d where d.tratamento_id = t.id order by d.id desc limit 1) = 'aprovado';

    -- Folga marcada na escala vale como dia de repouso (sem previsto; trabalho nela é extra em folga).
    v_res := private.apurar_calculo(
                                    case when exists (select 1 from public.escala_folgas ef where ef.funcionario_id = p_func and ef.data = p_data)
                                         then null else j.dias -> (extract(isodow from p_data)::int - 1) end,
                                    v_marc, v_feriado,
                                    coalesce(v_inteiro, false), v_min, coalesce(r.tm, 5), coalesce(r.td, 10), 'passado',
                                    coalesce(v_compensa, false));

    insert into public.apuracao_diaria as a (
      empresa_id, funcionario_id, data, jornada_id, previsto_min, trabalhado_min, saldo_min, extra_min, extra_repouso_min,
      atraso_min, devido_min, abonado_min, compensado_min, noturno_min, intervalo_min, falta, situacao, tolerancia_aplicada,
      feriado, alertas, regime, calculado_em)
    values (
      f.empresa_id, p_func, p_data, j.id, (v_res->>'previsto')::int, (v_res->>'trabalhado')::int, (v_res->>'saldo')::int,
      (v_res->>'extra')::int, (v_res->>'extra_repouso')::int, (v_res->>'atraso')::int, (v_res->>'devido')::int,
      (v_res->>'abonado')::int, (v_res->>'compensado')::int, (v_res->>'noturno')::int, (v_res->>'intervalo')::int,
      v_res->>'falta', v_res->>'situacao', (v_res->>'tolerancia')::boolean, v_feriado,
      array(select jsonb_array_elements_text(v_res->'alertas')), v_regime, now())
    on conflict (funcionario_id, data) do update set
      jornada_id = excluded.jornada_id, previsto_min = excluded.previsto_min, trabalhado_min = excluded.trabalhado_min,
      saldo_min = excluded.saldo_min, extra_min = excluded.extra_min, extra_repouso_min = excluded.extra_repouso_min,
      atraso_min = excluded.atraso_min, devido_min = excluded.devido_min, abonado_min = excluded.abonado_min,
      compensado_min = excluded.compensado_min, noturno_min = excluded.noturno_min, intervalo_min = excluded.intervalo_min,
      falta = excluded.falta, situacao = excluded.situacao, tolerancia_aplicada = excluded.tolerancia_aplicada,
      feriado = excluded.feriado, alertas = excluded.alertas, regime = excluded.regime, calculado_em = excluded.calculado_em;

    if coalesce(r.destino, 'banco') in ('banco', 'misto') and v_res->>'situacao' in ('normal', 'repouso', 'falta') then
      v_desejado := (v_res->>'saldo')::int;
    end if;
  end if;

  select coalesce(sum(minutos), 0), count(*) > 0 into v_lancado, v_ja_lancou
    from public.banco_horas_lancamentos
   where funcionario_id = p_func and data = p_data and origem = 'apuracao';
  v_diff := v_desejado - v_lancado;
  if v_diff <> 0 then
    insert into public.banco_horas_lancamentos (empresa_id, funcionario_id, data, minutos, tipo, origem, regime, vence_em, motivo)
    values (
      f.empresa_id, p_func, p_data, v_diff,
      case when v_ja_lancou then 'recalculo'
           when v_diff < 0 and coalesce((v_res->>'compensado')::int, 0) > 0 then 'compensacao'
           when v_diff > 0 then 'credito' else 'debito' end,
      'apuracao', v_regime,
      case coalesce(r.prazo, '6m')
        when 'mes' then (date_trunc('month', p_data) + interval '1 month - 1 day')::date
        when '12m' then (p_data + interval '12 months')::date
        else (p_data + interval '6 months')::date
      end,
      case when v_ja_lancou then 'Recálculo do dia (batida, atestado, feriado, jornada ou regra alterados)'
           when v_diff < 0 and coalesce((v_res->>'compensado')::int, 0) > 0 then 'Folga do banco de horas'
           else 'Saldo do dia' end
    );
  end if;
  return true;
end;
$$;

create or replace function private.detectar_alertas_extra()
returns int
language plpgsql volatile security definer set search_path = '' as $$
declare
  f record; v_dia jsonb; v_prev int; v_marc int[]; v_agora int; v_trab int; i int; n int := 0; v_limite int; v_ok int;
begin
  for f in
    select fu.id, fu.empresa_id, fl.fuso,
           (now() at time zone fl.fuso)::date as hoje,
           (select j.dias from public.jornadas_funcionario j
             where j.funcionario_id = fu.id and j.vigente_desde <= (now() at time zone fl.fuso)::date
             order by j.vigente_desde desc, j.criado_em desc limit 1) as dias
      from public.funcionarios fu
      join public.filiais fl on fl.id = fu.filial_id
      join public.empresas e on e.id = fu.empresa_id and e.status = 'ativa'
     where fu.ativo
       and exists (select 1 from public.marcacoes m where m.funcionario_id = fu.id and m.data_hora > now() - interval '20 hours')
       and not exists (select 1 from public.alertas_jornada a where a.funcionario_id = fu.id and a.data = (now() at time zone fl.fuso)::date and a.tipo = 'limite_extra')
  loop
    continue when f.dias is null;
    v_dia := f.dias -> (extract(isodow from f.hoje)::int - 1);
    continue when v_dia is null or jsonb_typeof(v_dia) <> 'object';            -- folga: fora deste aviso
    continue when exists (select 1 from public.escala_folgas ef where ef.funcionario_id = f.id and ef.data = f.hoje);
    continue when exists (select 1 from public.feriados fe where fe.data = f.hoje and fe.tipo = 'feriado'
                           and (fe.empresa_id is null or fe.empresa_id = f.empresa_id));
    v_prev := private.minutos_previstos(v_dia);
    continue when v_prev = 0;

    select coalesce(array_agg(extract(hour from (m.data_hora at time zone m.fuso))::int * 60 + extract(minute from (m.data_hora at time zone m.fuso))::int
                              order by m.data_hora), '{}')
      into v_marc
      from public.marcacoes m
     where m.funcionario_id = f.id and m.data_hora > now() - interval '20 hours'
       and (m.data_hora at time zone m.fuso)::date = f.hoje;
    continue when coalesce(array_length(v_marc, 1), 0) % 2 = 0;               -- só quem está trabalhando agora

    v_agora := extract(hour from (now() at time zone f.fuso))::int * 60 + extract(minute from (now() at time zone f.fuso))::int;
    v_marc := private.linha_do_tempo(v_marc || v_agora);
    v_trab := 0; i := 1;
    while i + 1 <= array_length(v_marc, 1) loop
      v_trab := v_trab + v_marc[i + 1] - v_marc[i];
      i := i + 2;
    end loop;

    v_limite := v_prev + 120;
    if v_trab >= v_limite - 30 and v_trab < v_limite + 60 then
      insert into public.alertas_jornada (empresa_id, funcionario_id, data, tipo, trabalhado_min, limite_min, limite_em)
      values (f.empresa_id, f.id, f.hoje, 'limite_extra', v_trab, v_limite, now() + make_interval(mins => v_limite - v_trab))
      on conflict do nothing;
      get diagnostics v_ok = row_count;
      n := n + v_ok;
    end if;
  end loop;
  return n;
end;
$$;
