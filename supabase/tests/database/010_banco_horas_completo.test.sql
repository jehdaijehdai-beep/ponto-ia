-- Ponto.IA — Banco de horas completo: folga do banco, pagamento, ajuste e vencimento.
begin;
select plan(22);

create temp table j as select '{"entrada":"08:00","saida_intervalo":"12:00","volta_intervalo":"13:00","saida":"17:00"}'::jsonb as d;
create function pg_temp.m(variadic h text[]) returns int[] language sql as $$ select array(select private.hhmm_min(x) from unnest(h) x) $$;

-- Motor
select is(private.apurar_calculo((select d from j), '{}', false, true, null, 5, 10, 'passado', true) - 'alertas' - 'intervalo' - 'noturno' - 'tolerancia' - 'previsto' - 'trabalhado' - 'extra' - 'extra_repouso',
  '{"saldo":-480,"atraso":0,"devido":480,"abonado":0,"compensado":480,"falta":"justificada","situacao":"falta"}'::jsonb,
  'Folga do banco (dia inteiro): não é falta injustificada, mas tira 8h do saldo');
select is((private.apurar_calculo((select d from j), pg_temp.m('10:00','12:00','13:00','17:00'), false, false, 120, 5, 10, 'passado', true)->>'atraso')::int, 0,
  'Chegar 2h mais tarde usando o banco: não conta atraso');
select is((private.apurar_calculo((select d from j), pg_temp.m('10:00','12:00','13:00','17:00'), false, false, 120, 5, 10, 'passado', true)->>'saldo')::int, -120,
  '... e as 2h saem do saldo');

-- Dados
insert into auth.users (id, email, aud, role) values
  ('aa000000-0000-0000-0000-000000000001', 'rh@c.local',     'authenticated', 'authenticated'),
  ('aa000000-0000-0000-0000-000000000002', 'gestor@c.local', 'authenticated', 'authenticated'),
  ('aa000000-0000-0000-0000-000000000004', 'outro@c.local',  'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('aa100000-0000-0000-0000-000000000001', 'Completo Ltda', '98765432000198'),
  ('aa100000-0000-0000-0000-000000000002', 'Outra Ltda', '13579246000101');
-- Apuração vale desde 2020 (os testes usam dias sem batida antes da primeira marcação).
insert into public.regras_empresa (empresa_id, inicio_apuracao) values ('aa100000-0000-0000-0000-000000000001', '2020-01-01'), ('aa100000-0000-0000-0000-000000000002', '2020-01-01');
insert into public.filiais (id, empresa_id, nome, fuso) values
  ('aa200000-0000-0000-0000-000000000001', 'aa100000-0000-0000-0000-000000000001', 'Matriz', 'America/Sao_Paulo');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('aa000000-0000-0000-0000-000000000001', 'aa100000-0000-0000-0000-000000000001', 'rh'),
  ('aa000000-0000-0000-0000-000000000002', 'aa100000-0000-0000-0000-000000000001', 'gestor'),
  ('aa000000-0000-0000-0000-000000000004', 'aa100000-0000-0000-0000-000000000002', 'dono');
insert into public.funcionarios (id, empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado) values
  ('aa300000-0000-0000-0000-000000000001', 'aa100000-0000-0000-0000-000000000001', 'aa200000-0000-0000-0000-000000000001',
   'Func', private.cifrar('52998224725'), private.hmac('52998224725'), '***.982.247-**');
insert into public.jornadas_funcionario (empresa_id, funcionario_id, vigente_desde, tipo, dias, carga_semanal_min)
select 'aa100000-0000-0000-0000-000000000001', 'aa300000-0000-0000-0000-000000000001', '2026-11-26', '5x2',
       jsonb_build_array(d, d, d, d, d, null, null), 2400 from j;
-- A partir de 27/11 sem dias de trabalho (o teste não depende da data de hoje)
insert into public.jornadas_funcionario (empresa_id, funcionario_id, vigente_desde, tipo, dias, carga_semanal_min)
values ('aa100000-0000-0000-0000-000000000001', 'aa300000-0000-0000-0000-000000000001', '2026-11-27', 'personalizada', '[null,null,null,null,null,null,null]', 0);

-- Crédito de 10h antigo (já vencido) e de 3h recente, para os testes de pagamento e vencimento
insert into public.banco_horas_lancamentos (empresa_id, funcionario_id, data, minutos, tipo, origem, regime, vence_em, motivo) values
  ('aa100000-0000-0000-0000-000000000001', 'aa300000-0000-0000-0000-000000000001', current_date - 200, 600, 'credito', 'manual', 'ate_15_12_2026', current_date - 20, 'teste'),
  ('aa100000-0000-0000-0000-000000000001', 'aa300000-0000-0000-0000-000000000001', current_date - 10, 180, 'credito', 'manual', 'ate_15_12_2026', current_date + 10, 'teste');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aa000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);

