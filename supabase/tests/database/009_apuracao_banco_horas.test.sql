-- Ponto.IA — Apuração automática e banco de horas.
-- Os exemplos são os mesmos de apps/web/src/lib/jornada/__tests__/apuracao.test.ts (gabarito comum).
begin;
select plan(36);

-- Jornada 5x2: seg–sex 08:00–12:00 / 13:00–17:00
create temp table j as select '{"entrada":"08:00","saida_intervalo":"12:00","volta_intervalo":"13:00","saida":"17:00"}'::jsonb as d;
create function pg_temp.m(variadic h text[]) returns int[] language sql as $$ select array(select private.hhmm_min(x) from unnest(h) x) $$;
create function pg_temp.calc(dia jsonb, marc int[], feriado boolean default false, inteiro boolean default false, minutos int default null, momento text default 'passado')
  returns jsonb language sql as $$ select private.apurar_calculo(dia, marc, feriado, inteiro, minutos, 5, 10, momento) $$;

-- ---------------------------------------------------------------- motor
select is(pg_temp.calc((select d from j), pg_temp.m('08:03','12:00','13:01','17:04')) - 'alertas' - 'intervalo',
  '{"previsto":480,"trabalhado":480,"saldo":0,"extra":0,"extra_repouso":0,"atraso":0,"devido":0,"abonado":0,"compensado":0,"noturno":0,"falta":"nao","situacao":"normal","tolerancia":true}'::jsonb,
  'Ex. 1 — dia normal com tolerância: saldo 0');
select is((pg_temp.calc((select d from j), pg_temp.m('07:58','12:00','13:00','18:30'))->>'extra')::int, 92, 'Ex. 2 — extra 1h32 (Súmula 366: conta tudo)');
select is((pg_temp.calc((select d from j), pg_temp.m('08:25','12:00','13:00','17:00'))->>'saldo')::int, -25, 'Ex. 3 — atraso de 25 min');
select is((pg_temp.calc((select d from j), pg_temp.m('08:25','12:00','13:00','17:00'))->>'atraso')::int, 25, 'Ex. 3 — atraso registrado');
select is((pg_temp.calc(null, pg_temp.m('08:00','12:00','13:00','15:00'))->>'extra_repouso')::int, 360, 'Ex. 4 — domingo: 6h em repouso (dobro)');
select is(pg_temp.calc((select d from j), '{}', false, true)->>'falta', 'justificada', 'Ex. 5 — falta com atestado: justificada');
select is((pg_temp.calc((select d from j), '{}')->>'saldo')::int, -480, 'Ex. 5b — falta sem justificativa: −8h');
select is((pg_temp.calc((select d from j), pg_temp.m('08:05','11:56','13:04','17:00'))->>'saldo')::int, -13, 'Tolerância estourada no dia (13 min): conta tudo');
select is(pg_temp.calc((select d from j), pg_temp.m('08:00','12:00','13:00'))->>'situacao', 'incompleto', 'Batidas ímpares: incompleto');
select is(pg_temp.calc((select d from j), '{}', momento => 'hoje')->>'situacao', 'em_andamento', 'Hoje sem batidas: em andamento');
select is((pg_temp.calc((select d from j), pg_temp.m('08:00','12:00','13:00','15:00'), minutos => 120)->>'saldo')::int, 0, 'Declaração de 2h cobre a saída antecipada');
select is((pg_temp.calc((select d from j), pg_temp.m('09:00','12:00','13:00','17:00'), minutos => 60)->>'atraso')::int, 0, 'Atraso coberto não conta como atraso');
select is((pg_temp.calc((select d from j), pg_temp.m('08:00','10:00'), inteiro => true)->>'abonado')::int, 360, 'Atestado do dia com batidas cobre o restante');
select is((pg_temp.calc((select d from j), pg_temp.m('08:00','12:00'), feriado => true)->>'extra_repouso')::int, 240, 'Feriado trabalhado vai para repouso');
select is((pg_temp.calc((select d from j), pg_temp.m('08:00','12:00','13:00','19:30'))->'alertas'->>0), 'Hora extra acima do limite de 2h no dia (2h30) — CLT art. 59.', 'Alerta de mais de 2h extras');
select is((pg_temp.calc('{"entrada":"22:00","saida_intervalo":"01:00","volta_intervalo":"02:00","saida":"05:00"}', pg_temp.m('22:00','01:00','02:00','05:00'))->>'noturno')::int,
  411, 'Noturno 22h–5h com hora reduzida: 6h → 6h51');

