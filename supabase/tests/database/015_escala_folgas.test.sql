-- Ponto.IA — Escala de folgas: quem monta, efeito na apuração e trava do mês fechado.
begin;
select plan(15);

create temp table j as select '{"entrada":"08:00","saida_intervalo":"12:00","volta_intervalo":"13:00","saida":"17:00"}'::jsonb as d;
insert into auth.users (id, email, aud, role) values
  ('af000000-0000-0000-0000-000000000001', 'rh@e.local',       'authenticated', 'authenticated'),
  ('af000000-0000-0000-0000-000000000002', 'gestor@e.local',   'authenticated', 'authenticated'),
  ('af000000-0000-0000-0000-000000000003', 'contador@e.local', 'authenticated', 'authenticated'),
  ('af000000-0000-0000-0000-000000000004', 'outro@e.local',    'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('af100000-0000-0000-0000-000000000001', 'Escala Ltda', '98765432000198'),
  ('af100000-0000-0000-0000-000000000002', 'Outra Ltda', '13579246000101');
-- Apuração vale desde 2020 (os testes usam dias sem batida antes da primeira marcação).
insert into public.regras_empresa (empresa_id, inicio_apuracao) values ('af100000-0000-0000-0000-000000000001', '2020-01-01'), ('af100000-0000-0000-0000-000000000002', '2020-01-01');
insert into public.filiais (id, empresa_id, nome) values
  ('af200000-0000-0000-0000-000000000001', 'af100000-0000-0000-0000-000000000001', 'Matriz');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('af000000-0000-0000-0000-000000000001', 'af100000-0000-0000-0000-000000000001', 'rh'),
  ('af000000-0000-0000-0000-000000000002', 'af100000-0000-0000-0000-000000000001', 'gestor'),
  ('af000000-0000-0000-0000-000000000003', 'af100000-0000-0000-0000-000000000001', 'contador'),
  ('af000000-0000-0000-0000-000000000004', 'af100000-0000-0000-0000-000000000002', 'dono');
insert into public.funcionarios (id, empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado) values
  ('af300000-0000-0000-0000-000000000001', 'af100000-0000-0000-0000-000000000001', 'af200000-0000-0000-0000-000000000001',
   'Func', private.cifrar('52998224725'), private.hmac('52998224725'), '***.982.247-**');
-- Escala rotativa: horário em todos os 7 dias; as folgas vêm da escala
insert into public.jornadas_funcionario (empresa_id, funcionario_id, vigente_desde, tipo, dias, carga_semanal_min)
select 'af100000-0000-0000-0000-000000000001', 'af300000-0000-0000-0000-000000000001', '2026-11-01', 'personalizada', jsonb_build_array(d, d, d, d, d, d, d), 3360 from j;

select is((select situacao from public.apuracao_diaria where funcionario_id = 'af300000-0000-0000-0000-000000000001' and data = '2026-11-22'), 'falta',
  'Sem escala, domingo de jornada rotativa sem batida é falta');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"af000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select lives_ok($$ insert into public.escala_folgas (empresa_id, funcionario_id, data, criado_por)
  values ('af100000-0000-0000-0000-000000000001', 'af300000-0000-0000-0000-000000000001', '2026-11-22', auth.uid()) $$, 'RH marca folga na escala');
select is((select situacao || ' ' || saldo_min || ' ' || falta from public.apuracao_diaria where funcionario_id = 'af300000-0000-0000-0000-000000000001' and data = '2026-11-22'),
  'repouso 0 nao', 'Folga da escala recalcula o dia: repouso, sem falta');
select is((select sum(minutos)::int from public.banco_horas_lancamentos where funcionario_id = 'af300000-0000-0000-0000-000000000001' and data = '2026-11-22'), 0,
  'Débito da falta é estornado no banco de horas');
select throws_ok($$ insert into public.escala_folgas (empresa_id, funcionario_id, data, criado_por)
  values ('af100000-0000-0000-0000-000000000001', 'af300000-0000-0000-0000-000000000001', '2026-11-22', auth.uid()) $$, '23505', null, 'Mesma folga duas vezes é recusada');
select throws_ok($$ insert into public.escala_folgas (empresa_id, funcionario_id, data, criado_por)
  values ('af100000-0000-0000-0000-000000000001', 'af300000-0000-0000-0000-000000000001', '2026-11-16', 'af000000-0000-0000-0000-000000000002') $$, '42501', null, 'Não dá para registrar em nome de outra pessoa');

select set_config('request.jwt.claims', '{"sub":"af000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$ insert into public.escala_folgas (empresa_id, funcionario_id, data, criado_por)
  values ('af100000-0000-0000-0000-000000000001', 'af300000-0000-0000-0000-000000000001', '2026-11-16', auth.uid()) $$, 'Gestor da filial monta a escala');
select lives_ok($$ delete from public.escala_folgas where data = '2026-11-16' $$, 'Gestor desmarca a folga');
select is((select situacao from public.apuracao_diaria where funcionario_id = 'af300000-0000-0000-0000-000000000001' and data = '2026-11-16'), 'falta',
  'Folga desmarcada: o dia volta a ser falta');

select set_config('request.jwt.claims', '{"sub":"af000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.escala_folgas), 1, 'Contador vê a escala');
select throws_ok($$ insert into public.escala_folgas (empresa_id, funcionario_id, data, criado_por)
  values ('af100000-0000-0000-0000-000000000001', 'af300000-0000-0000-0000-000000000001', '2026-11-17', auth.uid()) $$, '42501', null, 'Contador não monta escala');

select set_config('request.jwt.claims', '{"sub":"af000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.escala_folgas), 0, 'Outra empresa não vê a escala');
select throws_ok($$ insert into public.escala_folgas (empresa_id, funcionario_id, data, criado_por)
  values ('af100000-0000-0000-0000-000000000001', 'af300000-0000-0000-0000-000000000001', '2026-11-18', auth.uid()) $$, '42501', null, 'Outra empresa não marca folga');

-- Mês fechado trava a escala
reset role;
insert into public.fechamentos_mensais (empresa_id, competencia, status) values ('af100000-0000-0000-0000-000000000001', '2026-11-01', 'fechado');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"af000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$ insert into public.escala_folgas (empresa_id, funcionario_id, data, criado_por)
  values ('af100000-0000-0000-0000-000000000001', 'af300000-0000-0000-0000-000000000001', '2026-11-20', auth.uid()) $$, 'P0001', null, 'Mês fechado não aceita folga nova');
select throws_ok($$ delete from public.escala_folgas where data = '2026-11-22' $$, 'P0001', null, 'Mês fechado não deixa apagar folga');

select * from finish();
rollback;
