-- Ponto.IA — Painel Evolution, etapa D: cancelar (90 dias de consulta, guarda de 5 anos) e excluir só teste sem batida.
begin;
select plan(25);

insert into auth.users (id, email, aud, role) values
  ('a3000000-0000-0000-0000-000000000001', 'equipe@d.local',  'authenticated', 'authenticated'),
  ('a3000000-0000-0000-0000-000000000002', 'dono.t@d.local',  'authenticated', 'authenticated'),
  ('a3000000-0000-0000-0000-000000000003', 'dono.b@d.local',  'authenticated', 'authenticated');
update public.usuarios set super_admin = true where id = 'a3000000-0000-0000-0000-000000000001';

create temporary table t (chave text primary key, valor text) on commit drop;
grant all on t to authenticated, service_role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
insert into t select 'teste', public.evolution_criar_cliente('Teste Ltda', null, '27.182.818/0001-29', 'teste-d', 15)::text;
insert into t select 'batida', public.evolution_criar_cliente('Com Batida Ltda', null, '31.415.926/0001-71', 'batida-d', 15)::text;
insert into t select 'liberada', public.evolution_criar_cliente('Liberada Ltda', null, '16.180.339/0001-57', 'liberada-d', 15)::text;
select public.evolution_vincular_dono((select valor::uuid from t where chave = 'teste'), 'a3000000-0000-0000-0000-000000000002');
select public.evolution_vincular_dono((select valor::uuid from t where chave = 'batida'), 'a3000000-0000-0000-0000-000000000003');
select public.evolution_mudar_situacao((select valor::uuid from t where chave = 'liberada'), 'liberar', 'Contrato assinado');

-- Dono da conta de teste usa um pouco (funcionário, código de tablet): sem batidas
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select public.criar_funcionario((select valor::uuid from t where chave = 'teste'),
  (select id from public.filiais where empresa_id = (select valor::uuid from t where chave = 'teste')), 'Teste Silva', '529.982.247-25');

-- Dono da outra conta registra uma batida
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
insert into t select 'func_b', funcionario_id::text from public.criar_funcionario((select valor::uuid from t where chave = 'batida'),
  (select id from public.filiais where empresa_id = (select valor::uuid from t where chave = 'batida')), 'Bia Souza', '390.533.447-05');
insert into t select 'pin_b', public.redefinir_pin((select valor::uuid from t where chave = 'func_b'));
insert into t select 'cod_b', codigo from public.gerar_codigo_pareamento((select valor::uuid from t where chave = 'batida'),
  (select id from public.filiais where empresa_id = (select valor::uuid from t where chave = 'batida')), 'Tablet');
reset role;
set local role service_role;
insert into t select 'tok_b', token from public.quiosque_parear((select valor from t where chave = 'cod_b'), '1.1.1.1', 'Edge');
select public.quiosque_registrar((select valor from t where chave = 'tok_b'), (select valor::uuid from t where chave = 'func_b'), 'entrada', 'pin', null,
  (select valor from t where chave = 'pin_b'), true);
reset role;

-- ---------------------------------------------------------------------------
-- Excluir
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select throws_ok(format($$ select public.evolution_excluir_cliente(%L, '27182818000129', 'Teste') $$, (select valor from t where chave = 'teste')),
  '42501', null, 'Dono de cliente não exclui');

select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select throws_ok(format($$ select public.evolution_excluir_cliente(%L, '27182818000129', 'Teste') $$, (select valor from t where chave = 'teste')),
  '42501', null, 'Equipe Evolution sem 2FA não exclui');

select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is(public.evolution_cliente((select valor::uuid from t where chave = 'teste')) ->> 'exclusao', null, 'Conta de teste sem batida pode ser excluída');
select is(public.evolution_cliente((select valor::uuid from t where chave = 'batida')) ->> 'exclusao',
  'Tem batidas registradas: os dados precisam ser guardados por 5 anos.', 'Ficha explica por que a conta com batida não pode ser excluída');
select throws_ok(format($$ select public.evolution_excluir_cliente(%L, '31415926000171', 'Tentativa') $$, (select valor from t where chave = 'batida')),
  'P0001', 'Tem batidas registradas: os dados precisam ser guardados por 5 anos.', 'Empresa com batida NÃO é apagada');
select throws_ok(format($$ select public.evolution_excluir_cliente(%L, '16180339000157', 'Tentativa') $$, (select valor from t where chave = 'liberada')),
  'P0001', 'Só conta de teste (nunca liberada) pode ser excluída.', 'Cliente já liberado não é apagado');
