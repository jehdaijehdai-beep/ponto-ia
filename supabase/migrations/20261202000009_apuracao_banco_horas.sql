-- =============================================================================
-- Ponto.IA — Migration 009: apuração diária automática e banco de horas
-- (Fase 1 / Módulo A, Parte 4)
--
--   * O cálculo do dia roda DENTRO do banco (mesmas regras de
--     apps/web/src/lib/jornada/apuracao.ts, conferidas pelos mesmos exemplos
--     nos testes pgTAP e vitest). Assim o job noturno não precisa de chave
--     secreta fora do banco.
--   * apuracao_diaria: resultado de cada dia ENCERRADO (dado derivado, é
--     recalculado quando batida, atestado, feriado ou jornada mudam).
--   * banco_horas_lancamentos: extrato SOMENTE INSERÇÃO. Recalcular um dia não
--     apaga nada: entra um lançamento de "recálculo" com a diferença.
--     Saldo até 15/12/2026 fica separado do regime novo (Portaria 2.041 art. 13 §5º).
--   * pg_cron: todo dia 06:30 UTC (03:30 em Brasília) apura os últimos 7 dias.
--   * Destino do saldo: 'banco' e 'misto' lançam no banco; 'pagar' não lança
--     (o saldo vai para a folha). Validar com o contador/convenção coletiva.
-- =============================================================================

create extension if not exists pg_cron with schema pg_catalog;

-- -----------------------------------------------------------------------------
-- Motor de cálculo (funções puras)
-- -----------------------------------------------------------------------------
create or replace function private.hhmm_min(p text)
returns int language sql immutable set search_path = '' as $$
  select case when p ~ '^([01]\d|2[0-3]):[0-5]\d$' then split_part(p, ':', 1)::int * 60 + split_part(p, ':', 2)::int end;
$$;

-- Soma 24h a cada "volta" da meia-noite, mantendo a ordem cronológica.
create or replace function private.linha_do_tempo(p int[])
returns int[] language plpgsql immutable set search_path = '' as $$
declare r int[] := '{}'; soma int := 0; i int;
begin
  for i in 1 .. coalesce(array_length(p, 1), 0) loop
    if i > 1 and p[i] + soma < r[i - 1] then soma := soma + 1440; end if;
    r := r || (p[i] + soma);
  end loop;
  return r;
end;
$$;

-- Minutos previstos de um dia da jornada ({"entrada","saida_intervalo","volta_intervalo","saida"}).
create or replace function private.minutos_previstos(d jsonb)
returns int language plpgsql immutable set search_path = '' as $$
declare e int; s int; si int; vi int; intervalo int := 0;
begin
  if d is null or jsonb_typeof(d) <> 'object' then return 0; end if;
  e := private.hhmm_min(d->>'entrada'); s := private.hhmm_min(d->>'saida');
  if e is null or s is null then return 0; end if;
  if s <= e then s := s + 1440; end if;
  si := private.hhmm_min(d->>'saida_intervalo'); vi := private.hhmm_min(d->>'volta_intervalo');
  if si is not null and vi is not null then
    if si < e then si := si + 1440; end if;
    if vi < si then vi := vi + 1440; end if;
    intervalo := vi - si;
  end if;
  return s - e - intervalo;
end;
$$;

-- Minutos de relógio entre a e b no horário noturno (22h–5h).
create or replace function private.minutos_noturnos(a int, b int)
returns int language plpgsql immutable set search_path = '' as $$
declare t int; m int; total int := 0;
begin
  for t in a .. b - 1 loop
    m := ((t % 1440) + 1440) % 1440;
    if m >= 1320 or m < 300 then total := total + 1; end if;
  end loop;
  return total;
end;
$$;

-- Espelho de apurarDia() (apuracao.ts). Devolve jsonb com o resultado do dia.
create or replace function private.apurar_calculo(
  p_dia jsonb, p_marc int[], p_feriado boolean, p_trat_inteiro boolean, p_trat_min int,
  p_tol_marc int, p_tol_dia int, p_momento text
)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  marc int[] := private.linha_do_tempo(coalesce(p_marc, '{}'));
  n int := coalesce(array_length(private.linha_do_tempo(coalesce(p_marc, '{}')), 1), 0);
  repouso boolean := p_dia is null or jsonb_typeof(p_dia) <> 'object' or coalesce(p_feriado, false);
  previsto int;
  trabalhado int := 0; noturno_rel int := 0; intervalo int; saldo int := 0;
  extra int := 0; extra_rep int := 0; atraso int := 0; devido int := 0; abonado int := 0;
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
        abonado := case when coalesce(p_trat_inteiro, false) then -saldo else least(p_trat_min, -saldo) end;
        saldo := saldo + abonado;
        atraso := greatest(0, atraso - abonado);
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
    'atraso', atraso, 'devido', devido, 'abonado', abonado,
    'noturno', round((noturno_rel * 60)::numeric / 52.5)::int, 'intervalo', intervalo,
    'falta', falta, 'situacao', situacao, 'tolerancia', tol, 'alertas', to_jsonb(alertas)
  );
