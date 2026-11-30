-- Ponto.IA — Testes de funcionários, pareamento de tablet e marcações (REP-P).
begin;
select plan(35);

-- Massa
insert into auth.users (id, email, aud, role) values
  ('a4000000-0000-0000-0000-000000000001', 'rh@p.local',     'authenticated', 'authenticated'),
  ('a4000000-0000-0000-0000-000000000002', 'gestor@p.local', 'authenticated', 'authenticated'),
  ('a4000000-0000-0000-0000-000000000003', 'admin@p.local',  'authenticated', 'authenticated'),
  ('a4000000-0000-0000-0000-000000000004', 'dono.b@p.local', 'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('a4100000-0000-0000-0000-000000000001', 'Ponto Teste Ltda', '98765432000198'),
  ('a4100000-0000-0000-0000-000000000002', 'Outra Ltda',       '13579246000101');
insert into public.filiais (id, empresa_id, nome, fuso) values
  ('a4200000-0000-0000-0000-000000000001', 'a4100000-0000-0000-0000-000000000001', 'Matriz', 'America/Fortaleza'),
  ('a4200000-0000-0000-0000-000000000002', 'a4100000-0000-0000-0000-000000000002', 'Outra',  'America/Sao_Paulo');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('a4000000-0000-0000-0000-000000000001', 'a4100000-0000-0000-0000-000000000001', 'rh'),
  ('a4000000-0000-0000-0000-000000000002', 'a4100000-0000-0000-0000-000000000001', 'gestor'),
  ('a4000000-0000-0000-0000-000000000003', 'a4100000-0000-0000-0000-000000000001', 'admin'),
  ('a4000000-0000-0000-0000-000000000004', 'a4100000-0000-0000-0000-000000000002', 'dono');

select ok(private.cpf_valido('529.982.247-25'), 'CPF válido aceito');
select ok(not private.cpf_valido('529.982.247-24'), 'CPF com dígito errado recusado');
select ok(not private.cpf_valido('111.111.111-11'), 'CPF repetido recusado');
select is(private.nome_curto('Maria Aparecida Souza'), 'Maria S.', 'Nome curto para a lista do tablet');

create temporary table t (chave text primary key, valor text) on commit drop;
grant all on t to authenticated, service_role;

-- ---------- RH cadastra funcionário ----------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a4000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);

insert into t select 'func', funcionario_id::text from public.criar_funcionario(
  'a4100000-0000-0000-0000-000000000001', 'a4200000-0000-0000-0000-000000000001',
  'João Pereira da Silva', '529.982.247-25', null, 'Padeiro', 'Produção', '2026-01-10');
select ok(exists (select 1 from t where chave = 'func'), 'RH cadastra funcionário');
select throws_ok($$ select * from public.criar_funcionario('a4100000-0000-0000-0000-000000000001',
  'a4200000-0000-0000-0000-000000000001', 'Outro', '529.982.247-25') $$,
  'P0001', 'Já existe funcionário com este CPF.', 'CPF duplicado recusado');
select throws_ok($$ select * from public.criar_funcionario('a4100000-0000-0000-0000-000000000001',
  'a4200000-0000-0000-0000-000000000001', 'Outro', '123.456.789-00') $$,
  'P0001', 'CPF inválido.', 'CPF inválido recusado');
select is((select cpf_mascarado from public.funcionarios), '***.982.247-**', 'Painel vê só o CPF mascarado');
select throws_ok($$ select cpf_cifrado from public.funcionarios $$, '42501', null, 'Painel não lê o CPF cifrado');
select throws_ok($$ select pin_hmac from public.funcionarios $$, '42501', null, 'Painel não lê o PIN');
select throws_ok($$ update public.funcionarios set nome = 'x' $$, '42501', null, 'Funcionário só é alterado pela função própria');

