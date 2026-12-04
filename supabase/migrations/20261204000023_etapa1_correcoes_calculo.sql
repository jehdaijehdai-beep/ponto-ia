-- Ponto.IA — Etapa 1 do plano de melhorias (docs/ANALISE-MELHORIAS.md): correções de cálculo.
--  E1  A apuração só começa quando a empresa passa a usar o ponto (regras_empresa.inicio_apuracao,
--      preenchido sozinho na primeira batida e ajustável na tela de regras) e nunca antes da admissão.
--  E3  Sai a opção "misto" do destino do saldo (só banco ou pagar).
--  E4  Mudar as regras de horas (tolerâncias, destino, início) recalcula os dias em aberto.
--  E7  Batida que chega atrasada (tablet sem internet) recalcula o dia na hora; botão "Recalcular"
--      para a empresa toda; mudar a data de admissão recalcula o funcionário.

-- -----------------------------------------------------------------------------
-- Regras: início da apuração e fim do "misto"
-- -----------------------------------------------------------------------------
alter table public.regras_empresa add column inicio_apuracao date
  check (inicio_apuracao >= date '2020-01-01');
comment on column public.regras_empresa.inicio_apuracao is
  'Primeiro dia apurado (faltas, extras, banco). Preenchido na primeira batida da empresa; dono/admin podem ajustar.';

update public.regras_empresa set destino_saldo = 'banco' where destino_saldo = 'misto';
alter table public.regras_empresa drop constraint regras_empresa_destino_saldo_check;
alter table public.regras_empresa add constraint regras_empresa_destino_saldo_check check (destino_saldo in ('banco', 'pagar'));

-- Empresas que já batem ponto: começa no dia da primeira batida.
insert into public.regras_empresa (empresa_id, inicio_apuracao)
select m.empresa_id, min((m.data_hora at time zone m.fuso)::date)
  from public.marcacoes m group by m.empresa_id
on conflict (empresa_id) do update set inicio_apuracao = excluded.inicio_apuracao
 where public.regras_empresa.inicio_apuracao is null;

-- -----------------------------------------------------------------------------
-- Apuração do dia: respeita o início da apuração e a admissão
-- -----------------------------------------------------------------------------
create or replace function private.apurar_funcionario_dia(p_func uuid, p_data date)
returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  f record; j record; r record;
  v_marc int[]; v_feriado boolean; v_inteiro boolean; v_min int; v_compensa boolean;
  v_dia jsonb; v_comp date; v_fora boolean := false;
  v_res jsonb; v_desejado int := 0; v_lancado int; v_ja_lancou boolean; v_diff int;
  v_regime text := case when p_data < date '2026-12-16' then 'ate_15_12_2026' else 'novo' end;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_func::text || p_data::text, 0));

  select fu.id, fu.empresa_id, fu.filial_id, fu.data_admissao, fl.fuso into f
    from public.funcionarios fu join public.filiais fl on fl.id = fu.filial_id
   where fu.id = p_func;
  if f.id is null or p_data >= (now() at time zone f.fuso)::date then return false; end if;
  -- Mês fechado: nada muda (correções entram como ajuste no mês seguinte).
  if private.mes_fechado(f.empresa_id, p_data) then return false; end if;

  select re.tolerancia_marcacao_min tm, re.tolerancia_dia_min td, re.destino_saldo destino, re.prazo_banco prazo,
         re.inicio_apuracao inicio into r
    from public.regras_empresa re where re.empresa_id = f.empresa_id;

  select id, dias into j from public.jornadas_funcionario
   where funcionario_id = p_func and vigente_desde <= p_data
   order by vigente_desde desc, criado_em desc limit 1;

  -- Antes de a empresa começar a usar o ponto (ou antes da admissão) não há o que apurar:
  -- sem isso, todos os dias anteriores viravam falta e o banco de horas ficava negativo.
  if r.inicio is null or p_data < r.inicio or (f.data_admissao is not null and p_data < f.data_admissao) then
    v_fora := true;
  end if;

  if j.id is null or v_fora then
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

    if coalesce(r.destino, 'banco') = 'banco' and v_res->>'situacao' in ('normal', 'repouso', 'falta') then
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
-- Batida nova: marca o início da apuração e recalcula dia que já passou
-- -----------------------------------------------------------------------------
create or replace function private.marcacao_inserida()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_dia date := (new.data_hora at time zone new.fuso)::date;
begin
  if not exists (select 1 from public.regras_empresa where empresa_id = new.empresa_id and inicio_apuracao is not null) then
    insert into public.regras_empresa (empresa_id, inicio_apuracao) values (new.empresa_id, v_dia)
    on conflict (empresa_id) do update set inicio_apuracao = excluded.inicio_apuracao
     where public.regras_empresa.inicio_apuracao is null;
  end if;
  -- Dia já encerrado (batida que estava guardada no tablet sem internet): recalcula agora.
  if v_dia < (now() at time zone new.fuso)::date then
    perform private.apurar_funcionario_dia(new.funcionario_id, v_dia);
  end if;
  return null;
