-- Ponto.IA — Painel Evolution: cadastro, liberar/suspender/reativar e privacidade dos dados dos clientes.
begin;
select plan(29);

insert into auth.users (id, email, aud, role) values
  ('a2800000-0000-0000-0000-000000000001', 'equipe@evo.local', 'authenticated', 'authenticated'),
  ('a2800000-0000-0000-0000-000000000002', 'dono.a@evo.local', 'authenticated', 'authenticated'),
  ('a2800000-0000-0000-0000-000000000003', 'novo.dono@evo.local', 'authenticated', 'authenticated');
update public.usuarios set super_admin = true where id = 'a2800000-0000-0000-0000-000000000001';
insert into public.empresas (id, razao_social, cnpj) values ('a2810000-0000-0000-0000-000000000001', 'Cliente A Ltda', '98765432000198');
insert into public.filiais (id, empresa_id, nome) values ('a2820000-0000-0000-0000-000000000001', 'a2810000-0000-0000-0000-000000000001', 'Matriz');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('a2800000-0000-0000-0000-000000000002', 'a2810000-0000-0000-0000-000000000001', 'dono');

create temporary table t (chave text primary key, valor text) on commit drop;
grant all on t to authenticated;

set local role authenticated;
-- Dono do cliente A cadastra um funcionário (dado pessoal que a Evolution não deve ver)
select set_config('request.jwt.claims', '{"sub":"a2800000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select public.criar_funcionario('a2810000-0000-0000-0000-000000000001', 'a2820000-0000-0000-0000-000000000001', 'Ana Lima', '529.982.247-25');
select throws_ok($$ select public.evolution_resumo() $$, '42501', null, 'Dono de cliente não entra no painel Evolution');
select throws_ok($$ select public.evolution_criar_cliente('X Ltda', null, '27182818000129', 'x-ltda', 0) $$, '42501', null, 'Dono de cliente não cadastra clientes');
select is(public.sou_equipe_evolution(), false, 'Dono de cliente não é da equipe Evolution');

-- Equipe Evolution sem 2FA
select set_config('request.jwt.claims', '{"sub":"a2800000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select is(public.sou_equipe_evolution(), true, 'Reconhece a equipe Evolution (para pedir o 2FA)');
select throws_ok($$ select public.evolution_resumo() $$, '42501', null, 'Equipe Evolution sem 2FA não vê nada');

-- Equipe Evolution com 2FA
select set_config('request.jwt.claims', '{"sub":"a2800000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((public.evolution_resumo() ->> 'ativos')::int >= 1, true, 'Resumo com os clientes ativos');
select is((select count(*)::int from public.funcionarios where empresa_id = 'a2810000-0000-0000-0000-000000000001'), 0,
  'Privacidade: a Evolution não lê os funcionários dos clientes');
select is((select count(*)::int from public.empresas where id = 'a2810000-0000-0000-0000-000000000001'), 0,
  'Privacidade: a Evolution não lê a tabela de empresas direto (só pelas funções)');
select is((select count(*)::int from public.auditoria where empresa_id = 'a2810000-0000-0000-0000-000000000001'), 0,
  'Privacidade: a Evolution não lê a auditoria dos clientes');
select is((select e -> 'uso' ->> 'funcionarios' from jsonb_array_elements(public.evolution_clientes()) e
            where e ->> 'id' = 'a2810000-0000-0000-0000-000000000001'), '1', 'Na lista de clientes aparece só o número de funcionários');

-- Cadastro
select throws_ok($$ select public.evolution_criar_cliente('Errado Ltda', null, '11111111111111', 'errado', 0) $$, 'P0001', 'CNPJ inválido.', 'CNPJ inválido é recusado');
select throws_ok($$ select public.evolution_criar_cliente('Repetido', null, '98.765.432/0001-98', 'repetido', 0) $$, 'P0001',
  'Já existe um cliente com este CNPJ.', 'CNPJ repetido é recusado');
select throws_ok($$ select public.evolution_criar_cliente('Slug Ltda', null, '27182818000129', 'Evolution', 0) $$, 'P0001', null, 'Endereço reservado é recusado');
insert into t select 'nova', public.evolution_criar_cliente('Padaria Nova Ltda', 'Padaria Nova', '31.415.926/0001-71', 'padaria-nova', 15)::text;
select is((public.evolution_cliente((select valor::uuid from t where chave = 'nova')) ->> 'teste_ate')::date,
  (now() at time zone 'America/Sao_Paulo')::date + 15, 'Cliente novo fica em teste por 15 dias');
select is((public.evolution_cliente((select valor::uuid from t where chave = 'nova')) ->> 'slug'), 'padaria-nova', 'Endereço do login criado');
select is((public.evolution_cliente((select valor::uuid from t where chave = 'nova')) -> 'uso' ->> 'filiais'), '1', 'Matriz criada');
select throws_ok($$ select public.evolution_criar_cliente('Outra Ltda', null, '16180339000157', 'padaria-nova', 0) $$, 'P0001',
  'Este endereço do login já está em uso.', 'Endereço do login repetido é recusado');

select public.evolution_vincular_dono((select valor::uuid from t where chave = 'nova'), 'a2800000-0000-0000-0000-000000000003');
select is((public.evolution_cliente((select valor::uuid from t where chave = 'nova')) -> 'usuarios' -> 0 ->> 'email'), 'novo.dono@evo.local', 'Dono ligado ao cliente');

-- Liberar, suspender, reativar
select throws_ok(format($$ select public.evolution_mudar_situacao(%L, 'suspender', '') $$, (select valor from t where chave = 'nova')),
  'P0001', 'Informe o motivo.', 'Sem motivo não muda a situação');
select public.evolution_mudar_situacao((select valor::uuid from t where chave = 'nova'), 'liberar', 'Contrato assinado');
select is((public.evolution_cliente((select valor::uuid from t where chave = 'nova')) ->> 'teste_ate'), null, 'Liberar tira do teste');
select public.evolution_mudar_situacao((select valor::uuid from t where chave = 'nova'), 'suspender', 'Pagamento em atraso');
select is((public.evolution_cliente((select valor::uuid from t where chave = 'nova')) ->> 'status'), 'suspensa', 'Cliente suspenso');
select is(jsonb_array_length(public.evolution_cliente((select valor::uuid from t where chave = 'nova')) -> 'historico'), 3,
  'Histórico com cadastro, liberação e suspensão');

-- O dono do cliente suspenso continua entrando (para ver o aviso e baixar os arquivos)
select set_config('request.jwt.claims', '{"sub":"a2800000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select is((select status::text from public.minhas_empresas()), 'suspensa', 'Dono do cliente suspenso vê a empresa como suspensa');
select is((select count(*)::int from public.empresas_situacao_historico), 3, 'Dono vê o histórico da própria conta');

select set_config('request.jwt.claims', '{"sub":"a2800000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.empresas_situacao_historico), 0, 'Outro cliente não vê esse histórico');

select set_config('request.jwt.claims', '{"sub":"a2800000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select throws_ok(format($$ select public.evolution_mudar_situacao(%L, 'suspender', 'De novo') $$, (select valor from t where chave = 'nova')),
  'P0001', 'O cliente já está suspenso.', 'Não suspende duas vezes');
select public.evolution_mudar_situacao((select valor::uuid from t where chave = 'nova'), 'reativar', 'Pagamento recebido');
select is((public.evolution_cliente((select valor::uuid from t where chave = 'nova')) ->> 'status'), 'ativa', 'Cliente reativado');
select throws_ok(format($$ select public.evolution_mudar_situacao(%L, 'teste', 'Mais prazo', current_date + 200) $$, (select valor from t where chave = 'nova')),
  'P0001', null, 'Teste de mais de 90 dias é recusado');

reset role;
select throws_ok($$ update public.empresas_situacao_historico set motivo = 'alterado' $$, null, null, 'Histórico não pode ser alterado');

select * from finish();
rollback;
