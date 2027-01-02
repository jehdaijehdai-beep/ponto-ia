-- Ponto.IA — Batida com a digital do celular: só o servidor cadastra chave e emite confirmação, desafio de uso único,
-- confirmação de uso único e isolamento entre empresas.
begin;
select plan(30);

insert into auth.users (id, email, aud, role) values
  ('c3400000-0000-0000-0000-000000000001', 'rh@dig.local',       'authenticated', 'authenticated'),
  ('c3400000-0000-0000-0000-000000000002', 'dono@outra.local',   'authenticated', 'authenticated'),
  ('c3400000-0000-0000-0000-000000000003', 'contador@dig.local', 'authenticated', 'authenticated'),
  ('c3400000-0000-0000-0000-000000000010', 'f-c3430000-0000-0000-0000-000000000001@funcionario.ponto-ia.invalid', 'authenticated', 'authenticated'),
  ('c3400000-0000-0000-0000-000000000011', 'f-c3430000-0000-0000-0000-000000000002@funcionario.ponto-ia.invalid', 'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('c3410000-0000-0000-0000-000000000001', 'Digital Ltda', '73419026000142'),
  ('c3410000-0000-0000-0000-000000000002', 'Outra Ltda',   '73419026000223');
insert into public.filiais (id, empresa_id, nome, fuso) values
  ('c3420000-0000-0000-0000-000000000001', 'c3410000-0000-0000-0000-000000000001', 'Matriz', 'America/Sao_Paulo'),
  ('c3420000-0000-0000-0000-000000000002', 'c3410000-0000-0000-0000-000000000002', 'Sede',   'America/Sao_Paulo');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('c3400000-0000-0000-0000-000000000001', 'c3410000-0000-0000-0000-000000000001', 'rh'),
  ('c3400000-0000-0000-0000-000000000002', 'c3410000-0000-0000-0000-000000000002', 'dono'),
  ('c3400000-0000-0000-0000-000000000003', 'c3410000-0000-0000-0000-000000000001', 'contador');
insert into public.funcionarios (id, empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado) values
  ('c3430000-0000-0000-0000-000000000001', 'c3410000-0000-0000-0000-000000000001', 'c3420000-0000-0000-0000-000000000001',
   'Ana Souza', private.cifrar('52998224725'), private.hmac('52998224725'), '***.982.247-**'),
  ('c3430000-0000-0000-0000-000000000002', 'c3410000-0000-0000-0000-000000000002', 'c3420000-0000-0000-0000-000000000002',
   'Bruno Lima', private.cifrar('11144477735'), private.hmac('11144477735'), '***.444.777-**');
insert into public.portal_acessos (funcionario_id, empresa_id, usuario_id, ativo) values
  ('c3430000-0000-0000-0000-000000000001', 'c3410000-0000-0000-0000-000000000001', 'c3400000-0000-0000-0000-000000000010', true),
  ('c3430000-0000-0000-0000-000000000002', 'c3410000-0000-0000-0000-000000000002', 'c3400000-0000-0000-0000-000000000011', true);

create temp table t (chave text primary key, valor text);
grant all on t to authenticated, service_role;

-- Sem liberação do RH não há desafio
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c3400000-0000-0000-0000-000000000010","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.portal_guardar_desafio('cadastro', 'AAAAAAAAAAAAAAAAAAAAAA') $$, 'P0001', null, 'Sem liberação não pede a digital');
reset role;
update public.funcionarios set batida_celular = true;

-- O funcionário não faz o papel do servidor
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c3400000-0000-0000-0000-000000000010","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.salvar_chave_acesso('c3430000-0000-0000-0000-000000000001', 'credencialFalsa0001', 'chavePublicaFalsa001', 0, '{}', 'x') $$,
  '42501', null, 'Funcionário não cadastra chave sem o servidor conferir');
select throws_ok($$ select public.emitir_confirmacao_batida('c3430000-0000-0000-0000-000000000001', 'digital') $$, '42501', null, 'Funcionário não emite confirmação');
select throws_ok($$ select public.usar_chave_acesso('c3430000-0000-0000-0000-000000000001', 'credencialFalsa0001', 1) $$, '42501', null, 'Funcionário não marca uso da digital');
select throws_ok($$ select public.portal_registrar_batida('entrada', gen_random_uuid()) $$, 'P0001', 'A confirmação venceu. Confirme de novo.', 'Sem confirmação não bate');

-- Desafio de uso único
select lives_ok($$ select public.portal_guardar_desafio('batida', 'desafio_um_0123456789') $$, 'Guarda o desafio');
select lives_ok($$ select public.portal_guardar_desafio('batida', 'desafio_dois_0123456789') $$, 'Desafio novo substitui o antigo');
select is(public.portal_consumir_desafio('batida'), 'desafio_dois_0123456789', 'Usa o desafio mais novo');
select is(public.portal_consumir_desafio('batida'), null, 'O mesmo desafio não vale duas vezes');
select throws_ok($$ select public.portal_guardar_desafio('batida', 'curto') $$, 'P0001', null, 'Desafio inválido é recusado');
reset role;
insert into private.desafios_chave values ('c3430000-0000-0000-0000-000000000001', 'c3410000-0000-0000-0000-000000000001', 'cadastro', 'desafio_vencido_0123456', now() - interval '1 second');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c3400000-0000-0000-0000-000000000010","role":"authenticated","aal":"aal1"}', true);
select is(public.portal_consumir_desafio('cadastro'), null, 'Desafio vencido não vale');
reset role;

