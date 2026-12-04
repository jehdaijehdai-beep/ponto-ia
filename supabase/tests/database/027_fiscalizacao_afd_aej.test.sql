-- Ponto.IA — Arquivos da fiscalização (AFD/AEJ): hash do tipo 7, dados para exportar e isolamento.
begin;
select plan(21);

insert into auth.users (id, email, aud, role) values
  ('a2700000-0000-0000-0000-000000000001', 'dono@fisc.local',    'authenticated', 'authenticated'),
  ('a2700000-0000-0000-0000-000000000002', 'dono.b@fisc.local',  'authenticated', 'authenticated'),
  ('a2700000-0000-0000-0000-000000000003', 'gestor@fisc.local',  'authenticated', 'authenticated'),
  ('a2700000-0000-0000-0000-000000000004', 'contador@fisc.local','authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('a2710000-0000-0000-0000-000000000001', 'Fiscal Ltda', '98765432000198'),
  ('a2710000-0000-0000-0000-000000000002', 'Outra Ltda',  '13579246000101');
insert into public.filiais (id, empresa_id, nome, fuso) values
  ('a2720000-0000-0000-0000-000000000001', 'a2710000-0000-0000-0000-000000000001', 'Matriz', 'America/Sao_Paulo'),
  ('a2720000-0000-0000-0000-000000000002', 'a2710000-0000-0000-0000-000000000002', 'Outra',  'America/Sao_Paulo');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('a2700000-0000-0000-0000-000000000001', 'a2710000-0000-0000-0000-000000000001', 'dono'),
  ('a2700000-0000-0000-0000-000000000002', 'a2710000-0000-0000-0000-000000000002', 'dono'),
  ('a2700000-0000-0000-0000-000000000003', 'a2710000-0000-0000-0000-000000000001', 'gestor'),
  ('a2700000-0000-0000-0000-000000000004', 'a2710000-0000-0000-0000-000000000001', 'contador');

-- Formato de data e hora do anexo (exemplo oficial: 2021-04-27T16:44:00-0300)
select is(private.dh_portaria('2021-04-27 19:44:37+00', 'America/Sao_Paulo'), '2021-04-27T16:44:00-0300', 'Data/hora no formato do AFD (segundos 00, fuso -0300)');
select is(private.dh_portaria('2021-04-27 19:44:00+00', 'America/Manaus'), '2021-04-27T15:44:00-0400', 'Respeita o fuso da filial');

create temporary table t (chave text primary key, valor text) on commit drop;
grant all on t to authenticated, service_role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2700000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
insert into t select 'func', funcionario_id::text from public.criar_funcionario(
  'a2710000-0000-0000-0000-000000000001', 'a2720000-0000-0000-0000-000000000001', 'Ana Lima', '529.982.247-25');
insert into t select 'pin', public.redefinir_pin((select valor::uuid from t where chave = 'func'));
insert into t select 'codigo', codigo from public.gerar_codigo_pareamento(
  'a2710000-0000-0000-0000-000000000001', 'a2720000-0000-0000-0000-000000000001', 'Tablet 1');

reset role;
set local role service_role;
insert into t select 'token', token from public.quiosque_parear((select valor from t where chave = 'codigo'), '1.1.1.1', 'Edge');
select public.quiosque_registrar((select valor from t where chave = 'token'), (select valor::uuid from t where chave = 'func'), 'entrada', 'pin', null,
  (select valor from t where chave = 'pin'), true);
select public.quiosque_registrar((select valor from t where chave = 'token'), (select valor::uuid from t where chave = 'func'), 'saida_almoco', 'pin', null,
  (select valor from t where chave = 'pin'), true);
select public.quiosque_registrar_offline((select valor from t where chave = 'token'), gen_random_uuid(),
  (select valor::uuid from t where chave = 'func'), 'saida', date_trunc('second', now()) - interval '1 hour', now(), (select valor from t where chave = 'pin'), null);
reset role;

-- Tipo 7 calculado na gravação
select is((select count(*)::int from private.marcacoes_afd where empresa_id = 'a2710000-0000-0000-0000-000000000001'), 3, 'Cada batida ganha o registro tipo 7');
select is((select coletor from private.marcacoes_afd where empresa_id = 'a2710000-0000-0000-0000-000000000001' and nsr = 1), '02', 'Coletor = navegador (02)');
select ok((select offline from private.marcacoes_afd where empresa_id = 'a2710000-0000-0000-0000-000000000001' and nsr = 3), 'Batida offline marcada como off-line');
select is((select a.hash from private.marcacoes_afd a where a.empresa_id = 'a2710000-0000-0000-0000-000000000001' and a.nsr = 1),
  private.sha256('000000001' || '7' || (select dh_marcacao from private.marcacoes_afd where empresa_id = 'a2710000-0000-0000-0000-000000000001' and nsr = 1)
    || '052998224725' || (select dh_gravacao from private.marcacoes_afd where empresa_id = 'a2710000-0000-0000-0000-000000000001' and nsr = 1) || '02' || '0'),
  'Primeiro hash: campos do anexo, CPF com 12 dígitos, sem hash anterior');
select is((select a.hash from private.marcacoes_afd a where a.empresa_id = 'a2710000-0000-0000-0000-000000000001' and a.nsr = 2),
  (select private.hash_afd_tipo7(2, b.dh_marcacao, '52998224725', b.dh_gravacao, '02', false, p.hash)
     from private.marcacoes_afd b, private.marcacoes_afd p
    where b.empresa_id = 'a2710000-0000-0000-0000-000000000001' and b.nsr = 2
      and p.empresa_id = 'a2710000-0000-0000-0000-000000000001' and p.nsr = 1),
  'Segundo hash encadeia o hash do registro anterior');
select is((select ultimo_hash_afd from private.contadores_nsr where empresa_id = 'a2710000-0000-0000-0000-000000000001'),
  (select hash from private.marcacoes_afd where empresa_id = 'a2710000-0000-0000-0000-000000000001' and nsr = 3), 'Contador guarda o último hash do AFD');
select throws_ok($$ update private.marcacoes_afd set hash = repeat('0', 64) $$, null, null, 'Registro tipo 7 não pode ser alterado');

-- Exportação
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2700000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$ select * from private.marcacoes_afd $$, '42501', null, 'Painel não lê a tabela do tipo 7 direto');
insert into t select 'dados', public.dados_fiscalizacao('a2710000-0000-0000-0000-000000000001', current_date - 1, current_date + 1)::text;
select is((select jsonb_array_length(valor::jsonb -> 'marcacoes') from t where chave = 'dados'), 3, 'Dono exporta as batidas do período');
select is((select valor::jsonb -> 'funcionarios' -> 0 ->> 'cpf' from t where chave = 'dados'), '52998224725', 'CPF aberto só para o arquivo');
select is((select (valor::jsonb -> 'marcacoes' -> 2 ->> 'offline')::boolean from t where chave = 'dados'), true, 'Informa a batida offline');
select is((select count(*)::int from public.exportacoes_fiscais), 1, 'Exportação fica registrada');
select is((select count(*)::int from public.log_acesso_dados where entidade = 'fiscalizacao' and campo = 'cpf'), 1, 'Acesso ao CPF fica no registro de LGPD');
select throws_ok($$ select public.dados_fiscalizacao('a2710000-0000-0000-0000-000000000001', current_date, current_date - 5) $$,
  'P0001', null, 'Período invertido é recusado');

select set_config('request.jwt.claims', '{"sub":"a2700000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.dados_fiscalizacao('a2710000-0000-0000-0000-000000000001', current_date - 1, current_date) $$,
  '42501', null, 'Sem 2FA não exporta');

select set_config('request.jwt.claims', '{"sub":"a2700000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$ select public.dados_fiscalizacao('a2710000-0000-0000-0000-000000000001', current_date - 1, current_date) $$,
  '42501', null, 'Gestor de filial não exporta');

select set_config('request.jwt.claims', '{"sub":"a2700000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.exportacoes_fiscais), 1, 'Contador vê o histórico de exportações');

select set_config('request.jwt.claims', '{"sub":"a2700000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$ select public.dados_fiscalizacao('a2710000-0000-0000-0000-000000000001', current_date - 1, current_date) $$,
  '42501', null, 'Outra empresa não exporta os dados desta');
select is((select count(*)::int from public.exportacoes_fiscais), 0, 'Outra empresa não vê o histórico de exportações');

select * from finish();
rollback;
