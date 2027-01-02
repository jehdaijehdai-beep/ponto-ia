-- Ponto.IA — Batida pelo celular: só liberada pelo RH, área da filial, nunca bloqueia e isolamento entre empresas.
begin;
select plan(28);

insert into auth.users (id, email, aud, role) values
  ('c3200000-0000-0000-0000-000000000001', 'rh@cel.local',      'authenticated', 'authenticated'),
  ('c3200000-0000-0000-0000-000000000002', 'dono@outra.local',  'authenticated', 'authenticated'),
  ('c3200000-0000-0000-0000-000000000003', 'contador@cel.local', 'authenticated', 'authenticated'),
  ('c3200000-0000-0000-0000-000000000010', 'f-c3230000-0000-0000-0000-000000000001@funcionario.ponto-ia.invalid', 'authenticated', 'authenticated'),
  ('c3200000-0000-0000-0000-000000000011', 'f-c3230000-0000-0000-0000-000000000002@funcionario.ponto-ia.invalid', 'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('c3210000-0000-0000-0000-000000000001', 'Celular Ltda', '73419026000142'),
  ('c3210000-0000-0000-0000-000000000002', 'Outra Ltda',   '73419026000223');
-- Matriz com área (Praça da Sé, SP, raio 200 m); a outra filial sem área.
insert into public.filiais (id, empresa_id, nome, fuso, geo_lat, geo_lng, raio_m) values
  ('c3220000-0000-0000-0000-000000000001', 'c3210000-0000-0000-0000-000000000001', 'Matriz', 'America/Sao_Paulo', -23.550520, -46.633308, 200),
  ('c3220000-0000-0000-0000-000000000002', 'c3210000-0000-0000-0000-000000000002', 'Sede',   'America/Sao_Paulo', null, null, null);
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('c3200000-0000-0000-0000-000000000001', 'c3210000-0000-0000-0000-000000000001', 'rh'),
  ('c3200000-0000-0000-0000-000000000002', 'c3210000-0000-0000-0000-000000000002', 'dono'),
  ('c3200000-0000-0000-0000-000000000003', 'c3210000-0000-0000-0000-000000000001', 'contador');
insert into public.funcionarios (id, empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado) values
  ('c3230000-0000-0000-0000-000000000001', 'c3210000-0000-0000-0000-000000000001', 'c3220000-0000-0000-0000-000000000001',
   'Ana Souza', private.cifrar('52998224725'), private.hmac('52998224725'), '***.982.247-**'),
  ('c3230000-0000-0000-0000-000000000002', 'c3210000-0000-0000-0000-000000000002', 'c3220000-0000-0000-0000-000000000002',
   'Bruno Lima', private.cifrar('11144477735'), private.hmac('11144477735'), '***.444.777-**');
insert into public.portal_acessos (funcionario_id, empresa_id, usuario_id, ativo) values
  ('c3230000-0000-0000-0000-000000000001', 'c3210000-0000-0000-0000-000000000001', 'c3200000-0000-0000-0000-000000000010', true),
  ('c3230000-0000-0000-0000-000000000002', 'c3210000-0000-0000-0000-000000000002', 'c3200000-0000-0000-0000-000000000011', true);

create temp table t (chave text primary key, valor text);
grant all on t to authenticated, service_role;
insert into t values
  ('foto_ana', 'c3210000-0000-0000-0000-000000000001/c3220000-0000-0000-0000-000000000001/2027-01-02/cc3230000-0000-0000-0000-000000000001-' || gen_random_uuid() || '.jpg'),
  ('foto_ana2', 'c3210000-0000-0000-0000-000000000001/c3220000-0000-0000-0000-000000000001/2027-01-02/cc3230000-0000-0000-0000-000000000001-' || gen_random_uuid() || '.jpg'),
  ('foto_bruno', 'c3210000-0000-0000-0000-000000000002/c3220000-0000-0000-0000-000000000002/2027-01-02/cc3230000-0000-0000-0000-000000000002-' || gen_random_uuid() || '.jpg');

-- Distância
select ok(private.distancia_m(-23.550520, -46.633308, -23.550520, -46.633308) = 0, 'Mesmo ponto: 0 m');
select ok(private.distancia_m(-23.550520, -46.633308, -23.559520, -46.633308) between 990 and 1010, '0,009 grau de latitude: ~1 km');

-- Funcionário ainda não liberado
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c3200000-0000-0000-0000-000000000010","role":"authenticated","aal":"aal1"}', true);
select is((public.portal_batida_contexto() ->> 'liberada'), 'false', 'Começa desligada');
select throws_ok(format($$ select public.portal_registrar_batida('entrada', null, %L, -23.5505, -46.6333, 10) $$, (select valor from t where chave = 'foto_ana')),
  'P0001', 'A batida pelo celular não está liberada para você. Fale com o RH.', 'Sem liberação do RH não bate');
select throws_ok($$ select public.definir_batida_celular('c3230000-0000-0000-0000-000000000001', true) $$, '42501', null, 'Funcionário não se libera sozinho');

-- Quem pode liberar
select set_config('request.jwt.claims', '{"sub":"c3200000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$ select public.definir_batida_celular('c3230000-0000-0000-0000-000000000001', true) $$, '42501', null, 'Dono de outra empresa não libera');
select set_config('request.jwt.claims', '{"sub":"c3200000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.definir_batida_celular('c3230000-0000-0000-0000-000000000001', true) $$, '42501', null, 'RH sem 2FA não libera');
select set_config('request.jwt.claims', '{"sub":"c3200000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select lives_ok($$ select public.definir_batida_celular('c3230000-0000-0000-0000-000000000001', true) $$, 'RH com 2FA libera');
reset role;
-- Confirmações de senha emitidas pelo servidor (service_role) depois de conferir a senha.
insert into t select 'tok' || n, public.emitir_confirmacao_batida('c3230000-0000-0000-0000-000000000001', 'senha')::text from generate_series(1, 6) n;
set local role authenticated;

-- Funcionário liberado
select set_config('request.jwt.claims', '{"sub":"c3200000-0000-0000-0000-000000000010","role":"authenticated","aal":"aal1"}', true);
select is((select public.portal_batida_contexto() ->> 'proxima'), 'entrada', 'Sugere a entrada');
select is((select (public.portal_batida_contexto() ->> 'tem_area')::boolean), true, 'Filial com área');
select throws_ok(format($$ select public.portal_registrar_batida('entrada', (select valor::uuid from t where chave = 'tok1'), %L) $$, (select valor from t where chave = 'foto_bruno')),
  'P0001', 'Foto inválida.', 'Não usa a foto de outra pessoa ou de outra empresa');
select throws_ok($$ select public.portal_registrar_batida('entrada', (select valor::uuid from t where chave = 'tok1'), null) $$, 'P0001', 'Foto inválida.', 'Selfie é obrigatória');
select is((select public.portal_registrar_batida('entrada', (select valor::uuid from t where chave = 'tok2'), (select valor from t where chave = 'foto_ana'), -23.551000, -46.633500, 15) ->> 'area'),
  'dentro', 'Bate dentro da área (~60 m)');
select is((select public.portal_registrar_batida('saida_almoco', (select valor::uuid from t where chave = 'tok3'), (select valor from t where chave = 'foto_ana2'), -23.600000, -46.633308, 20) ->> 'status'),
  'recente', 'Logo em seguida: pede confirmação (nunca descarta)');
select is((select public.portal_registrar_batida('saida_almoco', (select valor::uuid from t where chave = 'tok3'), (select valor from t where chave = 'foto_ana2'), -23.600000, -46.633308, 20, null, null, true) ->> 'area'),
  'fora', 'Fora da área: a batida é aceita e marcada');
select is((select jsonb_array_length(public.meu_ponto(current_date - 1, current_date + 1) -> 'marcacoes')), 2, 'As duas batidas aparecem no Meu ponto');
select is((select count(*)::int from public.marcacoes_celular), 0, 'Funcionário não lê a tabela de locais');
reset role;

-- Gravação
select is((select count(*)::int from public.marcacoes where funcionario_id = 'c3230000-0000-0000-0000-000000000001' and metodo_identificacao = 'celular' and dispositivo_id is null),
  2, 'Marcações com o método celular, sem tablet');
select throws_ok($$ update public.marcacoes_celular set situacao = 'dentro' $$, null, null, 'Local da batida não pode ser alterado');

-- Trabalho externo, escolhido pela empresa: não confere área, só registra o local
insert into public.regras_empresa (empresa_id, batida_celular_modo) values ('c3210000-0000-0000-0000-000000000001', 'externo')
  on conflict (empresa_id) do update set batida_celular_modo = 'externo';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c3200000-0000-0000-0000-000000000010","role":"authenticated","aal":"aal1"}', true);
select is((public.portal_batida_contexto() ->> 'externa'), 'true', 'Empresa de vendas externas: Meu ponto sabe que é externo');
insert into t values
  ('foto_ana3', 'c3210000-0000-0000-0000-000000000001/c3220000-0000-0000-0000-000000000001/2027-01-02/cc3230000-0000-0000-0000-000000000001-' || gen_random_uuid() || '.jpg'),
  ('foto_ana4', 'c3210000-0000-0000-0000-000000000001/c3220000-0000-0000-0000-000000000001/2027-01-02/cc3230000-0000-0000-0000-000000000001-' || gen_random_uuid() || '.jpg');
select is((select public.portal_registrar_batida('volta_almoco', (select valor::uuid from t where chave = 'tok4'), (select valor from t where chave = 'foto_ana3'), -22.906847, -43.172897, 10, null, null, true) ->> 'area'),
  'externo', 'Longe da filial, empresa externa: registra sem marcar fora da área');
-- Exceção do funcionário: nesta empresa externa, ele confere a área
select set_config('request.jwt.claims', '{"sub":"c3200000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$ select public.definir_batida_celular('c3230000-0000-0000-0000-000000000001', true, 'qualquer') $$, 'P0001', null, 'Jeito inválido é recusado');
select lives_ok($$ select public.definir_batida_celular('c3230000-0000-0000-0000-000000000001', true, 'area') $$, 'RH define exceção: este confere a área');
select set_config('request.jwt.claims', '{"sub":"c3200000-0000-0000-0000-000000000010","role":"authenticated","aal":"aal1"}', true);
select is((select public.portal_registrar_batida('saida', (select valor::uuid from t where chave = 'tok5'), (select valor from t where chave = 'foto_ana4'), -22.906847, -43.172897, 10, null, null, true) ->> 'area'),
  'fora', 'Com a exceção, volta a conferir a área');
reset role;

-- Painel: RH vê, contador e outra empresa não
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c3200000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select string_agg(situacao, ',' order by criado_em) from public.marcacoes_celular), 'dentro,fora,externo,fora', 'RH vê onde foram as batidas');
select is((select batida_celular from public.funcionarios where id = 'c3230000-0000-0000-0000-000000000001'), true, 'Painel lê se a batida pelo celular está liberada');
select set_config('request.jwt.claims', '{"sub":"c3200000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.marcacoes_celular), 0, 'Contador não vê a localização');
select set_config('request.jwt.claims', '{"sub":"c3200000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.marcacoes_celular), 0, 'Outra empresa não vê nada');
reset role;

select * from finish();
rollback;
