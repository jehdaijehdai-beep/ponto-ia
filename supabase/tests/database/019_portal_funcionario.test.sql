-- Ponto.IA — Portal do funcionário: link de primeiro acesso, login por CPF e isolamento dos dados.
begin;
select plan(26);

insert into auth.users (id, email, aud, role) values
  ('b4000000-0000-0000-0000-000000000001', 'rh@portal.local', 'authenticated', 'authenticated'),
  ('b4000000-0000-0000-0000-000000000002', 'dono@outra.local', 'authenticated', 'authenticated'),
  ('b4000000-0000-0000-0000-000000000003', 'gestor@portal.local', 'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('b4100000-0000-0000-0000-000000000001', 'Portal Ltda', '73419026000142'),
  ('b4100000-0000-0000-0000-000000000002', 'Outra Ltda', '73419026000223');
insert into public.empresa_branding (empresa_id, slug, cor_primaria) values ('b4100000-0000-0000-0000-000000000001', 'portal-ltda', '#2563EB');
insert into public.filiais (id, empresa_id, nome, fuso) values
  ('b4200000-0000-0000-0000-000000000001', 'b4100000-0000-0000-0000-000000000001', 'Matriz', 'America/Sao_Paulo'),
  ('b4200000-0000-0000-0000-000000000002', 'b4100000-0000-0000-0000-000000000002', 'Sede', 'America/Sao_Paulo');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('b4000000-0000-0000-0000-000000000001', 'b4100000-0000-0000-0000-000000000001', 'rh'),
  ('b4000000-0000-0000-0000-000000000002', 'b4100000-0000-0000-0000-000000000002', 'dono'),
  ('b4000000-0000-0000-0000-000000000003', 'b4100000-0000-0000-0000-000000000001', 'gestor');
insert into public.funcionarios (id, empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado) values
  ('b4300000-0000-0000-0000-000000000001', 'b4100000-0000-0000-0000-000000000001', 'b4200000-0000-0000-0000-000000000001',
   'Ana Souza', private.cifrar('52998224725'), private.hmac('52998224725'), '***.982.247-**'),
  ('b4300000-0000-0000-0000-000000000002', 'b4100000-0000-0000-0000-000000000001', 'b4200000-0000-0000-0000-000000000001',
   'Bruno Lima', private.cifrar('11144477735'), private.hmac('11144477735'), '***.444.777-**');
insert into public.marcacoes (empresa_id, filial_id, funcionario_id, nsr, tipo, data_hora, fuso, metodo_identificacao, hash, hash_anterior) values
  ('b4100000-0000-0000-0000-000000000001', 'b4200000-0000-0000-0000-000000000001', 'b4300000-0000-0000-0000-000000000001', 9001, 'entrada', '2026-12-02 11:00+00', 'America/Sao_Paulo', 'pin', repeat('1', 64), repeat('0', 64)),
  ('b4100000-0000-0000-0000-000000000001', 'b4200000-0000-0000-0000-000000000001', 'b4300000-0000-0000-0000-000000000002', 9002, 'entrada', '2026-12-02 11:05+00', 'America/Sao_Paulo', 'pin', repeat('2', 64), repeat('1', 64));

create temp table t (token text, token2 text);
grant all on t to authenticated, service_role;

-- RH gera o link; quem não gere o funcionário não gera
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b4000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$ select public.gerar_convite_portal('b4300000-0000-0000-0000-000000000001') $$, '42501', null, 'Dono de outra empresa não gera link');
select set_config('request.jwt.claims', '{"sub":"b4000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$ select public.gerar_convite_portal('b4300000-0000-0000-0000-000000000001') $$, '42501', null, 'Gestor não gera link');
select set_config('request.jwt.claims', '{"sub":"b4000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.gerar_convite_portal('b4300000-0000-0000-0000-000000000001') $$, '42501', null, 'RH sem 2FA não gera link');
select set_config('request.jwt.claims', '{"sub":"b4000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
insert into t (token) select token from public.gerar_convite_portal('b4300000-0000-0000-0000-000000000001');
select is((select length(token) from t), 48, 'RH gera o link (token de 48 caracteres)');
update t set token2 = (select token from public.gerar_convite_portal('b4300000-0000-0000-0000-000000000001'));
select ok((select convite_expira_em > now() + interval '71 hours' and not tem_conta from public.portal_situacao('b4300000-0000-0000-0000-000000000001')),
  'Situação: link pendente por 72h, sem conta ainda');
select is((select count(*)::int from public.portal_acessos), 0, 'RH ainda não vê acesso criado');
reset role;

-- Servidor: tela do link, CPF e conclusão
set local role service_role;
select is((select count(*)::int from public.portal_convite_info((select token from t))), 0, 'Gerar um link novo cancela o anterior');
select is((select primeiro_nome || ' / ' || empresa_nome || ' / ' || slug from public.portal_convite_info((select token2 from t))),
  'Ana / Portal Ltda / portal-ltda', 'Link mostra só o primeiro nome e a empresa');
select is((select count(*)::int from public.portal_validar_convite((select token2 from t), '111.444.777-35')), 0, 'CPF de outra pessoa não confere');
select is((select email from public.portal_validar_convite((select token2 from t), '529.982.247-25')),
  'f-b4300000-0000-0000-0000-000000000001@funcionario.ponto-ia.invalid', 'CPF certo: devolve a conta interna a criar');
reset role;
insert into auth.users (id, email, aud, role) values
  ('b4000000-0000-0000-0000-000000000010', 'f-b4300000-0000-0000-0000-000000000001@funcionario.ponto-ia.invalid', 'authenticated', 'authenticated'),
  ('b4000000-0000-0000-0000-000000000011', 'outro@x.local', 'authenticated', 'authenticated');
set local role service_role;
select throws_ok($$ select public.portal_concluir_convite((select token2 from t), 'b4000000-0000-0000-0000-000000000011') $$, 'P0001', null,
  'Não liga o link a uma conta de outra pessoa');
select is(public.portal_concluir_convite((select token2 from t), 'b4000000-0000-0000-0000-000000000010'), 'b4300000-0000-0000-0000-000000000001'::uuid,
  'Conclui: conta ligada ao funcionário');
select throws_ok($$ select public.portal_concluir_convite((select token2 from t), 'b4000000-0000-0000-0000-000000000010') $$, 'P0001', null, 'Link é de uso único');
select is((select email from public.portal_contas_por_cpf('52998224725', 'portal-ltda')), 'f-b4300000-0000-0000-0000-000000000001@funcionario.ponto-ia.invalid', 'Login: CPF encontra a conta');
select is((select count(*)::int from public.portal_contas_por_cpf('52998224725', 'outra-empresa')), 0, 'Login pelo endereço de outra empresa: nada');
reset role;

-- Funcionário logado: só os próprios dados
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b4000000-0000-0000-0000-000000000010","role":"authenticated","aal":"aal1"}', true);
select is((select jsonb_array_length(public.meu_ponto('2026-12-01', '2026-12-31') -> 'marcacoes')), 1, 'Funcionário vê só a própria batida');
select is((select public.meu_ponto('2026-12-01', '2026-12-31') -> 'funcionario' ->> 'nome'), 'Ana Souza', 'Com o próprio nome');
select is((select count(*)::int from public.marcacoes), 0, 'Não lê a tabela de batidas diretamente');
select is((select count(*)::int from public.funcionarios), 0, 'Não lê o cadastro de funcionários');
select is((select count(*)::int from public.portal_acessos), 0, 'Não lê os acessos do portal');
select throws_ok($$ select public.meu_ponto('2026-01-01', '2026-12-31') $$, 'P0001', null, 'Período longo demais é recusado');
select throws_ok($$ select public.gerar_convite_portal('b4300000-0000-0000-0000-000000000002') $$, '42501', null, 'Funcionário não gera link para colega');
select set_config('request.jwt.claims', '{"sub":"b4000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$ select public.meu_ponto('2026-12-01', '2026-12-31') $$, '42501', null, 'Conta do painel não usa o portal');

-- RH bloqueia: o acesso para na hora
select lives_ok($$ select public.definir_acesso_portal('b4300000-0000-0000-0000-000000000001', false) $$, 'RH bloqueia o acesso');
select set_config('request.jwt.claims', '{"sub":"b4000000-0000-0000-0000-000000000010","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.meu_ponto('2026-12-01', '2026-12-31') $$, '42501', null, 'Bloqueado: sem acesso aos dados');
reset role;

-- 5 CPFs errados invalidam o link
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b4000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
update t set token = (select token from public.gerar_convite_portal('b4300000-0000-0000-0000-000000000002'));
reset role;
set local role service_role;
do $$ begin for i in 1..5 loop perform public.portal_validar_convite((select token from t), '000.000.000-00'); end loop; end $$;
select is((select count(*)::int from public.portal_convite_info((select token from t))), 0, '5 CPFs errados: o link deixa de valer');

select * from finish();
rollback;