-- ---------------------------------------------------------------- dados
insert into auth.users (id, email, aud, role) values
  ('a9000000-0000-0000-0000-000000000001', 'rh@b.local',     'authenticated', 'authenticated'),
  ('a9000000-0000-0000-0000-000000000002', 'gestor@b.local', 'authenticated', 'authenticated'),
  ('a9000000-0000-0000-0000-000000000004', 'outro@b.local',  'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('a9100000-0000-0000-0000-000000000001', 'Banco Ltda', '98765432000198'),
  ('a9100000-0000-0000-0000-000000000002', 'Outra Ltda', '13579246000101');
insert into public.filiais (id, empresa_id, nome, fuso) values
  ('a9200000-0000-0000-0000-000000000001', 'a9100000-0000-0000-0000-000000000001', 'Matriz', 'America/Fortaleza');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('a9000000-0000-0000-0000-000000000001', 'a9100000-0000-0000-0000-000000000001', 'rh'),
  ('a9000000-0000-0000-0000-000000000002', 'a9100000-0000-0000-0000-000000000001', 'gestor'),
  ('a9000000-0000-0000-0000-000000000004', 'a9100000-0000-0000-0000-000000000002', 'dono');
insert into public.funcionarios (id, empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado) values
  ('a9300000-0000-0000-0000-000000000001', 'a9100000-0000-0000-0000-000000000001', 'a9200000-0000-0000-0000-000000000001',
   'Func', private.cifrar('52998224725'), private.hmac('52998224725'), '***.982.247-**');

-- Batidas de seg 23/11 (normal) e ter 24/11 (extra 1h32), hora de Fortaleza
do $$
declare
  t timestamptz; v_nsr bigint; v_ant text; v_hash text; i int := 0;
  tipos public.tipo_marcacao[] := array['entrada','saida_almoco','volta_almoco','saida'];
  h text;
begin
  insert into private.contadores_nsr (empresa_id) values ('a9100000-0000-0000-0000-000000000001') on conflict do nothing;
  foreach h in array array['2026-11-23 08:03','2026-11-23 12:00','2026-11-23 13:01','2026-11-23 17:04',
                           '2026-11-24 07:58','2026-11-24 12:00','2026-11-24 13:00','2026-11-24 18:30'] loop
    i := i + 1;
    t := (h || ':00-03')::timestamptz;
    select ultimo_nsr + 1, ultimo_hash into v_nsr, v_ant from private.contadores_nsr where empresa_id = 'a9100000-0000-0000-0000-000000000001' for update;
    v_hash := private.calcular_hash_marcacao(v_nsr, 'a9100000-0000-0000-0000-000000000001', 'a9300000-0000-0000-0000-000000000001', tipos[((i - 1) % 4) + 1], t, v_ant);
    insert into public.marcacoes (empresa_id, filial_id, funcionario_id, nsr, tipo, data_hora, fuso, metodo_identificacao, hash, hash_anterior)
    values ('a9100000-0000-0000-0000-000000000001', 'a9200000-0000-0000-0000-000000000001', 'a9300000-0000-0000-0000-000000000001',
            v_nsr, tipos[((i - 1) % 4) + 1], t, 'America/Fortaleza', 'pin', v_hash, v_ant);
    update private.contadores_nsr set ultimo_nsr = v_nsr, ultimo_hash = v_hash where empresa_id = 'a9100000-0000-0000-0000-000000000001';
  end loop;
end $$;

-- Jornada com vigência em 23/11: o gatilho apura sozinho de 23/11 até ontem
insert into public.jornadas_funcionario (empresa_id, funcionario_id, vigente_desde, tipo, dias, carga_semanal_min)
select 'a9100000-0000-0000-0000-000000000001', 'a9300000-0000-0000-0000-000000000001', '2026-11-23', '5x2',
       jsonb_build_array(d, d, d, d, d, null, null), 2400 from j;

select is((select saldo_min from public.apuracao_diaria where funcionario_id = 'a9300000-0000-0000-0000-000000000001' and data = '2026-11-23'), 0, 'Cadastro da jornada já apura 23/11: saldo 0');
select is((select saldo_min from public.apuracao_diaria where funcionario_id = 'a9300000-0000-0000-0000-000000000001' and data = '2026-11-24'), 92, '24/11 apurado: +1h32');
select is((select situacao from public.apuracao_diaria where funcionario_id = 'a9300000-0000-0000-0000-000000000001' and data = '2026-11-25'), 'falta', '25/11 sem batidas: falta');
select is((select regime from public.apuracao_diaria where funcionario_id = 'a9300000-0000-0000-0000-000000000001' and data = '2026-11-24'), 'ate_15_12_2026', 'Dia antes de 16/12/2026 no regime antigo');
select is((select tipo || ' ' || minutos from public.banco_horas_lancamentos where funcionario_id = 'a9300000-0000-0000-0000-000000000001' and data = '2026-11-24'), 'credito 92', 'Banco de horas: crédito de 92 min em 24/11');
select is((select vence_em from public.banco_horas_lancamentos where funcionario_id = 'a9300000-0000-0000-0000-000000000001' and data = '2026-11-24'), date '2027-05-24', 'Vencimento padrão em 6 meses');
select ok(not exists (select 1 from public.banco_horas_lancamentos where funcionario_id = 'a9300000-0000-0000-0000-000000000001' and data = '2026-11-23'), 'Dia com saldo 0 não gera lançamento');

-- Recálculo idempotente: rodar de novo não duplica
select private.apurar_periodo('a9300000-0000-0000-0000-000000000001', '2026-11-23', '2026-11-30');
select is((select count(*)::int from public.banco_horas_lancamentos where funcionario_id = 'a9300000-0000-0000-0000-000000000001' and data = '2026-11-24'), 1, 'Recalcular sem mudanças não duplica lançamentos');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a9000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);

