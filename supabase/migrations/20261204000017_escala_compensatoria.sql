-- =============================================================================
-- Ponto.IA — Migration 017: folga compensatória na mesma semana e gerador de escala
-- (Fase 4 / Módulo B, Parte 2)
--
--   * escala_folgas.compensa_data: a folga deste dia COMPENSA o trabalho no dia de
--     repouso (ou feriado) informado, na MESMA semana (seg–dom). O repouso trabalhado
--     passa a valer como dia normal, com o horário do dia que virou folga: sem
--     pagamento em dobro (Portaria MTE 2.041/2026 art. 5º §6º).
--   * Cada dia de repouso só pode ser compensado uma vez.
--   * origem 'gerador' já existe (folgas sugeridas pelo gerador automático).
-- =============================================================================

alter table public.escala_folgas
  add column compensa_data date,
  add constraint escala_compensa_mesma_semana check (
    compensa_data is null
    or (compensa_data <> data and date_trunc('week', compensa_data) = date_trunc('week', data))
  );
create unique index escala_compensa_unica on public.escala_folgas (funcionario_id, compensa_data) where compensa_data is not null;

create or replace function private.apurar_funcionario_dia(p_func uuid, p_data date)
returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  f record; j record; r record;
  v_marc int[]; v_feriado boolean; v_inteiro boolean; v_min int; v_compensa boolean;
  v_dia jsonb; v_comp date;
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
    v_dia := case when exists (select 1 from public.escala_folgas ef where ef.funcionario_id = p_func and ef.data = p_data)
                  then null else j.dias -> (extract(isodow from p_data)::int - 1) end;
    -- Repouso (ou feriado) trabalhado com folga compensatória na mesma semana: vale como dia normal,
    -- com o horário do dia que virou folga — sem pagamento em dobro (Portaria MTE 2.041/2026 art. 5º §6º).
    if v_dia is null or jsonb_typeof(v_dia) <> 'object' or v_feriado then
      select ef.data into v_comp from public.escala_folgas ef where ef.funcionario_id = p_func and ef.compensa_data = p_data;
      if v_comp is not null then
        v_dia := j.dias -> (extract(isodow from v_comp)::int - 1);
        v_feriado := false;
      end if;
    end if;
    v_res := private.apurar_calculo(v_dia, v_marc, v_feriado,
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

create or replace function private.reapurar_por_escala()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    perform private.apurar_funcionario_dia(old.funcionario_id, old.data);
    if old.compensa_data is not null then perform private.apurar_funcionario_dia(old.funcionario_id, old.compensa_data); end if;
  else
    perform private.apurar_funcionario_dia(new.funcionario_id, new.data);
    if new.compensa_data is not null then perform private.apurar_funcionario_dia(new.funcionario_id, new.compensa_data); end if;
  end if;
  return null;
end;
$$;