end;
$$;
create trigger marcacoes_apurar after insert on public.marcacoes
  for each row execute function private.marcacao_inserida();

-- -----------------------------------------------------------------------------
-- Regras de horas alteradas pelo painel: recalcula os últimos 62 dias (meses fechados não mudam)
-- -----------------------------------------------------------------------------
create or replace function private.reapurar_por_regras()
returns trigger language plpgsql security definer set search_path = '' as $$
declare fu record;
begin
  -- A primeira batida também grava o início (sem usuário); ali não há dias anteriores a recalcular.
  if auth.uid() is null then return null; end if;
  for fu in
    select id from public.funcionarios
     where empresa_id = new.empresa_id and ativo
       and exists (select 1 from public.jornadas_funcionario j where j.funcionario_id = funcionarios.id)
  loop
    perform private.apurar_periodo(fu.id, current_date - 62, current_date);
  end loop;
  return null;
end;
$$;
create trigger regras_empresa_reapurar
  after update of tolerancia_marcacao_min, tolerancia_dia_min, destino_saldo, inicio_apuracao on public.regras_empresa
  for each row
  when (old.tolerancia_marcacao_min is distinct from new.tolerancia_marcacao_min
     or old.tolerancia_dia_min is distinct from new.tolerancia_dia_min
     or old.destino_saldo is distinct from new.destino_saldo
     or old.inicio_apuracao is distinct from new.inicio_apuracao)
  execute function private.reapurar_por_regras();

-- -----------------------------------------------------------------------------
-- Data de admissão alterada: recalcula o funcionário
-- -----------------------------------------------------------------------------
create or replace function private.reapurar_por_admissao()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.apurar_periodo(new.id, current_date - 62, current_date);
  return null;
end;
$$;
create trigger funcionarios_reapurar_admissao after update of data_admissao on public.funcionarios
  for each row when (old.data_admissao is distinct from new.data_admissao)
  execute function private.reapurar_por_admissao();

revoke all on function private.marcacao_inserida(), private.reapurar_por_regras(), private.reapurar_por_admissao()
  from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Botão "Recalcular" da empresa (dono/admin/RH com 2FA; até 92 dias; só funcionários que a pessoa gere)
-- -----------------------------------------------------------------------------
create or replace function public.reapurar_empresa(p_empresa uuid, p_de date, p_ate date)
returns int
language plpgsql volatile security definer set search_path = '' as $$
declare fu record; n int := 0;
begin
  if not private.tem_perfil(p_empresa, array['dono','admin','rh']::public.perfil_usuario[]) then
    raise exception 'Sem permissão para recalcular.' using errcode = '42501';
  end if;
  if p_de is null or p_ate is null or p_ate < p_de or p_ate - p_de > 92 then
    raise exception 'Período inválido (máximo de 3 meses por vez).' using errcode = 'P0001';
  end if;
  for fu in select id from public.funcionarios where empresa_id = p_empresa and ativo loop
    continue when not private.pode_gerir_funcionario(fu.id);
    n := n + private.apurar_periodo(fu.id, p_de, p_ate);
  end loop;
  return n;
end;
$$;
revoke all on function public.reapurar_empresa(uuid, date, date) from public, anon;
grant execute on function public.reapurar_empresa(uuid, date, date) to authenticated;

-- -----------------------------------------------------------------------------
-- Corrige os dados que já existem (dias antes do início/admissão deixam de contar)
-- -----------------------------------------------------------------------------
do $$
declare fu record;
begin
  for fu in
    select f.id from public.funcionarios f
     where exists (select 1 from public.jornadas_funcionario j where j.funcionario_id = f.id)
  loop
    perform private.apurar_periodo(fu.id, current_date - 92, current_date);
  end loop;
end $$;
