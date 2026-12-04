-- Ponto.IA — Ajustes da Portaria 671 no tablet: PIN sempre exigido no registro pelo nome; offline atrasado é gravado.
begin;
select plan(7);

insert into auth.users (id, email, aud, role) values
  ('a2600000-0000-0000-0000-000000000001', 'admin@p671.local', 'authenticated', 'authenticated'),
  ('a2600000-0000-0000-0000-000000000002', 'dono@outra671.local', 'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj, config_regras) values
  ('a2610000-0000-0000-0000-000000000001', 'P671 Ltda', '98765432000198', '{"exigir_pin_apos_nome": false}'),
  ('a2610000-0000-0000-0000-000000000002', 'Outra Ltda', '13579246000101', '{}');
insert into public.filiais (id, empresa_id, nome, fuso) values
  ('a2620000-0000-0000-0000-000000000001', 'a2610000-0000-0000-0000-000000000001', 'Matriz', 'America/Sao_Paulo'),
  ('a2620000-0000-0000-0000-000000000002', 'a2610000-0000-0000-0000-000000000002', 'Outra',  'America/Sao_Paulo');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('a2600000-0000-0000-0000-000000000001', 'a2610000-0000-0000-0000-000000000001', 'admin'),
  ('a2600000-0000-0000-0000-000000000002', 'a2610000-0000-0000-0000-000000000002', 'dono');

create temporary table t (chave text primary key, valor text) on commit drop;
grant all on t to authenticated, service_role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2600000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
insert into t select 'func', funcionario_id::text from public.criar_funcionario(
  'a2610000-0000-0000-0000-000000000001', 'a2620000-0000-0000-0000-000000000001', 'Bia Souza', '529.982.247-25');
insert into t select 'pin', public.redefinir_pin((select valor::uuid from t where chave = 'func'));
insert into t select 'codigo', codigo from public.gerar_codigo_pareamento(
  'a2610000-0000-0000-0000-000000000001', 'a2620000-0000-0000-0000-000000000001', 'Tablet');

reset role;
set local role service_role;
insert into t select 'token', token from public.quiosque_parear((select valor from t where chave = 'codigo'), '1.1.1.1', 'Edge');

select is((public.quiosque_contexto((select valor from t where chave = 'token')) -> 'config' ->> 'exigir_pin_apos_nome'), 'true',
  'Tablet sempre pede o PIN depois do nome (mesmo com a empresa configurada para não pedir)');
select throws_ok($$ select public.quiosque_registrar((select valor from t where chave = 'token'), (select valor::uuid from t where chave = 'func'),
  'entrada', 'nome_foto', 'a2610000-0000-0000-0000-000000000001/a2620000-0000-0000-0000-000000000001/2026-12-04/a.jpg') $$,
  'P0001', 'PIN incorreto.', 'Registro pelo nome sem PIN é recusado');
select is(public.quiosque_registrar((select valor from t where chave = 'token'), (select valor::uuid from t where chave = 'func'),
  'entrada', 'nome_foto', 'a2610000-0000-0000-0000-000000000001/a2620000-0000-0000-0000-000000000001/2026-12-04/a.jpg',
  (select valor from t where chave = 'pin')) ->> 'status', 'ok', 'Registro pelo nome com PIN certo é gravado');

-- Offline chegando com 10 dias: gravado, marcado como offline
insert into t values ('id', gen_random_uuid()::text);
select is(public.quiosque_registrar_offline((select valor from t where chave = 'token'), (select valor::uuid from t where chave = 'id'),
  (select valor::uuid from t where chave = 'func'), 'saida', now() - interval '10 days', now(), (select valor from t where chave = 'pin'), null) ->> 'status',
  'ok', 'Batida offline com 10 dias é gravada (não descarta marcação)');
select ok((select offline and criado_em - data_hora > interval '9 days' from public.marcacoes where id_local = (select valor::uuid from t where chave = 'id')),
  'Fica identificada como offline, com a data de chegada bem depois da batida');

-- PIN errado continua recusado e só a própria empresa vê
select public.quiosque_registrar_offline((select valor from t where chave = 'token'), gen_random_uuid(),
  (select valor::uuid from t where chave = 'func'), 'saida', now() - interval '1 hour', now(), '000000', null);
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2600000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.quiosque_offline_recusas), 1, 'PIN errado continua recusado e a empresa vê');
select set_config('request.jwt.claims', '{"sub":"a2600000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.quiosque_offline_recusas), 0, 'Outra empresa não vê');

select * from finish();
rollback;