select throws_ok(format($$ select public.evolution_excluir_cliente(%L, '11222333000181', 'Teste') $$, (select valor from t where chave = 'teste')),
  'P0001', 'O CNPJ digitado não confere.', 'Pede o CNPJ certo para confirmar');
select throws_ok(format($$ select public.evolution_excluir_cliente(%L, '27182818000129', '') $$, (select valor from t where chave = 'teste')),
  'P0001', 'Informe o motivo.', 'Pede o motivo');
insert into t select 'excl', public.evolution_excluir_cliente((select valor::uuid from t where chave = 'teste'), '27.182.818/0001-29', 'Teste desistiu')::text;
select is(public.evolution_cliente((select valor::uuid from t where chave = 'teste')), null, 'Conta de teste excluída');
select ok((select valor::jsonb from t where chave = 'excl') -> 'usuarios_sem_empresa' ? 'a3000000-0000-0000-0000-000000000002',
  'Devolve o dono que ficou sem empresa (para apagar o login)');
reset role;
select is((select count(*)::int from public.funcionarios where empresa_id = (select valor::uuid from t where chave = 'teste')), 0, 'Funcionários da conta de teste apagados');
select is((select count(*)::int from public.auditoria where empresa_id = (select valor::uuid from t where chave = 'teste')), 0, 'Auditoria da conta de teste apagada');
select is((select antes ->> 'cnpj' from public.auditoria where acao = 'excluir_cliente' and entidade_id = (select valor from t where chave = 'teste')),
  '27182818000129', 'Fica registro permanente de quem excluiu e qual CNPJ');
select is((select count(*)::int from public.marcacoes where empresa_id = (select valor::uuid from t where chave = 'batida')), 1, 'Batida da outra empresa intacta');
select throws_ok(format($$ delete from public.marcacoes where empresa_id = %L $$, (select valor from t where chave = 'batida')),
  '42501', null, 'Fora da exclusão, batida continua impossível de apagar');
select throws_ok(format($$ delete from public.auditoria where empresa_id = %L $$, (select valor from t where chave = 'batida')),
  '42501', null, 'Fora da exclusão, auditoria continua impossível de apagar');

-- ---------------------------------------------------------------------------
-- Cancelar
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select public.evolution_mudar_situacao((select valor::uuid from t where chave = 'batida'), 'cancelar', 'Encerrou o contrato');
select is(public.evolution_cliente((select valor::uuid from t where chave = 'batida')) ->> 'status', 'cancelada', 'Cliente cancelado');
select is((public.evolution_cliente((select valor::uuid from t where chave = 'batida')) ->> 'consulta_ate')::date,
  (now() at time zone 'America/Sao_Paulo')::date + 90, '90 dias para consulta');
select is((public.evolution_cliente((select valor::uuid from t where chave = 'batida')) ->> 'guardar_ate')::date,
  ((now() at time zone 'America/Sao_Paulo')::date + interval '5 years')::date, 'Dados guardados por 5 anos');
select throws_ok(format($$ select public.evolution_mudar_situacao(%L, 'suspender', 'Teste') $$, (select valor from t where chave = 'batida')),
  'P0001', 'Cliente cancelado: só é possível reativar.', 'Cancelado não é suspenso nem liberado');

-- Dono do cancelado: consulta por 90 dias
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select is((select status::text from public.minhas_empresas()), 'cancelada', 'Dono do cancelado entra para consultar');
select is((select count(*)::int from public.marcacoes), 1, 'Durante a consulta vê as batidas');

-- Passados os 90 dias, o acesso fecha (os dados continuam guardados)
reset role;
update public.empresas set consulta_ate = (now() at time zone 'America/Sao_Paulo')::date - 1 where id = (select valor::uuid from t where chave = 'batida');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.minhas_empresas()), 0, 'Depois dos 90 dias o cliente não entra mais');
select is((select count(*)::int from public.marcacoes), 0, 'Depois dos 90 dias não lê mais as batidas');

-- Reativar devolve tudo
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select public.evolution_mudar_situacao((select valor::uuid from t where chave = 'batida'), 'reativar', 'Voltou a contratar');
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select is((select status::text from public.minhas_empresas()), 'ativa', 'Reativado: o dono volta a entrar com a conta ativa');

select * from finish();
rollback;