end;
$$;

revoke all on function private.hhmm_min(text), private.linha_do_tempo(int[]), private.minutos_previstos(jsonb),
  private.minutos_noturnos(int, int), private.apurar_calculo(jsonb, int[], boolean, boolean, int, int, int, text)
  from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Tabelas
-- -----------------------------------------------------------------------------
create table public.apuracao_diaria (
  empresa_id          uuid not null references public.empresas(id) on delete restrict,
  funcionario_id      uuid not null,
  data                date not null,
  jornada_id          uuid references public.jornadas_funcionario(id),
  previsto_min        integer not null,
  trabalhado_min      integer not null,
  saldo_min           integer not null,
  extra_min           integer not null,
  extra_repouso_min   integer not null,
  atraso_min          integer not null,
  devido_min          integer not null,
  abonado_min         integer not null,
  noturno_min         integer not null,
  intervalo_min       integer,
  falta               text not null check (falta in ('nao', 'justificada', 'injustificada')),
  situacao            text not null check (situacao in ('normal', 'repouso', 'falta', 'incompleto')),
  tolerancia_aplicada boolean not null,
  feriado             boolean not null,
  alertas             text[] not null default '{}',
  regime              text not null check (regime in ('ate_15_12_2026', 'novo')),
  calculado_em        timestamptz not null default now(),
  primary key (funcionario_id, data),
  foreign key (empresa_id, funcionario_id) references public.funcionarios (empresa_id, id)
);
create index apuracao_diaria_empresa_data_idx on public.apuracao_diaria (empresa_id, data);

alter table public.apuracao_diaria enable row level security;
create policy apuracao_select on public.apuracao_diaria for select to authenticated
  using (exists (
    select 1 from public.funcionarios f
     where f.id = apuracao_diaria.funcionario_id
       and private.pode_acessar_filial(f.empresa_id, f.filial_id)
  ));
revoke all on public.apuracao_diaria from anon, authenticated;
grant select on public.apuracao_diaria to authenticated;

create table public.banco_horas_lancamentos (
  id              bigint generated always as identity primary key,
  empresa_id      uuid not null references public.empresas(id) on delete restrict,
  funcionario_id  uuid not null,
  data            date not null,
  minutos         integer not null check (minutos <> 0 and abs(minutos) <= 100000),
  tipo            text not null check (tipo in ('credito', 'debito', 'recalculo', 'ajuste', 'compensacao', 'pagamento', 'vencimento')),
  origem          text not null check (origem in ('apuracao', 'manual')),
  regime          text not null check (regime in ('ate_15_12_2026', 'novo')),
  vence_em        date,
  motivo          text check (length(motivo) <= 300),
  autor_id        uuid,
  criado_em       timestamptz not null default now(),
  foreign key (empresa_id, funcionario_id) references public.funcionarios (empresa_id, id)
);
create index banco_horas_func_data_idx on public.banco_horas_lancamentos (funcionario_id, data, origem);
create index banco_horas_empresa_idx on public.banco_horas_lancamentos (empresa_id);

create trigger banco_horas_imutavel before update or delete on public.banco_horas_lancamentos
  for each row execute function private.bloquear_alteracao();
create trigger banco_horas_sem_truncate before truncate on public.banco_horas_lancamentos
  for each statement execute function private.bloquear_alteracao();

alter table public.banco_horas_lancamentos enable row level security;
create policy banco_horas_select on public.banco_horas_lancamentos for select to authenticated
  using (exists (
    select 1 from public.funcionarios f
     where f.id = banco_horas_lancamentos.funcionario_id
       and private.pode_acessar_filial(f.empresa_id, f.filial_id)
  ));
revoke all on public.banco_horas_lancamentos from anon, authenticated;
grant select on public.banco_horas_lancamentos to authenticated;

-- Saldo por funcionário, separado por regime (respeita o RLS de quem consulta).
create view public.banco_horas_saldos with (security_invoker = true) as
select empresa_id, funcionario_id,
       coalesce(sum(minutos) filter (where regime = 'ate_15_12_2026'), 0)::int as saldo_antigo_min,
       coalesce(sum(minutos) filter (where regime = 'novo'), 0)::int          as saldo_novo_min,
       coalesce(sum(minutos), 0)::int                                         as saldo_total_min,
       max(criado_em)                                                         as atualizado_em
  from public.banco_horas_lancamentos
 group by empresa_id, funcionario_id;
