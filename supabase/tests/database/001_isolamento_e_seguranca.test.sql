-- Ponto.IA — Testes de isolamento entre empresas, 2FA obrigatório e imutabilidade.
-- Executar: pnpm db:test   (o build/CI falha se qualquer teste falhar)
begin;
select plan(30);

-- -----------------------------------------------------------------------------
-- Massa de teste (como postgres)
-- -----------------------------------------------------------------------------
insert into auth.users (id, email, aud, role) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'dono.a@teste.local', 'authenticated', 'authenticated'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'dono.b@teste.local', 'authenticated', 'authenticated'),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'gestor.a@teste.local', 'authenticated', 'authenticated');

insert into public.empresas (id, razao_social, cnpj, status) values
  ('aaaaaaaa-1111-0000-0000-000000000000', 'Empresa A Ltda', '98765432000198', 'ativa'),
  ('bbbbbbbb-1111-0000-0000-000000000000', 'Empresa B Ltda', '13579246000101', 'ativa'),
  ('cccccccc-1111-0000-0000-000000000000', 'Empresa C Suspensa', '12ABC34501DE35', 'suspensa');

insert into public.empresa_branding (empresa_id, slug, cor_primaria) values
  ('aaaaaaaa-1111-0000-0000-000000000000', 'empresa-a', '#1E3A8A'),
  ('bbbbbbbb-1111-0000-0000-000000000000', 'empresa-b', '#2563EB'),
  ('cccccccc-1111-0000-0000-000000000000', 'empresa-c', '#2563EB');

insert into public.filiais (id, empresa_id, nome) values
  ('aaaaaaaa-2222-0000-0000-000000000001', 'aaaaaaaa-1111-0000-0000-000000000000', 'A - Matriz'),
  ('aaaaaaaa-2222-0000-0000-000000000002', 'aaaaaaaa-1111-0000-0000-000000000000', 'A - Filial 2'),
  ('bbbbbbbb-2222-0000-0000-000000000001', 'bbbbbbbb-1111-0000-0000-000000000000', 'B - Matriz');

insert into public.usuarios_empresas (usuario_id, empresa_id, perfil, filiais_permitidas) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-1111-0000-0000-000000000000', 'dono', null),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-1111-0000-0000-000000000000', 'dono', null),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'aaaaaaaa-1111-0000-0000-000000000000', 'gestor',
     array['aaaaaaaa-2222-0000-0000-000000000001']::uuid[]);

-- -----------------------------------------------------------------------------
-- Funções utilitárias
-- -----------------------------------------------------------------------------
select ok(private.cnpj_valido('11222333000181'), 'CNPJ numérico válido');
select ok(not private.cnpj_valido('11222333000182'), 'CNPJ com DV errado é rejeitado');
select ok(private.cnpj_valido('12ABC34501DE35'), 'CNPJ alfanumérico (2026) válido');
select ok(not private.cnpj_valido('00000000000000'), 'CNPJ repetido é rejeitado');
select is(private.cor_texto_contraste('#FFFF00'), '#0F172A', 'Texto escuro sobre amarelo');
select is(private.cor_texto_contraste('#1E3A8A'), '#FFFFFF', 'Texto branco sobre azul escuro');
select ok(
  (select count(*) from public.usuarios where id = 'aaaaaaaa-0000-0000-0000-000000000001') = 1,
  'Perfil público criado automaticamente ao criar conta'
);

-- -----------------------------------------------------------------------------
-- Dono da empresa A, COM 2FA (aal2)
-- -----------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);

select is((select count(*)::int from public.empresas), 1, 'Dono A vê apenas a própria empresa');
-- Funções de permissão nunca podem devolver NULL (em PL/pgSQL "if not NULL" deixaria passar).
select is(private.tem_perfil('bbbbbbbb-1111-0000-0000-000000000000', array['dono','admin']::public.perfil_usuario[]), false,
  'tem_perfil devolve FALSE (não NULL) para empresa sem vínculo');
