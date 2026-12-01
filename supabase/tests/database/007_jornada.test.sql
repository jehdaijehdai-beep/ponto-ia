-- Ponto.IA — Testes de jornada contratual e regras da empresa.
begin;
select plan(14);

insert into auth.users (id, email, aud, role) values
  ('a7000000-0000-0000-0000-000000000001', 'rh@j.local',     'authenticated', 'authenticated'),
  ('a7000000-0000-0000-0000-000000000002', 'gestor@j.local', 'authenticated', 'authenticated'),
  ('a7000000-0000-0000-0000-000000000003', 'dono@j.local',   'authenticated', 'authenticated'),
  ('a7000000-0000-0000-0000-000000000004', 'outro@j.local',  'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('a7100000-0000-0000-0000-000000000001', 'Jornada Ltda', '98765432000198'),
  ('a7100000-0000-0000-0000-000000000002', 'Outra Ltda', '13579246000101');
insert into public.filiais (id, empresa_id, nome) values
  ('a7200000-0000-0000-0000-000000000001', 'a7100000-0000-0000-0000-000000000001', 'Matriz');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('a7000000-0000-0000-0000-000000000001', 'a7100000-0000-0000-0000-000000000001', 'rh'),
  ('a7000000-0000-0000-0000-000000000002', 'a7100000-0000-0000-0000-000000000001', 'gestor'),
  ('a7000000-0000-0000-0000-000000000003', 'a7100000-0000-0000-0000-000000000001', 'dono'),
  ('a7000000-0000-0000-0000-000000000004', 'a7100000-0000-0000-0000-000000000002', 'dono');
insert into public.funcionarios (id, empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado) values
  ('a7300000-0000-0000-0000-000000000001', 'a7100000-0000-0000-0000-000000000001', 'a7200000-0000-0000-0000-000000000001',
   'Func', private.cifrar('52998224725'), private.hmac('52998224725'), '***.982.247-**');

select ok(private.jornada_dias_validos('[{"entrada":"08:00","saida_intervalo":"12:00","volta_intervalo":"13:00","saida":"17:00"},null,null,null,null,null,null]'),
  'Dia com intervalo válido');
select ok(private.jornada_dias_validos('[{"entrada":"22:00","saida_intervalo":"01:00","volta_intervalo":"02:00","saida":"05:00"},null,null,null,null,null,null]'),
  'Jornada noturna atravessando a meia-noite é válida');
select ok(not private.jornada_dias_validos('[{"entrada":"08:00","saida_intervalo":"13:00","volta_intervalo":"12:00","saida":"17:00"},null,null,null,null,null,null]'),
  'Intervalo invertido é recusado');
select ok(not private.jornada_dias_validos('[{"entrada":"8h","saida":"17:00"},null,null,null,null,null,null]'), 'Horário fora do formato é recusado');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a7000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select lives_ok($$ select public.definir_jornada('a7300000-0000-0000-0000-000000000001', '2026-12-16', '5x2',
  '[{"entrada":"08:00","saida_intervalo":"12:00","volta_intervalo":"13:00","saida":"17:00"},{"entrada":"08:00","saida_intervalo":"12:00","volta_intervalo":"13:00","saida":"17:00"},{"entrada":"08:00","saida_intervalo":"12:00","volta_intervalo":"13:00","saida":"17:00"},{"entrada":"08:00","saida_intervalo":"12:00","volta_intervalo":"13:00","saida":"17:00"},{"entrada":"08:00","saida_intervalo":"12:00","volta_intervalo":"13:00","saida":"17:00"},null,null]',
  2400) $$, 'RH define a jornada 5x2 de 40h');
select throws_ok($$ select public.definir_jornada('a7300000-0000-0000-0000-000000000001', '2026-12-16', '5x2', '[null,null,null]', 0) $$,
  'P0001', null, 'Jornada sem os 7 dias é recusada');
select is((select count(*)::int from public.jornadas_funcionario), 1, 'RH vê a jornada');
select throws_ok($$ update public.jornadas_funcionario set carga_semanal_min = 0 $$, '42501', null, 'Jornada não pode ser alterada (histórico)');
select throws_ok($$ insert into public.regras_empresa (empresa_id) values ('a7100000-0000-0000-0000-000000000001') $$,
  '42501', null, 'RH não altera as regras da empresa');

select set_config('request.jwt.claims', '{"sub":"a7000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.definir_jornada('a7300000-0000-0000-0000-000000000001', '2027-01-01', '5x2',
  '[null,null,null,null,null,null,null]', 0) $$, '42501', null, 'Gestor não altera jornada');

select set_config('request.jwt.claims', '{"sub":"a7000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select lives_ok($$ insert into public.regras_empresa (empresa_id, norma_coletiva_8h24) values ('a7100000-0000-0000-0000-000000000001', true) $$,
  'Dono grava as regras da empresa');
select is((select destino_saldo from public.regras_empresa), 'banco', 'Padrão do saldo positivo é banco de horas');

select set_config('request.jwt.claims', '{"sub":"a7000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.jornadas_funcionario), 0, 'Outra empresa não vê a jornada');
select is((select count(*)::int from public.regras_empresa), 0, 'Outra empresa não vê as regras');

select * from finish();
rollback;