revoke all on public.banco_horas_saldos from anon, authenticated;
grant select on public.banco_horas_saldos to authenticated;

-- -----------------------------------------------------------------------------
-- Apuração de um funcionário em um dia ENCERRADO + lançamento no banco de horas
-- -----------------------------------------------------------------------------
create or replace function private.apurar_funcionario_dia(p_func uuid, p_data date)
returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  f record; j record; r record;
  v_marc int[]; v_feriado boolean; v_inteiro boolean; v_min int;
  v_res jsonb; v_desejado int := 0; v_lancado int; v_ja_lancou boolean; v_diff int;
  v_regime text := case when p_data < date '2026-12-16' then 'ate_15_12_2026' else 'novo' end;
begin
  -- Evita dois cálculos simultâneos do mesmo dia (job noturno + alteração no painel).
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

    select bool_or(t.dia_inteiro), sum(t.minutos) filter (where not t.dia_inteiro) into v_inteiro, v_min
      from public.tratamentos t
     where t.funcionario_id = p_func and p_data between t.data_inicio and t.data_fim
       and (select d.status from public.tratamentos_decisoes d where d.tratamento_id = t.id order by d.id desc limit 1) = 'aprovado';

    v_res := private.apurar_calculo(j.dias -> (extract(isodow from p_data)::int - 1), v_marc, v_feriado,
                                    coalesce(v_inteiro, false), v_min, coalesce(r.tm, 5), coalesce(r.td, 10), 'passado');

    insert into public.apuracao_diaria as a (
      empresa_id, funcionario_id, data, jornada_id, previsto_min, trabalhado_min, saldo_min, extra_min, extra_repouso_min,
      atraso_min, devido_min, abonado_min, noturno_min, intervalo_min, falta, situacao, tolerancia_aplicada, feriado, alertas, regime, calculado_em)
    values (
      f.empresa_id, p_func, p_data, j.id, (v_res->>'previsto')::int, (v_res->>'trabalhado')::int, (v_res->>'saldo')::int,
      (v_res->>'extra')::int, (v_res->>'extra_repouso')::int, (v_res->>'atraso')::int, (v_res->>'devido')::int,
      (v_res->>'abonado')::int, (v_res->>'noturno')::int, (v_res->>'intervalo')::int, v_res->>'falta', v_res->>'situacao',
      (v_res->>'tolerancia')::boolean, v_feriado, array(select jsonb_array_elements_text(v_res->'alertas')), v_regime, now())
    on conflict (funcionario_id, data) do update set
      jornada_id = excluded.jornada_id, previsto_min = excluded.previsto_min, trabalhado_min = excluded.trabalhado_min,
      saldo_min = excluded.saldo_min, extra_min = excluded.extra_min, extra_repouso_min = excluded.extra_repouso_min,
      atraso_min = excluded.atraso_min, devido_min = excluded.devido_min, abonado_min = excluded.abonado_min,
      noturno_min = excluded.noturno_min, intervalo_min = excluded.intervalo_min, falta = excluded.falta,
      situacao = excluded.situacao, tolerancia_aplicada = excluded.tolerancia_aplicada, feriado = excluded.feriado,
      alertas = excluded.alertas, regime = excluded.regime, calculado_em = excluded.calculado_em;

    if coalesce(r.destino, 'banco') in ('banco', 'misto') and v_res->>'situacao' in ('normal', 'repouso', 'falta') then
      v_desejado := (v_res->>'saldo')::int;
    end if;
  end if;

  -- Extrato somente inserção: lança só a diferença entre o saldo do dia e o que já foi lançado.
  select coalesce(sum(minutos), 0), count(*) > 0 into v_lancado, v_ja_lancou
    from public.banco_horas_lancamentos
   where funcionario_id = p_func and data = p_data and origem = 'apuracao';
  v_diff := v_desejado - v_lancado;
  if v_diff <> 0 then
    insert into public.banco_horas_lancamentos (empresa_id, funcionario_id, data, minutos, tipo, origem, regime, vence_em, motivo)
    values (
      f.empresa_id, p_func, p_data, v_diff,
      case when v_ja_lancou then 'recalculo' when v_diff > 0 then 'credito' else 'debito' end,
      'apuracao', v_regime,
      case coalesce(r.prazo, '6m')
        when 'mes' then (date_trunc('month', p_data) + interval '1 month - 1 day')::date
        when '12m' then (p_data + interval '12 months')::date
        else (p_data + interval '6 months')::date
      end,
      case when v_ja_lancou then 'Recálculo do dia (batida, atestado, feriado, jornada ou regra alterados)' else 'Saldo do dia' end
    );
  end if;
  return true;
