-- Ponto.IA — Planos, limites, módulos e WhatsApp centralizado (painel Evolution, Etapa C).
begin;
select plan(24);

insert into auth.users (id, email, aud, role) values
  ('a2900000-0000-0000-0000-000000000001', 'equipe@planos.local', 'authenticated', 'authenticated'),
  ('a2900000-0000-0000-0000-000000000002', 'dono@planos.local',   'authenticated', 'authenticated'),
  ('a2900000-0000-0000-0000-000000000003', 'dono.b@planos.local', 'authenticated', 'authenticated');
update public.usuarios set super_admin = true where id = 'a2900000-0000-0000-0000-000000000001';

create temporary table t (chave text primary key, valor text) on commit drop;
grant all on t to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2900000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from jsonb_array_elements(public.evolution_planos())), 3, 'Três planos de fábrica');
insert into t select 'emp', public.evolution_criar_cliente('Loja Plano Ltda', 'Loja Plano', '27.182.818/0001-29', 'loja-plano', 0, 'essencial')::text;
select public.evolution_vincular_dono((select valor::uuid from t where chave = 'emp'), 'a2900000-0000-0000-0000-000000000002');
select is(public.evolution_cliente((select valor::uuid from t where chave = 'emp')) -> 'recursos' ->> 'limite_funcionarios', '20', 'Plano Essencial: até 20 funcionários');
-- Para o teste: limite de 2 funcionários só para este cliente
select public.evolution_definir_plano((select valor::uuid from t where chave = 'emp'), 'essencial', 2, null, null, null, null, 'Teste de limite');
select is(public.evolution_cliente((select valor::uuid from t where chave = 'emp')) -> 'recursos' ->> 'limite_funcionarios', '2', 'Ajuste por cliente vale sobre o plano');
select is(public.evolution_cliente((select valor::uuid from t where chave = 'emp')) -> 'historico' -> 0 ->> 'acao', 'plano', 'Mudança de plano no histórico');
select throws_ok(format($$ select public.evolution_definir_plano(%L, 'nao-existe', null, null, null, null, null, 'x motivo') $$, (select valor from t where chave = 'emp')),
  'P0001', 'Plano inválido.', 'Plano inexistente é recusado');