-- Atestado aprovado em 25/11: o gatilho recalcula e lança a diferença (extrato somente inserção)
select public.registrar_tratamento('a9300000-0000-0000-0000-000000000001', 'atestado', '2026-11-25', '2026-11-25', true);
select is((select falta from public.apuracao_diaria where funcionario_id = 'a9300000-0000-0000-0000-000000000001' and data = '2026-11-25'), 'justificada', 'Atestado aprovado recalcula 25/11: falta justificada');
select is((select array_agg(tipo || ' ' || minutos order by id) from public.banco_horas_lancamentos where funcionario_id = 'a9300000-0000-0000-0000-000000000001' and data = '2026-11-25'),
  array['debito -480', 'recalculo 480'], 'Extrato mantém o débito e lança o recálculo (+8h)');
select is((select sum(minutos)::int from public.banco_horas_lancamentos where funcionario_id = 'a9300000-0000-0000-0000-000000000001' and data <= '2026-11-30'), 92 - 480 * 3,
  'Saldo = +92 (24/11) − 8h × 3 faltas (26, 27 e 30/11)');

select throws_ok($$ update public.banco_horas_lancamentos set minutos = 1 $$, '42501', null, 'Extrato do banco de horas não pode ser alterado');
select throws_ok($$ insert into public.apuracao_diaria (empresa_id, funcionario_id, data, previsto_min, trabalhado_min, saldo_min, extra_min,
  extra_repouso_min, atraso_min, devido_min, abonado_min, noturno_min, falta, situacao, tolerancia_aplicada, feriado, regime)
  values ('a9100000-0000-0000-0000-000000000001', 'a9300000-0000-0000-0000-000000000001', '2026-11-28', 0,0,0,0,0,0,0,0,0,'nao','normal',false,false,'novo') $$,
  '42501', null, 'Usuário não grava apuração direto');
select lives_ok($$ select public.reapurar_funcionario('a9300000-0000-0000-0000-000000000001', '2026-11-01', '2026-11-30') $$, 'RH recalcula o mês');
select throws_ok($$ select public.reapurar_funcionario('a9300000-0000-0000-0000-000000000001', '2026-01-01', '2026-11-30') $$, 'P0001', null,
  'Recalcular mais de 3 meses de uma vez é recusado');

-- Feriado municipal em 26/11: falta vira feriado e o débito é estornado
insert into public.feriados (empresa_id, data, descricao) values ('a9100000-0000-0000-0000-000000000001', '2026-11-26', 'Feriado municipal');
select is((select situacao || ' ' || saldo_min from public.apuracao_diaria where funcionario_id = 'a9300000-0000-0000-0000-000000000001' and data = '2026-11-26'), 'repouso 0', 'Feriado cadastrado recalcula 26/11');

select set_config('request.jwt.claims', '{"sub":"a9000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select ok((select count(*) from public.banco_horas_lancamentos) > 0, 'Gestor da filial vê o extrato');
select throws_ok($$ select public.reapurar_funcionario('a9300000-0000-0000-0000-000000000001', '2026-11-01', '2026-11-30') $$, '42501', null, 'Gestor não recalcula');

select set_config('request.jwt.claims', '{"sub":"a9000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.apuracao_diaria) + (select count(*)::int from public.banco_horas_lancamentos) + (select count(*)::int from public.banco_horas_saldos),
  0, 'Outra empresa não vê apuração nem banco de horas');

reset role;
select is((select schedule from cron.job where jobname = 'ponto-apuracao-diaria'), '30 6 * * *', 'Job noturno agendado (03:30 em Brasília)');

select * from finish();
rollback;