-- O servidor cadastra as chaves (depois de conferir a assinatura)
set local role service_role;
insert into t values ('chave_ana', public.salvar_chave_acesso('c3430000-0000-0000-0000-000000000001', 'credencialAna000001', 'chavePublicaAna00001', 0, '{internal,hybrid}', 'Android · Chrome')::text);
insert into t values ('chave_bruno', public.salvar_chave_acesso('c3430000-0000-0000-0000-000000000002', 'credencialBruno0001', 'chavePublicaBruno001', 0, '{internal}', 'iPhone · Safari')::text);
select throws_ok($$ select public.salvar_chave_acesso('c3430000-0000-0000-0000-000000000002', 'credencialAna000001', 'chavePublicaAna00001', 0, '{}', 'x') $$,
  'P0001', null, 'A mesma chave não é cadastrada duas vezes');
reset role;
select is((select count(*)::int from public.auditoria where entidade = 'chaves_acesso' and acao = 'insert' and empresa_id in ('c3410000-0000-0000-0000-000000000001', 'c3410000-0000-0000-0000-000000000002')), 2, 'Cadastro da digital vai para a auditoria');

-- O funcionário só vê e usa as próprias chaves
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c3400000-0000-0000-0000-000000000010","role":"authenticated","aal":"aal1"}', true);
select is(jsonb_array_length(public.portal_chaves_acesso()), 1, 'Ana vê o celular dela');
select is((public.portal_batida_contexto() ->> 'tem_digital'), 'true', 'Tela sabe que ela tem digital');
select is((public.portal_chave_para_conferir('credencialAna000001') ->> 'chave_publica'), 'chavePublicaAna00001', 'Servidor lê a chave pública dela');
select is(public.portal_chave_para_conferir('credencialBruno0001'), null, 'Não lê a chave de outra pessoa');
select throws_ok(format($$ select public.portal_desligar_chave(%L) $$, (select valor from t where chave = 'chave_bruno')), 'P0001', null, 'Não desliga o celular de outra pessoa');
select is((select count(*)::int from public.chaves_acesso), 0, 'Funcionário não lê a tabela direto');
reset role;

-- Batida com a digital: confirmação de uso único, sem foto
set local role service_role;
insert into t values ('tok_ana', public.usar_chave_acesso('c3430000-0000-0000-0000-000000000001', 'credencialAna000001', 0)::text);
insert into t values ('tok_bruno', public.usar_chave_acesso('c3430000-0000-0000-0000-000000000002', 'credencialBruno0001', 0)::text);
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c3400000-0000-0000-0000-000000000010","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.portal_registrar_batida('entrada', (select valor::uuid from t where chave = 'tok_bruno')) $$,
  'P0001', 'A confirmação venceu. Confirme de novo.', 'Não usa a confirmação de outra pessoa');
select throws_ok($$ select public.portal_registrar_batida('entrada', (select valor::uuid from t where chave = 'tok_ana'), 'qualquer/foto.jpg') $$,
  'P0001', 'Foto inválida.', 'Com a digital não vai foto');
select is((public.portal_registrar_batida('entrada', (select valor::uuid from t where chave = 'tok_ana'), null, -23.55, -46.63, 10) ->> 'status'), 'ok', 'Bate com a digital');
select throws_ok($$ select public.portal_registrar_batida('saida', (select valor::uuid from t where chave = 'tok_ana'), null, null, null, null, null, null, true) $$,
  'P0001', 'A confirmação venceu. Confirme de novo.', 'A mesma confirmação não vale duas vezes');
reset role;
select is((select confirmacao from public.marcacoes_celular where empresa_id = 'c3410000-0000-0000-0000-000000000001'), 'digital', 'Batida fica marcada como confirmada pela digital');

-- Painel: RH vê e desliga; contador e outra empresa não
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c3400000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.chaves_acesso), 0, 'Contador não vê os celulares');
select set_config('request.jwt.claims', '{"sub":"c3400000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select throws_ok(format($$ select public.desligar_chave_acesso(%L) $$, (select valor from t where chave = 'chave_ana')), '42501', null, 'Outra empresa não desliga');
select set_config('request.jwt.claims', '{"sub":"c3400000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select aparelho from public.chaves_acesso), 'Android · Chrome', 'RH vê o celular do funcionário dele');
select throws_ok($$ select chave_publica from public.chaves_acesso $$, '42501', null, 'RH não lê a chave pública');
select lives_ok(format($$ select public.desligar_chave_acesso(%L) $$, (select valor from t where chave = 'chave_ana')), 'RH desliga o celular');
reset role;
set local role service_role;
select throws_ok($$ select public.usar_chave_acesso('c3430000-0000-0000-0000-000000000001', 'credencialAna000001', 1) $$, 'P0001', null, 'Celular desligado não confirma mais');
reset role;

select * from finish();
rollback;