-- Dono do cliente: limites
select set_config('request.jwt.claims', '{"sub":"a2900000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
insert into t select 'filial', id::text from public.filiais where empresa_id = (select valor::uuid from t where chave = 'emp');
select is(public.meu_plano((select valor::uuid from t where chave = 'emp')) ->> 'nome_plano', 'Essencial', 'Dono vê o próprio plano');
insert into t select 'f1', funcionario_id::text from public.criar_funcionario((select valor::uuid from t where chave = 'emp'), (select valor::uuid from t where chave = 'filial'), 'Ana Um', '529.982.247-25');
insert into t select 'f2', funcionario_id::text from public.criar_funcionario((select valor::uuid from t where chave = 'emp'), (select valor::uuid from t where chave = 'filial'), 'Bia Dois', '111.444.777-35');
select throws_ok(format($$ select public.criar_funcionario(%L, %L, 'Caio Três', '390.533.447-05') $$,
  (select valor from t where chave = 'emp'), (select valor from t where chave = 'filial')),
  'P0001', 'Seu plano permite até 2 funcionários ativos. Para ampliar, fale com a Evolution Automation.', 'No limite, não cadastra mais funcionários');
select is(public.meu_plano((select valor::uuid from t where chave = 'emp')) ->> 'funcionarios', '2', 'Uso de funcionários no plano');
select throws_ok(format($$ insert into public.filiais (empresa_id, nome) values (%L, 'Filial 2') $$, (select valor from t where chave = 'emp')),
  'P0001', null, 'Plano Essencial: só 1 filial');
select lives_ok(format($$ select public.gerar_codigo_pareamento(%L, %L, 'Tablet 1') $$, (select valor from t where chave = 'emp'), (select valor from t where chave = 'filial')),
  'Primeiro tablet liberado');

-- Desativar e reativar no limite
reset role;
update public.funcionarios set ativo = false where id = (select valor::uuid from t where chave = 'f2');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2900000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select lives_ok(format($$ select public.criar_funcionario(%L, %L, 'Caio Três', '390.533.447-05') $$,
  (select valor from t where chave = 'emp'), (select valor from t where chave = 'filial')), 'Com uma vaga livre, cadastra de novo');
reset role;
select throws_ok(format($$ update public.funcionarios set ativo = true where id = %L $$, (select valor from t where chave = 'f2')),
  'P0001', null, 'Reativar um funcionário também respeita o limite');
select is((select count(*)::int from public.funcionarios where empresa_id = (select valor::uuid from t where chave = 'emp')), 3, 'Nada foi apagado');

-- Módulo WhatsApp desligado: nada entra na fila
insert into public.whatsapp_mensagens (empresa_id, destino, texto, tipo)
  select (select valor::uuid from t where chave = 'emp'), '5585999990000', 'teste', 'teste';
select is((select count(*)::int from public.whatsapp_mensagens where empresa_id = (select valor::uuid from t where chave = 'emp')), 0,
  'Sem o módulo WhatsApp, a mensagem não entra na fila');

-- Aparência desligada: login com a marca padrão
update public.empresa_branding set cor_primaria = '#AA0000', mensagem_login = 'Bem-vindo' where empresa_id = (select valor::uuid from t where chave = 'emp');
select is((select cor_primaria from public.branding_publico('loja-plano')), '#0b4d31', 'Sem o módulo Aparência, o login usa a cor padrão');
select is((select mensagem_login from public.branding_publico('loja-plano')), null, 'Sem o módulo Aparência, sem mensagem personalizada');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2900000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select public.evolution_definir_plano((select valor::uuid from t where chave = 'emp'), 'profissional', null, null, null, null, null, 'Subiu de plano');
select is((select cor_primaria from public.branding_publico('loja-plano')), '#AA0000', 'Plano Profissional: o login volta com a marca do cliente');
select is(public.evolution_cliente((select valor::uuid from t where chave = 'emp')) -> 'recursos' ->> 'whatsapp', 'true', 'Plano Profissional inclui WhatsApp');
select public.evolution_definir_plano((select valor::uuid from t where chave = 'emp'), 'profissional', null, null, null, false, null, 'Sem WhatsApp por pedido');
select is(public.evolution_cliente((select valor::uuid from t where chave = 'emp')) -> 'recursos' ->> 'whatsapp', 'false', 'Módulo desligado só para este cliente');

-- WhatsApp centralizado
select throws_ok($$ select public.evolution_salvar_uazapi('http://x.uazapi.com', 'token-admin-123') $$, 'P0001', null, 'Servidor sem https é recusado');
select public.evolution_salvar_uazapi('https://evolution.uazapi.com', 'token-admin-123');
select is((public.evolution_uazapi_situacao() ->> 'tem_token')::boolean, true, 'Token principal guardado (sem aparecer na tela)');
select public.evolution_salvar_instancia((select valor::uuid from t where chave = 'emp'), 'token-instancia-456');
select is(public.evolution_cliente((select valor::uuid from t where chave = 'emp')) -> 'whatsapp' ->> 'status', 'desconectado', 'Instância criada para o cliente');

-- Isolamento: dono de outro cliente / cliente não usam as funções da Evolution
select set_config('request.jwt.claims', '{"sub":"a2900000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$ select public.evolution_uazapi_credenciais() $$, '42501', null, 'Cliente não lê o token principal da UAZAPI');
select set_config('request.jwt.claims', '{"sub":"a2900000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select throws_ok(format($$ select public.meu_plano(%L) $$, (select valor from t where chave = 'emp')), '42501', null, 'Outra empresa não vê o plano deste cliente');

select * from finish();
rollback;