select is(private.pode_acessar_empresa('bbbbbbbb-1111-0000-0000-000000000000'), false,
  'pode_acessar_empresa devolve FALSE (não NULL) para empresa sem vínculo');
select is((select count(*)::int from public.filiais where empresa_id = 'bbbbbbbb-1111-0000-0000-000000000000'), 0,
  'Dono A não vê filiais da empresa B');
select is_empty(
  $$ update public.empresas set nome_fantasia = 'invadido' where id = 'bbbbbbbb-1111-0000-0000-000000000000' returning id $$,
  'Dono A não altera a empresa B');
select throws_ok(
  $$ insert into public.filiais (empresa_id, nome) values ('bbbbbbbb-1111-0000-0000-000000000000', 'Filial pirata') $$,
  '42501', null, 'Dono A não cria filial na empresa B');
select lives_ok(
  $$ insert into public.filiais (empresa_id, nome) values ('aaaaaaaa-1111-0000-0000-000000000000', 'A - Nova') $$,
  'Dono A cria filial na própria empresa');
select is((select count(*)::int from public.auditoria where empresa_id = 'bbbbbbbb-1111-0000-0000-000000000000'), 0,
  'Dono A não vê auditoria da empresa B');
select ok((select count(*) from public.auditoria where entidade = 'filiais' and acao = 'insert') >= 1,
  'Criação de filial gerou registro de auditoria');
select is((select count(*)::int from public.usuarios where id = 'bbbbbbbb-0000-0000-0000-000000000001'), 0,
  'Dono A não vê usuários da empresa B');
select throws_ok(
  $$ update public.usuarios set super_admin = true where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  '42501', null, 'Usuário não consegue se promover a super admin');
select throws_ok(
  $$ update public.empresa_branding set slug = 'empresa-b2' where empresa_id = 'aaaaaaaa-1111-0000-0000-000000000000' $$,
  '42501', null, 'Slug do login não pode ser trocado pelo painel');
update public.empresa_branding set cor_primaria = '#ffff00' where empresa_id = 'aaaaaaaa-1111-0000-0000-000000000000';
select is((select cor_texto_primaria from public.empresa_branding where empresa_id = 'aaaaaaaa-1111-0000-0000-000000000000'),
  '#0F172A', 'Cor do texto do botão é recalculada para manter contraste');

-- -----------------------------------------------------------------------------
-- Dono da empresa A, SEM 2FA (aal1)
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.empresas), 0, 'Sem 2FA, o dono não vê dados da empresa');
select is((select count(*)::int from public.minhas_empresas() where exige_2fa), 1,
  'Sem 2FA, o dono ainda vê que precisa concluir o 2FA');

-- -----------------------------------------------------------------------------
-- Gestor da empresa A (restrito à Matriz), aal1
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.empresas), 1, 'Gestor vê a própria empresa');
select is((select count(*)::int from public.filiais), 1, 'Gestor vê só a filial permitida');
select throws_ok(
  $$ insert into public.filiais (empresa_id, nome) values ('aaaaaaaa-1111-0000-0000-000000000000', 'Filial do gestor') $$,
  '42501', null, 'Gestor não cria filiais');

-- -----------------------------------------------------------------------------
-- Visitante anônimo (tela de login)
-- -----------------------------------------------------------------------------
reset role;
set local role anon;
select throws_ok($$ select * from public.empresas $$, '42501', null, 'Anônimo não lê a tabela de empresas');
select is((select count(*)::int from public.branding_publico('empresa-a')), 1, 'Login white-label encontra a empresa A');
select is((select count(*)::int from public.branding_publico('nao-existe')), 0, 'Slug inexistente não retorna nada');
select is((select count(*)::int from public.branding_publico('empresa-c')), 0, 'Empresa suspensa não exibe login personalizado');

-- -----------------------------------------------------------------------------
-- Imutabilidade da auditoria (nem o dono do banco altera)
-- -----------------------------------------------------------------------------
reset role;
select throws_ok($$ delete from public.auditoria $$, '42501', null, 'Auditoria não pode ser apagada');

select * from finish();
rollback;
