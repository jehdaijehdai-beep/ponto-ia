-- =============================================================================
-- Ponto.IA — Migration 010: banco de horas completo (Fase 2 / Módulo C, Parte 1)
--
--   * Folga do banco de horas (tratamento 'folga_banco'): o dia NÃO é falta
--     (não perde DSR, não entra em ranking), mas as horas saem do saldo
--     (lançamento de "compensação").
--   * Lançamentos manuais (dono/admin/RH, com motivo): pagamento na folha
--     (baixa o crédito) e ajuste (+/−). Somente inserção, com autor.
--   * Vencimento automático (pg_cron diário): crédito não compensado até a data
--     de vencimento vira lançamento de "vencimento" = pagar como hora extra.
--     Consumo em ordem de chegada (os débitos gastam primeiro os créditos mais
--     antigos). Saldos de antes e depois de 16/12/2026 vencem separados.
-- =============================================================================

-- Folga do banco de horas como tipo de tratamento
alter table public.tratamentos drop constraint tratamentos_tipo_check;
alter table public.tratamentos add constraint tratamentos_tipo_check
  check (tipo in ('atestado', 'declaracao', 'abono', 'licenca', 'folga_banco'));

-- Origem 'sistema' (vencimento) separada da apuração diária
alter table public.banco_horas_lancamentos drop constraint banco_horas_lancamentos_origem_check;
alter table public.banco_horas_lancamentos add constraint banco_horas_lancamentos_origem_check
  check (origem in ('apuracao', 'manual', 'sistema'));

create trigger banco_horas_auditoria after insert on public.banco_horas_lancamentos
  for each row when (new.origem = 'manual') execute function private.auditar();

alter table public.apuracao_diaria add column compensado_min integer not null default 0;

-- -----------------------------------------------------------------------------
-- Motor: novo parâmetro p_compensa (o tratamento do dia é folga do banco)
-- -----------------------------------------------------------------------------
drop function private.apurar_calculo(jsonb, int[], boolean, boolean, int, int, int, text);

create or replace function private.apurar_calculo(
  p_dia jsonb, p_marc int[], p_feriado boolean, p_trat_inteiro boolean, p_trat_min int,
  p_tol_marc int, p_tol_dia int, p_momento text, p_compensa boolean default false
)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  marc int[] := private.linha_do_tempo(coalesce(p_marc, '{}'));
  n int := coalesce(array_length(private.linha_do_tempo(coalesce(p_marc, '{}')), 1), 0);
  repouso boolean := p_dia is null or jsonb_typeof(p_dia) <> 'object' or coalesce(p_feriado, false);
  compensa boolean := coalesce(p_compensa, false);
  previsto int;
  trabalhado int := 0; noturno_rel int := 0; intervalo int; saldo int := 0;
  extra int := 0; extra_rep int := 0; atraso int := 0; devido int := 0; abonado int := 0; compensado int := 0; cobre int;
  falta text := 'nao'; situacao text; tol boolean := false; alertas text[] := '{}';
  esperados int[]; ne int; i int; soma_desv int := 0; dentro boolean := true;
  tem_trat boolean := coalesce(p_trat_inteiro, false) or coalesce(p_trat_min, 0) > 0;