end;
$$;

create or replace function private.apurar_periodo(p_func uuid, p_de date, p_ate date)
returns int
language plpgsql volatile security definer set search_path = '' as $$
declare d date; n int := 0;
begin
  if p_de is null or p_ate is null or p_ate < p_de then return 0; end if;
  if p_ate - p_de > 400 then p_de := p_ate - 400; end if;
  for d in select generate_series(p_de, p_ate, interval '1 day')::date loop
    if private.apurar_funcionario_dia(p_func, d) then n := n + 1; end if;
  end loop;
  return n;
end;
$$;

-- Job noturno: últimos 7 dias encerrados de cada funcionário ativo com jornada.
create or replace function private.apurar_pendentes()
returns int
language plpgsql volatile security definer set search_path = '' as $$
declare f record; n int := 0;
begin
  for f in
    select fu.id, (now() at time zone fl.fuso)::date as hoje
      from public.funcionarios fu join public.filiais fl on fl.id = fu.filial_id
     where fu.ativo and exists (select 1 from public.jornadas_funcionario j where j.funcionario_id = fu.id)
  loop
    n := n + private.apurar_periodo(f.id, f.hoje - 7, f.hoje - 1);
  end loop;
  return n;
end;
$$;

revoke all on function private.apurar_funcionario_dia(uuid, date), private.apurar_periodo(uuid, date, date), private.apurar_pendentes()
  from public, anon, authenticated;

select cron.schedule('ponto-apuracao-diaria', '30 6 * * *', 'select private.apurar_pendentes()');

-- -----------------------------------------------------------------------------
-- Recalcular na hora quando algo muda
-- -----------------------------------------------------------------------------
-- Atestado/abono aprovado, recusado ou cancelado
create or replace function private.reapurar_por_decisao()
returns trigger language plpgsql security definer set search_path = '' as $$
declare t record;
begin
  select funcionario_id, data_inicio, data_fim into t from public.tratamentos where id = new.tratamento_id;
  perform private.apurar_periodo(t.funcionario_id, greatest(t.data_inicio, current_date - 400), least(t.data_fim, current_date));
  return null;
end;
$$;
create trigger tratamentos_decisoes_reapurar after insert on public.tratamentos_decisoes
  for each row execute function private.reapurar_por_decisao();

-- Feriado local cadastrado ou removido
create or replace function private.reapurar_por_feriado()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v public.feriados := coalesce(new, old); fu record;
begin
  if v.empresa_id is null or v.data >= current_date then return null; end if;
  for fu in
    select id from public.funcionarios
     where empresa_id = v.empresa_id and ativo and (v.filial_id is null or filial_id = v.filial_id)
  loop
    perform private.apurar_funcionario_dia(fu.id, v.data);
  end loop;
  return null;
end;
$$;
create trigger feriados_reapurar after insert or delete on public.feriados
  for each row execute function private.reapurar_por_feriado();

-- Jornada nova com vigência no passado (até 62 dias)
create or replace function private.reapurar_por_jornada()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.apurar_periodo(new.funcionario_id, greatest(new.vigente_desde, current_date - 62), current_date);
  return null;
end;
$$;
create trigger jornadas_reapurar after insert on public.jornadas_funcionario
  for each row execute function private.reapurar_por_jornada();

revoke all on function private.reapurar_por_decisao(), private.reapurar_por_feriado(), private.reapurar_por_jornada()
  from public, anon, authenticated;

-- Botão "Recalcular" do painel (dono/admin/RH com 2FA; até 92 dias por vez).
create or replace function public.reapurar_funcionario(p_funcionario uuid, p_de date, p_ate date)
returns int
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.pode_gerir_funcionario(p_funcionario) then
    raise exception 'Sem permissão para recalcular este funcionário.' using errcode = '42501';
  end if;
  if p_de is null or p_ate is null or p_ate < p_de or p_ate - p_de > 92 then
    raise exception 'Período inválido (máximo de 3 meses por vez).' using errcode = 'P0001';
  end if;
  return private.apurar_periodo(p_funcionario, p_de, p_ate);
end;
$$;
revoke all on function public.reapurar_funcionario(uuid, date, date) from public, anon;
grant execute on function public.reapurar_funcionario(uuid, date, date) to authenticated;