-- Folga do banco lançada pelo RH em 26/11 (sem batidas): compensação
select lives_ok($$ select public.registrar_tratamento('aa300000-0000-0000-0000-000000000001', 'folga_banco', '2026-11-26', '2026-11-26', true) $$,
  'RH lança folga do banco de horas');
select is((select falta || ' ' || compensado_min from public.apuracao_diaria where funcionario_id = 'aa300000-0000-0000-0000-000000000001' and data = '2026-11-26'),
  'justificada 480', 'Dia da folga: justificado, 8h compensadas');
select is((select array_agg(tipo || ' ' || minutos order by id) from public.banco_horas_lancamentos where funcionario_id = 'aa300000-0000-0000-0000-000000000001' and data = '2026-11-26'),
  array['debito -480'], 'Extrato não duplica: as 8h já tinham saído do saldo pela falta');

-- Pagamento e ajuste
select throws_ok($$ select public.lancar_banco_horas('aa300000-0000-0000-0000-000000000001', current_date, 100000, 'pagamento', 'ate_15_12_2026', 'Pagamento na folha') $$,
  'P0001', 'O pagamento é maior que o saldo positivo deste banco.', 'Pagar mais que o saldo é recusado');
select throws_ok($$ select public.lancar_banco_horas('aa300000-0000-0000-0000-000000000001', current_date, 60, 'ajuste', 'novo', 'x') $$,
  'P0001', 'Explique o motivo do lançamento.', 'Ajuste sem motivo é recusado');
select throws_ok($$ select public.lancar_banco_horas('aa300000-0000-0000-0000-000000000001', current_date, 60, 'credito', 'novo', 'Tentativa de crédito') $$,
  'P0001', null, 'Tipo fora da lista é recusado');
select lives_ok($$ select public.lancar_banco_horas('aa300000-0000-0000-0000-000000000001', current_date, 60, 'pagamento', 'ate_15_12_2026', 'Pagamento na folha de novembro') $$,
  'RH lança pagamento de 1h na folha');
select is((select minutos || ' ' || origem || ' ' || (autor_id is not null) from public.banco_horas_lancamentos where tipo = 'pagamento' and funcionario_id = 'aa300000-0000-0000-0000-000000000001'), '-60 manual true',
  'Pagamento entra negativo, manual e com autor');
select lives_ok($$ select public.lancar_banco_horas('aa300000-0000-0000-0000-000000000001', current_date, -30, 'ajuste', 'novo', 'Correção combinada com o funcionário') $$,
  'RH lança ajuste negativo no saldo novo');
select throws_ok($$ insert into public.banco_horas_lancamentos (empresa_id, funcionario_id, data, minutos, tipo, origem, regime)
  values ('aa100000-0000-0000-0000-000000000001', 'aa300000-0000-0000-0000-000000000001', current_date, 999, 'ajuste', 'manual', 'novo') $$,
  '42501', null, 'Ninguém insere direto no extrato');

-- Horas a vencer (view) antes do vencimento automático
select is((select a_vencer_30d_min from public.banco_horas_saldos where funcionario_id = 'aa300000-0000-0000-0000-000000000001'),
  600 + 180 - 480 - 60 - 30 + 30, 'A vencer em 30 dias considera o que já foi usado (consumo dos mais antigos primeiro)');

select set_config('request.jwt.claims', '{"sub":"aa000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.lancar_banco_horas('aa300000-0000-0000-0000-000000000001', current_date, 60, 'ajuste', 'novo', 'Gestor tentando') $$,
  '42501', null, 'Gestor não lança no banco de horas');
select set_config('request.jwt.claims', '{"sub":"aa000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.lancar_banco_horas('aa300000-0000-0000-0000-000000000001', current_date, 60, 'ajuste', 'novo', 'RH sem 2FA') $$,
  '42501', null, 'RH sem 2FA não lança');

reset role;
select ok(exists (select 1 from public.auditoria where entidade = 'banco_horas_lancamentos' and depois->>'tipo' = 'pagamento'), 'Lançamento manual fica na auditoria');
-- Vencimento: 600 vencidos − usados (480 compensação... no regime antigo: 480 folga + 60 pagamento) = 60 a pagar
select ok(private.vencer_banco_horas() >= 1, 'Job de vencimento encontra o saldo vencido');
select is((select minutos || ' ' || regime from public.banco_horas_lancamentos where tipo = 'vencimento' and funcionario_id = 'aa300000-0000-0000-0000-000000000001'), '-60 ate_15_12_2026',
  'Vence só o que sobrou do crédito antigo (600 − 480 − 60 = 60 min) e no saldo antigo');
select is(private.vencer_banco_horas(), 0, 'Rodar de novo não vence duas vezes');
select is((select schedule from cron.job where jobname = 'ponto-banco-vencimentos'), '45 6 * * *', 'Job de vencimento agendado');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aa000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.banco_horas_lancamentos), 0, 'Outra empresa não vê o extrato');

select * from finish();
rollback;