begin
  previsto := case when repouso then 0 else private.minutos_previstos(p_dia) end;
  situacao := case when repouso then 'repouso' else 'normal' end;

  if p_momento = 'futuro' then
    situacao := 'futuro';
  else
    i := 1;
    while i + 1 <= n loop
      trabalhado := trabalhado + marc[i + 1] - marc[i];
      noturno_rel := noturno_rel + private.minutos_noturnos(marc[i], marc[i + 1]);
      i := i + 2;
    end loop;
    if n >= 4 then intervalo := marc[3] - marc[2]; end if;

    if n = 0 then
      if repouso then
        null;
      elsif p_momento = 'hoje' then
        situacao := 'em_andamento';
      elsif coalesce(p_trat_inteiro, false) and compensa then
        -- Folga do banco: não é falta, mas o dia inteiro sai do saldo.
        falta := 'justificada'; situacao := 'falta'; compensado := previsto; devido := previsto; saldo := -previsto;
      elsif coalesce(p_trat_inteiro, false) then
        falta := 'justificada'; situacao := 'falta'; abonado := previsto;
      else
        alertas := array_append(alertas, 'Falta sem justificativa: nenhuma batida no dia.'::text);
        falta := 'injustificada'; situacao := 'falta'; devido := previsto; saldo := -previsto;
      end if;
    elsif n % 2 = 1 then
      if p_momento = 'hoje' then
        situacao := 'em_andamento';
      else
        alertas := array_append(alertas, 'Marcação faltando (número ímpar de batidas). Inclua a batida esquecida para calcular o dia.'::text);
        situacao := 'incompleto';
      end if;
    elsif repouso then
      extra_rep := trabalhado; saldo := trabalhado;
      alertas := array_append(alertas, format('Trabalho em %s: pago em dobro, salvo folga compensatória na mesma semana (Portaria 2.041 art. 5º §6º).',
                                   case when coalesce(p_feriado, false) then 'feriado' else 'dia de repouso' end)::text);
    else
      select private.linha_do_tempo(array_agg(x.m order by x.o)) into esperados
        from (values (1, private.hhmm_min(p_dia->>'entrada')), (2, private.hhmm_min(p_dia->>'saida_intervalo')),
                     (3, private.hhmm_min(p_dia->>'volta_intervalo')), (4, private.hhmm_min(p_dia->>'saida'))) as x(o, m)
       where x.m is not null;
      ne := coalesce(array_length(esperados, 1), 0);
      saldo := trabalhado - previsto;
      if n = ne then
        for i in 1 .. n loop
          if abs(marc[i] - esperados[i]) > coalesce(p_tol_marc, 5) then dentro := false; end if;
          soma_desv := soma_desv + abs(marc[i] - esperados[i]);
        end loop;
        if dentro and soma_desv <= coalesce(p_tol_dia, 10) then saldo := 0; tol := true; end if;
      else
        alertas := array_append(alertas, format('Quantidade de batidas (%s) diferente da jornada (%s): tolerância não aplicada.', n, ne)::text);
      end if;
      if not tol and ne > 0 then atraso := greatest(0, marc[1] - esperados[1]); end if;
      if saldo < 0 and tem_trat then
        cobre := case when coalesce(p_trat_inteiro, false) then -saldo else least(p_trat_min, -saldo) end;
        if compensa then
          compensado := cobre;            -- sai do banco, mas não é atraso
        else
          abonado := cobre; saldo := saldo + cobre;
        end if;
        atraso := greatest(0, atraso - cobre);
      end if;
      if saldo > 0 then extra := saldo; end if;
      if saldo < 0 then devido := -saldo; end if;

      if extra > 120 then
        alertas := array_append(alertas, format('Hora extra acima do limite de 2h no dia (%sh%s) — CLT art. 59.', extra / 60, lpad((extra % 60)::text, 2, '0'))::text);
      end if;
      if trabalhado > 600 then alertas := array_append(alertas, 'Mais de 10h trabalhadas no dia.'::text); end if;
      if trabalhado > 360 then
        if intervalo is null then alertas := array_append(alertas, 'Mais de 6h sem intervalo registrado (mínimo 1h — CLT art. 71).'::text);
        elsif intervalo < 60 then alertas := array_append(alertas, format('Intervalo de %s min, menor que 1h (CLT art. 71).', intervalo)::text);
        elsif intervalo > 120 then alertas := array_append(alertas, format('Intervalo de %s min, maior que 2h (CLT art. 71).', intervalo)::text);
        end if;
      elsif trabalhado > 240 and intervalo is not null and intervalo < 15 then
        alertas := array_append(alertas, format('Intervalo de %s min, menor que 15 min (CLT art. 71 §1º).', intervalo)::text);
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'previsto', previsto, 'trabalhado', trabalhado, 'saldo', saldo, 'extra', extra, 'extra_repouso', extra_rep,
    'atraso', atraso, 'devido', devido, 'abonado', abonado, 'compensado', compensado,
    'noturno', round((noturno_rel * 60)::numeric / 52.5)::int, 'intervalo', intervalo,
    'falta', falta, 'situacao', situacao, 'tolerancia', tol, 'alertas', to_jsonb(alertas)
  );
