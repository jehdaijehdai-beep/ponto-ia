-- Ponto.IA — Portal do funcionário, Parte 2: assinatura do espelho e atestado pelo celular.
begin;
select plan(25);

insert into auth.users (id, email, aud, role) values
  ('b5000000-0000-0000-0000-000000000001', 'dono@assina.local', 'authenticated', 'authenticated'),
  ('b5000000-0000-0000-0000-000000000002', 'dono@outra2.local', 'authenticated', 'authenticated'),
  ('b5000000-0000-0000-0000-000000000010', 'f-b5300000-0000-0000-0000-000000000001@funcionario.ponto-ia.invalid', 'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('b5100000-0000-0000-0000-000000000001', 'Assina Ltda', '73419026000304'),
  ('b5100000-0000-0000-0000-000000000002', 'Outra Dois Ltda', '73419026000495');
-- Apuração vale desde 2020 (os testes usam dias sem batida antes da primeira marcação).
insert into public.regras_empresa (empresa_id, inicio_apuracao) values ('b5100000-0000-0000-0000-000000000001', '2020-01-01'), ('b5100000-0000-0000-0000-000000000002', '2020-01-01');
insert into public.filiais (id, empresa_id, nome, fuso) values
  ('b5200000-0000-0000-0000-000000000001', 'b5100000-0000-0000-0000-000000000001', 'Matriz', 'America/Sao_Paulo');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('b5000000-0000-0000-0000-000000000001', 'b5100000-0000-0000-0000-000000000001', 'dono'),
  ('b5000000-0000-0000-0000-000000000002', 'b5100000-0000-0000-0000-000000000002', 'dono');
insert into public.funcionarios (id, empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado) values
  ('b5300000-0000-0000-0000-000000000001', 'b5100000-0000-0000-0000-000000000001', 'b5200000-0000-0000-0000-000000000001',
   'Ana Assina', private.cifrar('52998224725'), private.hmac('52998224725'), '***.982.247-**'),
  ('b5300000-0000-0000-0000-000000000002', 'b5100000-0000-0000-0000-000000000001', 'b5200000-0000-0000-0000-000000000001',
   'Bruno Pendente', private.cifrar('11144477735'), private.hmac('11144477735'), '***.444.777-**');
insert into public.jornadas_funcionario (empresa_id, funcionario_id, vigente_desde, tipo, dias, carga_semanal_min)
select 'b5100000-0000-0000-0000-000000000001', f, '2026-11-01', '5x2',
       (select jsonb_build_array(d, d, d, d, d, null, null) from (select '{"entrada":"08:00","saida_intervalo":"12:00","volta_intervalo":"13:00","saida":"17:00"}'::jsonb d) x), 2400
  from unnest(array['b5300000-0000-0000-0000-000000000001', 'b5300000-0000-0000-0000-000000000002']::uuid[]) f;
insert into public.portal_acessos (funcionario_id, empresa_id, usuario_id, senha_definida_em)
values ('b5300000-0000-0000-0000-000000000001', 'b5100000-0000-0000-0000-000000000001', 'b5000000-0000-0000-0000-000000000010', now());

-- Funcionário: antes de fechar, não assina
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b5000000-0000-0000-0000-000000000010","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.assinar_espelho('2026-11-01', 'concordo') $$, 'P0001', null, 'Mês aberto: ainda não dá para assinar');
select is((select count(*)::int from public.meus_espelhos()), 0, 'Sem mês fechado, nada para assinar');

