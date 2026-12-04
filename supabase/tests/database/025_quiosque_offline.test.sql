-- Ponto.IA — Modo offline do tablet: batida guardada sem internet e enviada depois.
begin;
select plan(21);

insert into auth.users (id, email, aud, role) values
  ('a2500000-0000-0000-0000-000000000001', 'admin@off.local',  'authenticated', 'authenticated'),
  ('a2500000-0000-0000-0000-000000000002', 'dono.b@off.local', 'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('a2510000-0000-0000-0000-000000000001', 'Offline Ltda', '98765432000198'),
  ('a2510000-0000-0000-0000-000000000002', 'Outra Ltda',   '13579246000101');
insert into public.filiais (id, empresa_id, nome, fuso) values
  ('a2520000-0000-0000-0000-000000000001', 'a2510000-0000-0000-0000-000000000001', 'Matriz', 'America/Sao_Paulo'),
  ('a2520000-0000-0000-0000-000000000002', 'a2510000-0000-0000-0000-000000000002', 'Outra',  'America/Sao_Paulo');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('a2500000-0000-0000-0000-000000000001', 'a2510000-0000-0000-0000-000000000001', 'admin'),
  ('a2500000-0000-0000-0000-000000000002', 'a2510000-0000-0000-0000-000000000002', 'dono');

create temporary table t (chave text primary key, valor text) on commit drop;
grant all on t to authenticated, service_role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2500000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
insert into t select 'func', funcionario_id::text from public.criar_funcionario(
  'a2510000-0000-0000-0000-000000000001', 'a2520000-0000-0000-0000-000000000001', 'Ana Lima', '529.982.247-25');
insert into t select 'pin', public.redefinir_pin((select valor::uuid from t where chave = 'func'));
insert into t select 'codigo', codigo from public.gerar_codigo_pareamento(
  'a2510000-0000-0000-0000-000000000001', 'a2520000-0000-0000-0000-000000000001', 'Tablet 1');
select throws_ok($$ select public.quiosque_registrar_offline('x', gen_random_uuid(), gen_random_uuid(), 'entrada', now(), now(), '1', null) $$,
  '42501', null, 'Usuário do painel não chama a batida offline');
select throws_ok($$ select public.quiosque_chave_offline() $$, '42501', null, 'Usuário do painel não lê a chave do PIN offline');

reset role;
set local role service_role;
insert into t select 'token', token from public.quiosque_parear((select valor from t where chave = 'codigo'), '1.1.1.1', 'Edge');

-- Batida de 2 horas atrás, PIN certo
insert into t values ('id1', gen_random_uuid()::text);
insert into t select 'r1', public.quiosque_registrar_offline((select valor from t where chave = 'token'), (select valor::uuid from t where chave = 'id1'),
  (select valor::uuid from t where chave = 'func'), 'entrada', date_trunc('second', now()) - interval '2 hours', now() - interval '2 hours 3 minutes',
  (select valor from t where chave = 'pin'), 'a2510000-0000-0000-0000-000000000001/a2520000-0000-0000-0000-000000000001/2026-12-04/x.jpg')::text;
select is((select valor::jsonb ->> 'status' from t where chave = 'r1'), 'ok', 'Batida offline com PIN certo é gravada');
select is((select data_hora from public.marcacoes where id_local = (select valor::uuid from t where chave = 'id1')),
  date_trunc('second', now()) - interval '2 hours', 'Fica com a hora em que foi feita (não a hora do envio)');
select ok((select offline and data_hora_dispositivo is not null from public.marcacoes where id_local = (select valor::uuid from t where chave = 'id1')),
  'Marcada como offline, com a hora do aparelho guardada à parte');
select is((select metodo_identificacao::text from public.marcacoes where id_local = (select valor::uuid from t where chave = 'id1')), 'nome_foto',
  'Método: nome + foto (com PIN)');

-- Reenvio do mesmo item: não duplica
select is(public.quiosque_registrar_offline((select valor from t where chave = 'token'), (select valor::uuid from t where chave = 'id1'),
  (select valor::uuid from t where chave = 'func'), 'entrada', now() - interval '2 hours', now(), (select valor from t where chave = 'pin'), null) ->> 'repetida',
  'true', 'Reenvio do mesmo item responde "já recebida"');
select is((select count(*)::int from public.marcacoes where empresa_id = 'a2510000-0000-0000-0000-000000000001'), 1, 'Reenvio não cria batida duplicada');

-- Batida online depois, e a offline chegando mais tarde: NSR segue a ordem de chegada; cadeia íntegra
select public.quiosque_registrar((select valor from t where chave = 'token'), (select valor::uuid from t where chave = 'func'), 'saida_almoco', 'pin', null, null, true);
select is(public.quiosque_registrar_offline((select valor from t where chave = 'token'), gen_random_uuid(),
  (select valor::uuid from t where chave = 'func'), 'saida', now() - interval '1 hour', now(), (select valor from t where chave = 'pin'), null) ->> 'status',
  'ok', 'Outra batida offline aceita');
select is((select max(nsr)::int from public.marcacoes where empresa_id = 'a2510000-0000-0000-0000-000000000001'), 3, 'NSR sequencial na ordem de chegada');
select ok((select integra from public.verificar_cadeia_marcacoes('a2510000-0000-0000-0000-000000000001')), 'Cadeia de hashes continua íntegra');

-- Mesma batida que já tinha chegado com internet (resposta perdida): não duplica
select is(public.quiosque_registrar_offline((select valor from t where chave = 'token'), gen_random_uuid(),
  (select valor::uuid from t where chave = 'func'), 'saida_almoco', now() - interval '30 seconds', now(), (select valor from t where chave = 'pin'), null) ->> 'repetida',
  'true', 'Batida igual (mesmo tipo, até 2 min) que já chegou com internet não é duplicada');

-- Recusas
insert into t values ('id2', gen_random_uuid()::text);
select is(public.quiosque_registrar_offline((select valor from t where chave = 'token'), (select valor::uuid from t where chave = 'id2'),
  (select valor::uuid from t where chave = 'func'), 'entrada', now() - interval '30 minutes', now(), '000000', null) ->> 'motivo',
  'pin_incorreto', 'PIN errado: batida recusada');
select is((select count(*)::int from public.marcacoes where id_local = (select valor::uuid from t where chave = 'id2')), 0, 'PIN errado não grava batida');
select is(public.quiosque_registrar_offline((select valor from t where chave = 'token'), (select valor::uuid from t where chave = 'id2'),
  (select valor::uuid from t where chave = 'func'), 'entrada', now() - interval '30 minutes', now(), (select valor from t where chave = 'pin'), null) ->> 'status',
  'recusada', 'Item já recusado continua recusado (o reenvio não troca o PIN)');
select is(public.quiosque_registrar_offline((select valor from t where chave = 'token'), gen_random_uuid(),
  (select valor::uuid from t where chave = 'func'), 'entrada', now() - interval '8 days', now(), (select valor from t where chave = 'pin'), null) ->> 'status',
  'ok', 'Mais de 7 dias: gravada mesmo assim (Portaria 671: não descartar marcação)');
select is(public.quiosque_registrar_offline((select valor from t where chave = 'token'), gen_random_uuid(),
  (select valor::uuid from t where chave = 'func'), 'entrada', now() + interval '1 hour', now(), (select valor from t where chave = 'pin'), null) ->> 'motivo',
  'hora_invalida', 'Hora no futuro: recusada');

-- Chave do PIN: guardada uma vez só
select is(public.quiosque_chave_offline('-----BEGIN PRIVATE KEY-----A'), '-----BEGIN PRIVATE KEY-----A', 'Primeira chave é guardada no Vault');
select is(public.quiosque_chave_offline('-----BEGIN PRIVATE KEY-----B'), '-----BEGIN PRIVATE KEY-----A', 'Segunda tentativa recebe a chave que já existe');

-- Isolamento das recusas
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2500000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.quiosque_offline_recusas), 2, 'Admin da empresa vê as batidas offline recusadas');
select set_config('request.jwt.claims', '{"sub":"a2500000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.quiosque_offline_recusas), 0, 'Outra empresa não vê as recusas');

select * from finish();
rollback;