end;
$$;
revoke all on function private.apurar_calculo(jsonb, int[], boolean, boolean, int, int, int, text, boolean) from public, anon, authenticated;

-- Apuração do dia: passa a considerar a folga do banco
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

    v_res := private.apurar_calculo(j.dias -> (extract(isodow from p_data)::int - 1), v_marc, v_feriado,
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

-- -----------------------------------------------------------------------------
-- Lançamento manual: pagamento na folha ou ajuste (dono/admin/RH com 2FA)
-- -----------------------------------------------------------------------------
create or replace function public.lancar_banco_horas(
  p_funcionario uuid, p_data date, p_minutos integer, p_tipo text, p_regime text, p_motivo text
)
returns bigint
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_f public.funcionarios;
  v_saldo int;
  v_prazo text;
  v_min int;
  v_id bigint;
begin
  if not private.pode_gerir_funcionario(p_funcionario) then
    raise exception 'Sem permissão para lançar no banco de horas deste funcionário.' using errcode = '42501';
  end if;
  if p_tipo not in ('pagamento', 'ajuste') then raise exception 'Tipo de lançamento inválido.' using errcode = 'P0001'; end if;
  if p_regime not in ('ate_15_12_2026', 'novo') then raise exception 'Saldo inválido.' using errcode = 'P0001'; end if;
  if p_minutos is null or p_minutos = 0 or abs(p_minutos) > 100000 then raise exception 'Informe as horas.' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 5 then raise exception 'Explique o motivo do lançamento.' using errcode = 'P0001'; end if;
  if p_data is null or p_data < current_date - 400 or p_data > current_date + 31 then raise exception 'Data inválida.' using errcode = 'P0001'; end if;

  select * into v_f from public.funcionarios where id = p_funcionario;
  select coalesce(sum(minutos), 0) into v_saldo from public.banco_horas_lancamentos where funcionario_id = p_funcionario and regime = p_regime;

  v_min := p_minutos;
  if p_tipo = 'pagamento' then
    if p_minutos < 0 then raise exception 'Informe as horas pagas sem sinal.' using errcode = 'P0001'; end if;
    if p_minutos > v_saldo then raise exception 'O pagamento é maior que o saldo positivo deste banco.' using errcode = 'P0001'; end if;
    v_min := -p_minutos;
  end if;

  select prazo_banco into v_prazo from public.regras_empresa where empresa_id = v_f.empresa_id;
  insert into public.banco_horas_lancamentos (empresa_id, funcionario_id, data, minutos, tipo, origem, regime, vence_em, motivo, autor_id)
  values (v_f.empresa_id, v_f.id, p_data, v_min, p_tipo, 'manual', p_regime,
          case when v_min > 0 then
            case coalesce(v_prazo, '6m')
              when 'mes' then (date_trunc('month', p_data) + interval '1 month - 1 day')::date
              when '12m' then (p_data + interval '12 months')::date
              else (p_data + interval '6 months')::date
            end
          end,
          trim(p_motivo), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.lancar_banco_horas(uuid, date, integer, text, text, text) from public, anon;
grant execute on function public.lancar_banco_horas(uuid, date, integer, text, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Vencimento: crédito não usado até o vencimento vira "pagar como hora extra"
-- -----------------------------------------------------------------------------
-- Movimentos para a regra de consumo: a apuração entra pelo valor LÍQUIDO de cada dia
-- (recálculos não viram crédito novo); lançamentos manuais e do sistema entram um a um.
create or replace view private.banco_horas_movimentos as
select empresa_id, funcionario_id, regime, data, sum(minutos)::int as minutos, min(vence_em) as vence_em
  from public.banco_horas_lancamentos where origem = 'apuracao'
 group by empresa_id, funcionario_id, regime, data
union all
select empresa_id, funcionario_id, regime, data, minutos, vence_em
  from public.banco_horas_lancamentos where origem <> 'apuracao';
revoke all on private.banco_horas_movimentos from public, anon, authenticated;

create or replace function private.vencer_banco_horas()
returns int
language plpgsql volatile security definer set search_path = '' as $$
declare r record; v int; n int := 0;
begin
  for r in
    select mv.empresa_id, mv.funcionario_id, mv.regime, (now() at time zone fl.fuso)::date as hoje,
           coalesce(sum(mv.minutos) filter (where mv.minutos > 0 and mv.vence_em < (now() at time zone fl.fuso)::date), 0) as vencidos,
           coalesce(-sum(mv.minutos) filter (where mv.minutos < 0), 0) as usados
      from private.banco_horas_movimentos mv
      join public.funcionarios fu on fu.id = mv.funcionario_id
      join public.filiais fl on fl.id = fu.filial_id
     group by mv.empresa_id, mv.funcionario_id, mv.regime, fl.fuso
  loop
    v := r.vencidos - r.usados;   -- créditos vencidos que nenhum débito/compensação/pagamento consumiu
    if v > 0 then
      perform pg_advisory_xact_lock(hashtextextended(r.funcionario_id::text || 'vencimento', 0));
      insert into public.banco_horas_lancamentos (empresa_id, funcionario_id, data, minutos, tipo, origem, regime, motivo)
      values (r.empresa_id, r.funcionario_id, r.hoje, -v, 'vencimento', 'sistema', r.regime,
              'Crédito vencido sem compensação: pagar como hora extra na folha');
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;
revoke all on function private.vencer_banco_horas() from public, anon, authenticated;

select cron.schedule('ponto-banco-vencimentos', '45 6 * * *', 'select private.vencer_banco_horas()');

-- Saldos + horas a vencer nos próximos 30 dias (mesma regra de consumo).
-- A view pública agrega os lançamentos que o RLS deixa ver; o "a vencer" vem de uma
-- função que confere o acesso ao funcionário antes de ler os movimentos líquidos.
create or replace function public.banco_horas_a_vencer(p_funcionario uuid, p_dias int default 30)
returns int
language sql stable security definer set search_path = '' as $$
  select case when exists (
           select 1 from public.funcionarios f
            where f.id = p_funcionario and private.pode_acessar_filial(f.empresa_id, f.filial_id))
         then (
           select coalesce(sum(greatest(0, x.pos - x.usados)), 0)::int
             from (
               select regime,
                      coalesce(sum(minutos) filter (where minutos > 0 and vence_em <= current_date + p_dias), 0) as pos,
                      coalesce(-sum(minutos) filter (where minutos < 0), 0) as usados
                 from private.banco_horas_movimentos
                where funcionario_id = p_funcionario
                group by regime
             ) x)
         else 0 end;
$$;
revoke all on function public.banco_horas_a_vencer(uuid, int) from public, anon;
grant execute on function public.banco_horas_a_vencer(uuid, int) to authenticated;

create or replace view public.banco_horas_saldos with (security_invoker = true) as
select empresa_id, funcionario_id,
       coalesce(sum(minutos) filter (where regime = 'ate_15_12_2026'), 0)::int as saldo_antigo_min,
       coalesce(sum(minutos) filter (where regime = 'novo'), 0)::int          as saldo_novo_min,
       coalesce(sum(minutos), 0)::int                                         as saldo_total_min,
       max(criado_em)                                                         as atualizado_em,
       public.banco_horas_a_vencer(funcionario_id)                            as a_vencer_30d_min
  from public.banco_horas_lancamentos
 group by empresa_id, funcionario_id;