-- ---------- Gestor e outra empresa ----------
select set_config('request.jwt.claims', '{"sub":"a4000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.funcionarios), 1, 'Gestor vê os funcionários da filial');
select throws_ok($$ select * from public.criar_funcionario('a4100000-0000-0000-0000-000000000001',
  'a4200000-0000-0000-0000-000000000001', 'Maria', '111.444.777-35') $$, '42501', null, 'Gestor não cadastra funcionários');
select set_config('request.jwt.claims', '{"sub":"a4000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.funcionarios), 0, 'Outra empresa não vê os funcionários');
select throws_ok($$ select * from public.gerar_codigo_pareamento('a4100000-0000-0000-0000-000000000001',
  'a4200000-0000-0000-0000-000000000001', 'Tablet pirata') $$, '42501', null, 'Outra empresa não gera código de tablet');

-- ---------- Admin gera código de pareamento ----------
select set_config('request.jwt.claims', '{"sub":"a4000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
insert into t select 'codigo', codigo from public.gerar_codigo_pareamento(
  'a4100000-0000-0000-0000-000000000001', 'a4200000-0000-0000-0000-000000000001', 'Entrada principal');
select ok((select valor ~ '^[A-HJKMNP-Z2-9]{8}$' from t where chave = 'codigo'), 'Código de 8 caracteres sem letras ambíguas');
insert into t select 'pin', public.redefinir_pin((select valor::uuid from t where chave = 'func'));
select ok((select valor ~ '^\d{6}$' from t where chave = 'pin'), 'PIN de 6 dígitos gerado pelo sistema');
select throws_ok($$ select * from public.quiosque_contexto('x') $$, '42501', null, 'Usuário do painel não chama a API do quiosque');
select throws_ok($$ insert into public.marcacoes (empresa_id) values ('a4100000-0000-0000-0000-000000000001') $$,
  '42501', null, 'Ninguém insere marcação direto na tabela');

-- ---------- Tablet (servidor, service_role) ----------
reset role;
set local role service_role;
select is((select count(*)::int from public.quiosque_parear('ERRADO99', '9.9.9.9', 'teste')), 0, 'Código errado não conecta');
insert into t select 'token', token from public.quiosque_parear((select valor from t where chave = 'codigo'), '1.1.1.1', 'Edge');
select ok(exists (select 1 from t where chave = 'token'), 'Código certo conecta o tablet');
select is((select count(*)::int from public.quiosque_parear((select valor from t where chave = 'codigo'), '1.1.1.1', 'Edge')), 0,
  'Código não pode ser reutilizado');
select is((public.quiosque_contexto((select valor from t where chave = 'token')) -> 'filial' ->> 'nome'), 'Matriz', 'Tablet conhece sua filial');
select is((select count(*)::int from public.quiosque_funcionarios((select valor from t where chave = 'token'))), 1, 'Tablet lista funcionários da filial');
select is((select nome from public.quiosque_identificar_pin((select valor from t where chave = 'token'), (select valor from t where chave = 'pin'))),
  'João S.', 'PIN identifica o funcionário');
select is((select count(*)::int from public.quiosque_identificar_pin((select valor from t where chave = 'token'), '000001')), 0, 'PIN errado não identifica');

-- Duas batidas: NSR 1 e 2, encadeadas
insert into t select 'm1', public.quiosque_registrar((select valor from t where chave = 'token'),
  (select valor::uuid from t where chave = 'func'), 'entrada', 'pin',
  'a4100000-0000-0000-0000-000000000001/a4200000-0000-0000-0000-000000000001/2026-11-30/a.jpg')::text;
select is((select (valor::jsonb -> 'marcacao' ->> 'nsr')::int from t where chave = 'm1'), 1, 'Primeira batida recebe NSR 1');
select is(public.quiosque_registrar((select valor from t where chave = 'token'),
  (select valor::uuid from t where chave = 'func'), 'saida_almoco', 'pin', null) ->> 'status',
  'recente', 'Batida repetida em menos de 1 min pede confirmação (não descarta)');
insert into t select 'm2', public.quiosque_registrar((select valor from t where chave = 'token'),
  (select valor::uuid from t where chave = 'func'), 'saida_almoco', 'pin', null, null, true)::text;
select is((select (valor::jsonb -> 'marcacao' ->> 'nsr')::int from t where chave = 'm2'), 2, 'Com confirmação, registra NSR 2');
select is((select hash_anterior from public.marcacoes where nsr = 2 and empresa_id = 'a4100000-0000-0000-0000-000000000001'),
  (select hash from public.marcacoes where nsr = 1 and empresa_id = 'a4100000-0000-0000-0000-000000000001'),
  'Hash da batida 2 inclui o hash da batida 1 (cadeia)');
select ok((select integra from public.verificar_cadeia_marcacoes('a4100000-0000-0000-0000-000000000001')), 'Cadeia de hashes íntegra');
select is((select count(*)::int from public.comprovante_por_hash((select valor::jsonb -> 'marcacao' ->> 'hash' from t where chave = 'm1'))), 1,
  'Comprovante encontrado pelo hash');

-- ---------- Imutabilidade (nem o dono do banco altera) ----------
reset role;
select throws_ok($$ update public.marcacoes set tipo = 'saida' $$, '42501', null, 'Marcação não pode ser alterada');
select throws_ok($$ delete from public.marcacoes $$, '42501', null, 'Marcação não pode ser apagada');

-- Adulteração forçada (desligando a proteção) é detectada pela cadeia de hashes
alter table public.marcacoes disable trigger marcacoes_imutavel;
update public.marcacoes set data_hora = data_hora - interval '1 hour' where nsr = 1 and empresa_id = 'a4100000-0000-0000-0000-000000000001';
alter table public.marcacoes enable trigger marcacoes_imutavel;
select is((select primeiro_nsr_com_problema from public.verificar_cadeia_marcacoes('a4100000-0000-0000-0000-000000000001')), 1::bigint,
  'Horário adulterado é detectado pela verificação da cadeia');

select * from finish();
rollback;
