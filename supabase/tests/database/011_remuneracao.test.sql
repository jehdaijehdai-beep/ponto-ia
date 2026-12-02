-- Ponto.IA — Remuneração: só dono/admin/RH com 2FA; histórico imutável.
begin;
select plan(10);

insert into auth.users (id, email, aud, role) values
  ('ab000000-0000-0000-0000-000000000001', 'rh@r.local',     'authenticated', 'authenticated'),
  ('ab000000-0000-0000-0000-000000000002', 'gestor@r.local', 'authenticated', 'authenticated'),
  ('ab000000-0000-0000-0000-000000000004', 'outro@r.local',  'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('ab100000-0000-0000-0000-000000000001', 'Salario Ltda', '98765432000198'),
  ('ab100000-0000-0000-0000-000000000002', 'Outra Ltda', '13579246000101');
insert into public.filiais (id, empresa_id, nome) values
  ('ab200000-0000-0000-0000-000000000001', 'ab100000-0000-0000-0000-000000000001', 'Matriz');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('ab000000-0000-0000-0000-000000000001', 'ab100000-0000-0000-0000-000000000001', 'rh'),
  ('ab000000-0000-0000-0000-000000000002', 'ab100000-0000-0000-0000-000000000001', 'gestor'),
  ('ab000000-0000-0000-0000-000000000004', 'ab100000-0000-0000-0000-000000000002', 'dono');
insert into public.funcionarios (id, empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado) values
  ('ab300000-0000-0000-0000-000000000001', 'ab100000-0000-0000-0000-000000000001', 'ab200000-0000-0000-0000-000000000001',
   'Func', private.cifrar('52998224725'), private.hmac('52998224725'), '***.982.247-**');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"ab000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select lives_ok($$ select public.definir_salario('ab300000-0000-0000-0000-000000000001', '2026-01-01', 2100) $$, 'RH cadastra o salário');
select lives_ok($$ select public.definir_salario('ab300000-0000-0000-0000-000000000001', '2027-01-01', 2310.555) $$, 'RH cadastra o reajuste');
select is((select array_agg(salario_mensal order by vigente_desde) from public.funcionarios_remuneracao), array[2100.00, 2310.56]::numeric[], 'Histórico com centavos arredondados');
select throws_ok($$ select public.definir_salario('ab300000-0000-0000-0000-000000000001', '2027-01-01', 0) $$, 'P0001', null, 'Salário zero é recusado');
select throws_ok($$ update public.funcionarios_remuneracao set salario_mensal = 1 $$, '42501', null, 'Salário registrado não pode ser alterado');
select throws_ok($$ insert into public.funcionarios_remuneracao (empresa_id, funcionario_id, vigente_desde, salario_mensal)
  values ('ab100000-0000-0000-0000-000000000001', 'ab300000-0000-0000-0000-000000000001', '2026-06-01', 5000) $$, '42501', null, 'Ninguém insere direto na tabela');

select set_config('request.jwt.claims', '{"sub":"ab000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.funcionarios_remuneracao), 0, 'RH sem 2FA não vê salários');

select set_config('request.jwt.claims', '{"sub":"ab000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.funcionarios_remuneracao), 0, 'Gestor não vê salários');
select throws_ok($$ select public.definir_salario('ab300000-0000-0000-0000-000000000001', '2027-02-01', 3000) $$, '42501', null, 'Gestor não altera salário');

select set_config('request.jwt.claims', '{"sub":"ab000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.funcionarios_remuneracao), 0, 'Outra empresa não vê salários');

select * from finish();
rollback;
