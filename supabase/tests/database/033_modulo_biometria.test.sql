-- Ponto.IA — Biometria facial como módulo: só a Evolution liga/desliga; desligado, painel e tablet não usam.
begin;
select plan(13);

insert into auth.users (id, email, aud, role) values
  ('a3300000-0000-0000-0000-000000000001', 'equipe@mbio.local', 'authenticated', 'authenticated'),
  ('a3300000-0000-0000-0000-000000000002', 'dono@mbio.local',   'authenticated', 'authenticated');
update public.usuarios set super_admin = true where id = 'a3300000-0000-0000-0000-000000000001';

create temporary table t (chave text primary key, valor text) on commit drop;
grant all on t to authenticated, service_role;
insert into t values ('A', array(select sin(i)::real from generate_series(1, 1024) i)::text);

-- Evolution cria o cliente (plano de fábrica: com biometria)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3300000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
insert into t select 'emp', public.evolution_criar_cliente('Bio Plano Ltda', 'Bio Plano', '27.182.818/0001-29', 'bio-plano', 0, 'essencial')::text;
select public.evolution_vincular_dono((select valor::uuid from t where chave = 'emp'), 'a3300000-0000-0000-0000-000000000002');
select is(public.evolution_cliente((select valor::uuid from t where chave = 'emp')) -> 'recursos' ->> 'biometria', 'true', 'Planos que já existem vêm com biometria');

-- Dono cadastra funcionário, tablet e biometria
select set_config('request.jwt.claims', '{"sub":"a3300000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
insert into t select 'filial', id::text from public.filiais where empresa_id = (select valor::uuid from t where chave = 'emp');
insert into t select 'func', funcionario_id::text from public.criar_funcionario((select valor::uuid from t where chave = 'emp'), (select valor::uuid from t where chave = 'filial'), 'Ana Bio', '529.982.247-25');
select public.registrar_consentimento((select valor::uuid from t where chave = 'func'), 'termo_assinado');
select lives_ok(format($$ select public.salvar_biometria_facial(%L, %L) $$, (select valor from t where chave = 'func'), (select valor from t where chave = 'A')), 'Com o módulo: cadastra a biometria');
select is(public.meu_plano((select valor::uuid from t where chave = 'emp')) ->> 'biometria', 'true', 'Dono vê a biometria no plano');
select throws_ok(format($$ select public.evolution_definir_plano(%L, 'essencial', null, null, null, null, null, 'tentativa', false) $$, (select valor from t where chave = 'emp')),
  '42501', null, 'Dono do cliente não mexe no módulo');
insert into t select 'codigo', codigo from public.gerar_codigo_pareamento((select valor::uuid from t where chave = 'emp'), (select valor::uuid from t where chave = 'filial'), 'Tablet');
reset role;
set local role service_role;
insert into t select 'token', token from public.quiosque_parear((select valor from t where chave = 'codigo'), '10.0.0.1', 'teste');
select is(public.quiosque_tem_biometria((select valor from t where chave = 'token'), (select valor::uuid from t where chave = 'func')), true, 'Tablet confere o rosto');
reset role;

-- Evolution desliga só para este cliente
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3300000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select lives_ok(format($$ select public.evolution_definir_plano(%L, 'essencial', null, null, null, null, null, 'Cliente não contratou biometria', false) $$, (select valor from t where chave = 'emp')),
  'Evolution desliga a biometria do cliente');
select is(public.evolution_cliente((select valor::uuid from t where chave = 'emp')) -> 'recursos' -> 'ajustes' ->> 'biometria', 'false', 'Fica como ajuste do cliente');
reset role;
set local role service_role;
select is(public.quiosque_tem_biometria((select valor from t where chave = 'token'), (select valor::uuid from t where chave = 'func')), false, 'Desligado: tablet volta a tirar só a selfie');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3300000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select throws_ok(format($$ select public.salvar_biometria_facial(%L, %L) $$, (select valor from t where chave = 'func'), (select valor from t where chave = 'A')),
  'P0001', 'A biometria facial não está liberada no plano da empresa. Fale com a Evolution Automation.', 'Desligado: painel não cadastra');
select throws_ok(format($$ select public.testar_biometria_facial(%L, %L) $$, (select valor from t where chave = 'func'), (select valor from t where chave = 'A')),
  'P0001', null, 'Desligado: painel não testa');
select is((select biometria_cadastrada from public.funcionarios where id = (select valor::uuid from t where chave = 'func')), true, 'O cadastro existente fica guardado');

-- Religar (volta a valer o plano) e desligar no catálogo
select set_config('request.jwt.claims', '{"sub":"a3300000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select public.evolution_definir_plano((select valor::uuid from t where chave = 'emp'), 'essencial', null, null, null, null, null, 'Voltou a valer o plano', null);
select is(public.evolution_cliente((select valor::uuid from t where chave = 'emp')) -> 'recursos' ->> 'biometria', 'true', 'Sem ajuste: vale o plano (com biometria)');
select public.evolution_salvar_plano('essencial', 'Essencial', 20, 1, 1, false, false, true, false);
select is(public.evolution_cliente((select valor::uuid from t where chave = 'emp')) -> 'recursos' ->> 'biometria', 'false', 'Plano sem biometria: o cliente fica sem');
reset role;

select * from finish();
rollback;
