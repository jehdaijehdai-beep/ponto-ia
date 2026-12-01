-- Ponto.IA — Testes de consentimento, foto de cadastro e conferência de batidas.
begin;
select plan(18);

insert into auth.users (id, email, aud, role) values
  ('a5000000-0000-0000-0000-000000000001', 'rh@f.local',     'authenticated', 'authenticated'),
  ('a5000000-0000-0000-0000-000000000002', 'gestor@f.local', 'authenticated', 'authenticated'),
  ('a5000000-0000-0000-0000-000000000003', 'outro@f.local',  'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('a5100000-0000-0000-0000-000000000001', 'Foto Ltda', '98765432000198'),
  ('a5100000-0000-0000-0000-000000000002', 'Outra Ltda', '13579246000101');
insert into public.filiais (id, empresa_id, nome) values
  ('a5200000-0000-0000-0000-000000000001', 'a5100000-0000-0000-0000-000000000001', 'Matriz'),
  ('a5200000-0000-0000-0000-000000000002', 'a5100000-0000-0000-0000-000000000001', 'Filial 2');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil, filiais_permitidas) values
  ('a5000000-0000-0000-0000-000000000001', 'a5100000-0000-0000-0000-000000000001', 'rh', null),
  ('a5000000-0000-0000-0000-000000000002', 'a5100000-0000-0000-0000-000000000001', 'gestor', array['a5200000-0000-0000-0000-000000000002']::uuid[]),
  ('a5000000-0000-0000-0000-000000000003', 'a5100000-0000-0000-0000-000000000002', 'dono', null);
insert into public.funcionarios (id, empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado) values
  ('a5300000-0000-0000-0000-000000000001', 'a5100000-0000-0000-0000-000000000001', 'a5200000-0000-0000-0000-000000000001',
   'Paula Matriz', private.cifrar('52998224725'), private.hmac('52998224725'), '***.982.247-**');
-- uma batida na Matriz para testar a conferência
select private.registrar_marcacao('a5100000-0000-0000-0000-000000000001', 'a5200000-0000-0000-0000-000000000001',
  'a5300000-0000-0000-0000-000000000001', null, 'entrada', 'pin', null, 'America/Sao_Paulo');

set local role authenticated;

-- ---------- RH ----------
select set_config('request.jwt.claims', '{"sub":"a5000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$ select public.definir_foto_cadastro('a5300000-0000-0000-0000-000000000001',
  'a5100000-0000-0000-0000-000000000001/a5300000-0000-0000-0000-000000000001/x.jpg') $$,
  'P0001', 'Registre o consentimento do funcionário antes de cadastrar a foto.', 'Sem consentimento, não cadastra foto');
select lives_ok($$ select public.registrar_consentimento('a5300000-0000-0000-0000-000000000001', 'termo_assinado') $$, 'RH registra termo assinado');
select isnt((select consentimento_imagem_em from public.funcionarios), null, 'Funcionário fica com consentimento ativo');
select lives_ok($$ select public.definir_foto_cadastro('a5300000-0000-0000-0000-000000000001',
  'a5100000-0000-0000-0000-000000000001/a5300000-0000-0000-0000-000000000001/x.jpg') $$, 'Com consentimento, cadastra a foto');
select throws_ok($$ select public.definir_foto_cadastro('a5300000-0000-0000-0000-000000000001',
  'a5100000-0000-0000-0000-000000000002/qualquer/x.jpg') $$, 'P0001', 'Caminho de foto inválido.', 'Foto de outra pasta é recusada');
select is(public.registrar_consentimento('a5300000-0000-0000-0000-000000000001', 'revogacao'),
  'a5100000-0000-0000-0000-000000000001/a5300000-0000-0000-0000-000000000001/x.jpg', 'Revogação devolve a foto antiga para apagar');
select is((select foto_cadastro_path from public.funcionarios), null, 'Revogar o consentimento remove a foto de cadastro');
select is((select count(*)::int from public.consentimentos), 2, 'Histórico guarda aceite e revogação');
select throws_ok($$ update public.consentimentos set aceito = true $$, '42501', null, 'Histórico de consentimento não pode ser alterado');
select throws_ok($$ select public.registrar_consentimento('a5300000-0000-0000-0000-000000000001', 'qualquer') $$, 'P0001', 'Opção inválida.', 'Forma inválida recusada');
select lives_ok($$ select public.conferir_batida((select id from public.marcacoes limit 1), 'suspeita', 'Rosto diferente') $$, 'RH marca batida como suspeita');
select lives_ok($$ select public.conferir_batida((select id from public.marcacoes limit 1), 'conferida') $$, 'RH muda para conferida');
select is((select status::text from public.conferencias_foto), 'conferida', 'Conferência atualizada (uma por batida)');
select throws_ok($$ update public.conferencias_foto set status = 'suspeita' $$, '42501', null, 'Conferência só muda pela função própria');

-- ---------- Gestor de outra filial ----------
select set_config('request.jwt.claims', '{"sub":"a5000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.registrar_consentimento('a5300000-0000-0000-0000-000000000001', 'termo_assinado') $$, '42501', null,
  'Gestor não registra consentimento');
select throws_ok($$ select public.conferir_batida((select id from public.marcacoes where empresa_id = 'a5100000-0000-0000-0000-000000000001' limit 1), 'conferida') $$,
  '42501', null, 'Gestor não confere batida de filial que não acompanha');

-- ---------- Outra empresa ----------
select set_config('request.jwt.claims', '{"sub":"a5000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.consentimentos), 0, 'Outra empresa não vê consentimentos');
select is((select count(*)::int from public.conferencias_foto), 0, 'Outra empresa não vê conferências');

select * from finish();
rollback;
