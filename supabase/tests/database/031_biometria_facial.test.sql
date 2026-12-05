-- Ponto.IA — Biometria facial: consentimento, comparação no servidor, vetor nunca exposto e isolamento entre empresas.
begin;
select plan(24);

insert into auth.users (id, email, aud, role) values
  ('a3100000-0000-0000-0000-000000000001', 'rh@bio.local',     'authenticated', 'authenticated'),
  ('a3100000-0000-0000-0000-000000000002', 'gestor@bio.local', 'authenticated', 'authenticated'),
  ('a3100000-0000-0000-0000-000000000003', 'dono.b@bio.local', 'authenticated', 'authenticated'),
  ('a3100000-0000-0000-0000-000000000004', 'dono@bio.local',   'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('a3110000-0000-0000-0000-000000000001', 'Bio Ltda',   '98765432000198'),
  ('a3110000-0000-0000-0000-000000000002', 'Outra Ltda', '13579246000101');
insert into public.filiais (id, empresa_id, nome) values
  ('a3120000-0000-0000-0000-000000000001', 'a3110000-0000-0000-0000-000000000001', 'Matriz'),
  ('a3120000-0000-0000-0000-000000000002', 'a3110000-0000-0000-0000-000000000002', 'Outra');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('a3100000-0000-0000-0000-000000000001', 'a3110000-0000-0000-0000-000000000001', 'rh'),
  ('a3100000-0000-0000-0000-000000000002', 'a3110000-0000-0000-0000-000000000001', 'gestor'),
  ('a3100000-0000-0000-0000-000000000003', 'a3110000-0000-0000-0000-000000000002', 'dono'),
  ('a3100000-0000-0000-0000-000000000004', 'a3110000-0000-0000-0000-000000000001', 'dono');

create temporary table t (chave text primary key, valor text) on commit drop;
grant all on t to authenticated, service_role;
-- Vetores de teste: A (pessoa 1), A2 (pessoa 1 com ruído) e B (outra pessoa)
insert into t values
  ('A',  array(select sin(i)::real from generate_series(1, 1024) i)::text),
  ('A2', array(select (sin(i) + 0.01 * cos(3 * i))::real from generate_series(1, 1024) i)::text),
  ('B',  array(select cos(i)::real from generate_series(1, 1024) i)::text);

-- Comparação
select is(private.similaridade_facial((select valor::real[] from t where chave = 'A'), (select valor::real[] from t where chave = 'A')), 1::numeric, 'Mesmo vetor: semelhança 1');
select ok(private.similaridade_facial((select valor::real[] from t where chave = 'A'), (select valor::real[] from t where chave = 'A2')) >= private.limite_facial(), 'Mesma pessoa com variação: confere');
select ok(private.similaridade_facial((select valor::real[] from t where chave = 'A'), (select valor::real[] from t where chave = 'B')) < private.limite_facial(), 'Pessoas diferentes: não confere');
select ok(not private.vetor_valido(array[1, 2, 3]::real[]), 'Vetor com tamanho errado é recusado');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3100000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
insert into t select 'func', funcionario_id::text from public.criar_funcionario(
  'a3110000-0000-0000-0000-000000000001', 'a3120000-0000-0000-0000-000000000001', 'Ana Lima', '529.982.247-25');
insert into t select 'pin', public.redefinir_pin((select valor::uuid from t where chave = 'func'));
select set_config('request.jwt.claims', '{"sub":"a3100000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}', true);
insert into t select 'codigo', codigo from public.gerar_codigo_pareamento(
  'a3110000-0000-0000-0000-000000000001', 'a3120000-0000-0000-0000-000000000001', 'Tablet 1');
select set_config('request.jwt.claims', '{"sub":"a3100000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);

-- Sem consentimento não cadastra
select throws_ok(format($$ select public.salvar_biometria_facial(%L, %L) $$, (select valor from t where chave = 'func'), (select valor from t where chave = 'A')),
  'P0001', 'Registre o consentimento do funcionário antes de cadastrar a biometria.', 'Sem consentimento não cadastra a biometria');
select public.registrar_consentimento((select valor::uuid from t where chave = 'func'), 'termo_assinado');
select throws_ok(format($$ select public.salvar_biometria_facial(%L, '{1,2,3}') $$, (select valor from t where chave = 'func')),
  'P0001', 'Leitura do rosto inválida. Tente de novo.', 'Vetor inválido é recusado');
select lives_ok(format($$ select public.salvar_biometria_facial(%L, %L) $$, (select valor from t where chave = 'func'), (select valor from t where chave = 'A')),
  'RH cadastra a biometria com consentimento');
select is((select biometria_cadastrada from public.funcionarios where id = (select valor::uuid from t where chave = 'func')), true, 'Funcionário marcado com biometria');
select is((public.testar_biometria_facial((select valor::uuid from t where chave = 'func'), (select valor::real[] from t where chave = 'A2')) ->> 'confere'), 'true', 'Teste no painel: mesma pessoa confere');
select is((public.testar_biometria_facial((select valor::uuid from t where chave = 'func'), (select valor::real[] from t where chave = 'B')) ->> 'confere'), 'false', 'Teste no painel: outra pessoa não confere');
select throws_ok($$ select * from private.biometrias_faciais $$, '42501', null, 'O vetor cadastrado não é legível por usuário nenhum');

-- Gestor não cadastra; outra empresa não enxerga
select set_config('request.jwt.claims', '{"sub":"a3100000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select throws_ok(format($$ select public.salvar_biometria_facial(%L, %L) $$, (select valor from t where chave = 'func'), (select valor from t where chave = 'B')),
  'P0001', 'Funcionário não encontrado.', 'Gestor não cadastra biometria');
select set_config('request.jwt.claims', '{"sub":"a3100000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select throws_ok(format($$ select public.testar_biometria_facial(%L, %L) $$, (select valor from t where chave = 'func'), (select valor from t where chave = 'A')),
  'P0001', 'Funcionário não encontrado.', 'Outra empresa não testa nem descobre a biometria');
select throws_ok(format($$ select public.remover_biometria_facial(%L) $$, (select valor from t where chave = 'func')),
  'P0001', 'Funcionário não encontrado.', 'Outra empresa não remove a biometria');

-- Tablet
reset role;
set local role service_role;
insert into t select 'token', token from public.quiosque_parear((select valor from t where chave = 'codigo'), '1.1.1.1', 'Edge');
select is(public.quiosque_tem_biometria((select valor from t where chave = 'token'), (select valor::uuid from t where chave = 'func')), true, 'Tablet sabe que o funcionário tem biometria');
select is(public.quiosque_verificar_rosto((select valor from t where chave = 'token'), (select valor::uuid from t where chave = 'func'),
  (select valor::real[] from t where chave = 'A2'), true, 0.9, 0.8) ->> 'resultado', 'confere', 'Rosto da pessoa, com prova de vida: confere');
select is(public.quiosque_verificar_rosto((select valor from t where chave = 'token'), (select valor::uuid from t where chave = 'func'),
  (select valor::real[] from t where chave = 'A2'), false) ->> 'resultado', 'sem_vida', 'Sem piscar: sem prova de vida');
insert into t select 'verif', public.quiosque_verificar_rosto((select valor from t where chave = 'token'), (select valor::uuid from t where chave = 'func'),
  (select valor::real[] from t where chave = 'B'), true) ->> 'id';
select is((select resultado from public.verificacoes_faciais where id = (select valor::uuid from t where chave = 'verif')), 'nao_confere', 'Outra pessoa: não confere');
select throws_ok(format($$ select public.quiosque_verificar_rosto('token-falso', %L, null, false) $$, (select valor from t where chave = 'func')),
  '42501', null, 'Tablet sem token não confere rosto');

-- Batida + vínculo
insert into t select 'marc', public.quiosque_registrar((select valor from t where chave = 'token'), (select valor::uuid from t where chave = 'func'), 'entrada', 'pin', null,
  (select valor from t where chave = 'pin'), true) -> 'marcacao' ->> 'id';
select public.quiosque_vincular_rosto((select valor from t where chave = 'token'), (select valor::uuid from t where chave = 'verif'), (select valor::uuid from t where chave = 'marc'));
select is((select resultado from public.marcacoes_facial where marcacao_id = (select valor::uuid from t where chave = 'marc')), 'nao_confere', 'Batida fica marcada como rosto que não confere');
reset role;
select throws_ok(format($$ update public.marcacoes_facial set resultado = 'confere' where marcacao_id = %L $$, (select valor from t where chave = 'marc')),
  '42501', null, 'Resultado do rosto na batida não pode ser alterado');

-- Outra empresa não vê as conferências
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3100000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.verificacoes_faciais), 0, 'Outra empresa não vê as conferências de rosto');

-- Revogar o consentimento apaga o vetor
select set_config('request.jwt.claims', '{"sub":"a3100000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.verificacoes_faciais), 3, 'RH vê as conferências da empresa');
select public.registrar_consentimento((select valor::uuid from t where chave = 'func'), 'revogacao');
reset role;
select is((select count(*)::int from private.biometrias_faciais where funcionario_id = (select valor::uuid from t where chave = 'func')), 0, 'Revogar o consentimento apaga a biometria');

select * from finish();
rollback;