-- Dono fecha novembro
select set_config('request.jwt.claims', '{"sub":"b5000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select lives_ok($$ select public.fechar_mes('b5100000-0000-0000-0000-000000000001', '2026-11-01') $$, 'Dono fecha novembro');

select set_config('request.jwt.claims', '{"sub":"b5000000-0000-0000-0000-000000000010","role":"authenticated","aal":"aal1"}', true);
select is((select decisao from public.meus_espelhos() where competencia = '2026-11-01'), null, 'Espelho de novembro aparece para assinar');
select throws_ok($$ select public.assinar_espelho('2026-11-01', 'discordo', 'curto') $$, 'P0001', null, 'Não concordar exige o motivo');
select lives_ok($$ select public.assinar_espelho('2026-11-01', 'concordo', null, '200.1.2.3', 'Celular') $$, 'Funcionário concorda e assina');
select throws_ok($$ select public.assinar_espelho('2026-11-01', 'discordo', 'mudei de ideia depois') $$, 'P0001', null, 'Não responde duas vezes o mesmo fechamento');
select is((select decisao from public.meus_espelhos() where competencia = '2026-11-01'), 'concordo', 'Portal mostra a assinatura');
select is((select count(*)::int from public.espelhos_assinaturas), 0, 'Funcionário não lê a tabela de assinaturas');
reset role;
select is((select hash_conteudo from public.espelhos_assinaturas where funcionario_id = 'b5300000-0000-0000-0000-000000000001'),
  private.hash_espelho('b5300000-0000-0000-0000-000000000001', '2026-11-01'), 'Assinatura guarda a impressão digital do espelho');
select is((select ip || ' / ' || user_agent from public.espelhos_assinaturas where funcionario_id = 'b5300000-0000-0000-0000-000000000001'), '200.1.2.3 / Celular', 'Guarda de onde assinou');
select throws_ok($$ update public.espelhos_assinaturas set decisao = 'discordo' $$, null, null, 'Assinatura não pode ser alterada');

-- Painel
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b5000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select string_agg(nome || '=' || coalesce(decisao, 'pendente'), ', ' order by nome)
             from public.assinaturas_fechamento((select id from public.fechamentos_mensais where empresa_id = 'b5100000-0000-0000-0000-000000000001'))),
  'Ana Assina=concordo, Bruno Pendente=pendente', 'Dono vê quem assinou e quem falta');
select set_config('request.jwt.claims', '{"sub":"b5000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$ select * from public.assinaturas_fechamento((select id from public.fechamentos_mensais where competencia = '2026-11-01' limit 1)) $$,
  '42501', null, 'Dono de outra empresa não vê as assinaturas');

-- Reabrir e fechar de novo: a assinatura antiga deixa de valer
select set_config('request.jwt.claims', '{"sub":"b5000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select public.reabrir_mes('b5100000-0000-0000-0000-000000000001', '2026-11-01', 'Correção de uma batida esquecida');
select public.fechar_mes('b5100000-0000-0000-0000-000000000001', '2026-11-01');
reset role;
-- (no teste o relógio fica parado na transação: simula o novo fechamento em outro horário)
update public.fechamentos_mensais set fechado_em = fechado_em + interval '1 hour' where empresa_id = 'b5100000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b5000000-0000-0000-0000-000000000010","role":"authenticated","aal":"aal1"}', true);
select is((select decisao from public.meus_espelhos() where competencia = '2026-11-01'), null, 'Mês fechado de novo: precisa assinar outra vez');
select lives_ok($$ select public.assinar_espelho('2026-11-01', 'discordo', 'Faltou a hora extra do dia 20') $$, 'Não concorda, com motivo');

-- Atestado pelo celular
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('anexos-tratamentos', 'b5100000-0000-0000-0000-000000000001/b5300000-0000-0000-0000-000000000001/a.jpg') $$,
  'Funcionário envia a foto na própria pasta');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('anexos-tratamentos', 'b5100000-0000-0000-0000-000000000001/b5300000-0000-0000-0000-000000000002/b.jpg') $$,
  '42501', null, 'Não envia na pasta de outro funcionário');
select is((select count(*)::int from storage.objects where bucket_id = 'anexos-tratamentos'), 0, 'Funcionário não lê os documentos (dado de saúde)');
select throws_ok($$ select public.enviar_atestado('abono', '2026-12-01', '2026-12-01', null, null, 'b5100000-0000-0000-0000-000000000001/b5300000-0000-0000-0000-000000000001/a.jpg') $$,
  'P0001', null, 'Funcionário não lança abono');
select throws_ok($$ select public.enviar_atestado('atestado', '2026-11-20', '2026-11-20', null, null, 'b5100000-0000-0000-0000-000000000001/b5300000-0000-0000-0000-000000000001/a.jpg') $$,
  'P0001', null, 'Período de mês fechado é recusado');
select lives_ok($$ select public.enviar_atestado('atestado', '2026-12-01', '2026-12-02', null, 'Gripe', 'b5100000-0000-0000-0000-000000000001/b5300000-0000-0000-0000-000000000001/a.jpg') $$,
  'Funcionário envia o atestado');
select is((select status || ' ' || tipo from public.meus_atestados()), 'pendente atestado', 'Atestado fica pendente para o RH aprovar');
reset role;
select ok((select enviado_pelo_funcionario from public.tratamentos_situacao where funcionario_id = 'b5300000-0000-0000-0000-000000000001'), 'RH vê que veio do Meu ponto');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b5000000-0000-0000-0000-000000000010","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select * from public.destinatarios_rh('b5300000-0000-0000-0000-000000000001') $$, '42501', null, 'Lista de aparelhos do RH só no servidor');

select * from finish();
rollback;
