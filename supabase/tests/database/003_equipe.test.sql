-- Ponto.IA — Testes das regras de gestão da equipe.
begin;
select plan(17);

insert into auth.users (id, email, aud, role) values
  ('f0000000-0000-0000-0000-000000000001', 'dono@eq.local',   'authenticated', 'authenticated'),
  ('f0000000-0000-0000-0000-000000000002', 'admin@eq.local',  'authenticated', 'authenticated'),
  ('f0000000-0000-0000-0000-000000000003', 'novo@eq.local',   'authenticated', 'authenticated'),
  ('f0000000-0000-0000-0000-000000000004', 'outro@eq.local',  'authenticated', 'authenticated'),
  ('f0000000-0000-0000-0000-000000000005', 'gestor@eq.local', 'authenticated', 'authenticated');

insert into public.empresas (id, razao_social, cnpj) values
  ('f1000000-0000-0000-0000-000000000001', 'Equipe Teste Ltda', '98765432000198'),
  ('f1000000-0000-0000-0000-000000000002', 'Outra Empresa Ltda', '13579246000101');
insert into public.filiais (id, empresa_id, nome) values
  ('f2000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', 'Matriz'),
  ('f2000000-0000-0000-0000-000000000002', 'f1000000-0000-0000-0000-000000000002', 'Filial de outra empresa');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('f0000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', 'dono'),
  ('f0000000-0000-0000-0000-000000000002', 'f1000000-0000-0000-0000-000000000001', 'admin'),
  ('f0000000-0000-0000-0000-000000000005', 'f1000000-0000-0000-0000-000000000001', 'gestor');

set local role authenticated;

-- ---------- Admin (com 2FA) ----------
select set_config('request.jwt.claims',
  '{"sub":"f0000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);

select is((select count(*)::int from public.membros_empresa('f1000000-0000-0000-0000-000000000001')), 3,
  'Admin lista a equipe');
select throws_ok(
  $$ select public.vincular_usuario('f1000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000003', 'dono') $$,
  'P0001', 'Apenas o dono pode adicionar outro dono.', 'Admin não cria dono');
select throws_ok(
  $$ select public.vincular_usuario('f1000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000003', 'gestor',
       array['f2000000-0000-0000-0000-000000000002']::uuid[]) $$,
  'P0001', 'Filial inválida para esta empresa.', 'Não aceita filial de outra empresa');
select lives_ok(
  $$ select public.vincular_usuario('f1000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000003', 'gestor',
       array['f2000000-0000-0000-0000-000000000001']::uuid[]) $$,
  'Admin convida gestor para uma filial');
select throws_ok(
  $$ select public.vincular_usuario('f1000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000003', 'rh') $$,
  'P0001', 'Essa pessoa já faz parte da equipe.', 'Não duplica vínculo');
select throws_ok(
  $$ select public.atualizar_vinculo('f1000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000001', 'admin', null, true) $$,
  'P0001', 'Apenas o dono pode alterar o acesso de um dono.', 'Admin não rebaixa o dono');
select throws_ok(
  $$ select public.atualizar_vinculo('f1000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000002', 'dono', null, true) $$,
  'P0001', null, 'Admin não altera o próprio acesso');
select throws_ok(
  $$ select public.vincular_usuario('f1000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000004', 'gestor') $$,
  '42501', null, 'Admin não convida para outra empresa');
select ok(
  (select count(*) from public.auditoria
    where entidade = 'usuarios_empresas' and acao = 'insert'
      and usuario_id = 'f0000000-0000-0000-0000-000000000002') = 1,
  'Auditoria registra quem fez o convite');

-- ---------- Admin sem 2FA ----------
select set_config('request.jwt.claims',
  '{"sub":"f0000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select * from public.membros_empresa('f1000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'Sem 2FA, admin não vê a equipe');

-- ---------- Gestor ----------
select set_config('request.jwt.claims',
  '{"sub":"f0000000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal2"}', true);
select throws_ok(
  $$ select public.vincular_usuario('f1000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000004', 'gestor') $$,
  '42501', null, 'Gestor não convida ninguém');
select throws_ok($$ select * from public.membros_empresa('f1000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'Gestor não lista a equipe');

-- ---------- Dono ----------
select set_config('request.jwt.claims',
  '{"sub":"f0000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select throws_ok(
  $$ select public.atualizar_vinculo('f1000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000001', 'admin', null, true) $$,
  'P0001', null, 'Dono não altera o próprio acesso');
select lives_ok(
  $$ select public.atualizar_vinculo('f1000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000002', 'dono', null, true) $$,
  'Dono promove admin a dono');
select lives_ok(
  $$ select public.atualizar_vinculo('f1000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000003', 'admin',
       array['f2000000-0000-0000-0000-000000000001']::uuid[], true) $$,
  'Dono muda gestor para admin');
select is(
  (select filiais_permitidas from public.usuarios_empresas
    where usuario_id = 'f0000000-0000-0000-0000-000000000003' and empresa_id = 'f1000000-0000-0000-0000-000000000001'),
  null::uuid[], 'Admin passa a ver todas as filiais');

-- ---------- Dono desativa outro dono ----------
-- (Desativar o último dono é impossível: ninguém altera o próprio acesso e só um dono
--  altera outro dono; a checagem de "pelo menos um dono ativo" fica como segunda barreira.)
select lives_ok(
  $$ select public.atualizar_vinculo('f1000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000002', 'dono', null, false) $$,
  'Dono desativa outro dono quando continua havendo um dono ativo');

select * from finish();
rollback;
