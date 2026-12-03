-- Ponto.IA — WhatsApp: token só no Vault, aceite do funcionário, fila, limite por minuto e webhook.
begin;
select plan(24);

insert into auth.users (id, email, aud, role) values
  ('b1000000-0000-0000-0000-000000000001', 'dono@w.local',   'authenticated', 'authenticated'),
  ('b1000000-0000-0000-0000-000000000002', 'gestor@w.local', 'authenticated', 'authenticated'),
  ('b1000000-0000-0000-0000-000000000003', 'rh@w.local',     'authenticated', 'authenticated'),
  ('b1000000-0000-0000-0000-000000000004', 'outro@w.local',  'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('b1100000-0000-0000-0000-000000000001', 'Zap Ltda', '98765432000198'),
  ('b1100000-0000-0000-0000-000000000002', 'Outra Ltda', '13579246000101');
insert into public.filiais (id, empresa_id, nome) values ('b1200000-0000-0000-0000-000000000001', 'b1100000-0000-0000-0000-000000000001', 'Matriz');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('b1000000-0000-0000-0000-000000000001', 'b1100000-0000-0000-0000-000000000001', 'dono'),
  ('b1000000-0000-0000-0000-000000000002', 'b1100000-0000-0000-0000-000000000001', 'gestor'),
  ('b1000000-0000-0000-0000-000000000003', 'b1100000-0000-0000-0000-000000000001', 'rh'),
  ('b1000000-0000-0000-0000-000000000004', 'b1100000-0000-0000-0000-000000000002', 'dono');
insert into public.funcionarios (id, empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado) values
  ('b1300000-0000-0000-0000-000000000001', 'b1100000-0000-0000-0000-000000000001', 'b1200000-0000-0000-0000-000000000001',
   'Func', private.cifrar('52998224725'), private.hmac('52998224725'), '***.982.247-**');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b1000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$ select public.salvar_whatsapp_config('b1100000-0000-0000-0000-000000000001', 'https://minha.uazapi.com', 'token-secreto-123') $$, '42501', null, 'RH não configura o WhatsApp');

select set_config('request.jwt.claims', '{"sub":"b1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$ select public.salvar_whatsapp_config('b1100000-0000-0000-0000-000000000001', 'http://minha.uazapi.com', 'token-secreto-123') $$, 'P0001', null, 'Servidor sem https é recusado');
select lives_ok($$ select public.salvar_whatsapp_config('b1100000-0000-0000-0000-000000000001', 'https://minha.uazapi.com/', 'token-secreto-123') $$, 'Dono salva servidor e token');
select is((select servidor_url || ' ' || status from public.whatsapp_config), 'https://minha.uazapi.com desconectado', 'Configuração gravada (sem barra no fim)');
select throws_ok($$ select * from private.whatsapp_segredos $$, '42501', null, 'Ninguém do painel lê a tabela de segredos');
select throws_ok($$ select * from public.whatsapp_credenciais('b1100000-0000-0000-0000-000000000001') $$, '42501', null, 'Painel não lê o token');
select throws_ok($$ select public.enfileirar_whatsapp_teste('b1100000-0000-0000-0000-000000000001', '85999998888') $$, 'P0001', null, 'Teste exige número conectado');
select lives_ok($$ select public.atualizar_whatsapp_status('b1100000-0000-0000-0000-000000000001', 'conectado', '5585988887777') $$, 'Status conectado gravado');
select lives_ok($$ select public.enfileirar_whatsapp_teste('b1100000-0000-0000-0000-000000000001', '(85) 99999-8888') $$, 'Dono enfileira mensagem de teste');
select is((select destino || ' ' || status from public.whatsapp_mensagens), '5585999998888 pendente', 'Número normalizado com +55 e mensagem na fila');

-- Aceite do funcionário
select throws_ok($$ select public.registrar_whatsapp_funcionario('b1300000-0000-0000-0000-000000000001', '123', true) $$, 'P0001', null, 'Número inválido é recusado');
select lives_ok($$ select public.registrar_whatsapp_funcionario('b1300000-0000-0000-0000-000000000001', '85 98765-4321', true) $$, 'Aceite registrado com o número');
select is(public.whatsapp_funcionario_mascarado('b1300000-0000-0000-0000-000000000001'), '+55 85 •••••-4321', 'Painel mostra o número mascarado');
select is((select count(*)::int from public.consentimentos where tipo = 'whatsapp' and aceito), 1, 'Consentimento do WhatsApp no histórico imutável');
select throws_ok($$ select whatsapp from public.funcionarios $$, '42501', null, 'O número completo não é lido pelo painel');

select set_config('request.jwt.claims', '{"sub":"b1000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select is(public.whatsapp_funcionario_mascarado('b1300000-0000-0000-0000-000000000001'), null, 'Gestor não vê o número');
select is((select count(*)::int from public.whatsapp_mensagens) + (select count(*)::int from public.whatsapp_config), 0, 'Gestor não vê fila nem configuração');

-- Fila (service_role)
reset role;
insert into public.whatsapp_mensagens (empresa_id, destino, tipo, texto, referencia)
select 'b1100000-0000-0000-0000-000000000001', '5585900000000', 'carga', 'msg ' || g, 'carga-' || g from generate_series(1, 14) g;
create temp table seg as select webhook_segredo from private.whatsapp_segredos;
grant select on seg to service_role;
set local role service_role;
select is((select count(*)::int from public.whatsapp_reservar_lote(50)), 10, 'Lote respeita o limite de 10 mensagens por minuto da empresa');
select public.whatsapp_resultado(m.id, true, 'MSG-' || m.id, null) from public.whatsapp_mensagens m where m.status = 'enviando';
select is((select count(*)::int from public.whatsapp_reservar_lote(50)), 0, 'Depois de 10 envios no minuto, a fila espera');
select is(public.whatsapp_webhook_status('segredo-errado', array['MSG-1'], 'Read'), -1, 'Webhook com segredo errado é ignorado');
select is(public.whatsapp_webhook_status((select webhook_segredo from seg), array[(select provedor_id from public.whatsapp_mensagens where status = 'enviado' order by id limit 1)], 'Read'), 1,
  'Webhook marca a mensagem como lida');
-- Erro temporário: volta para a fila com espera; 4ª falha vira "falhou"
reset role;
update public.whatsapp_mensagens set enviado_em = now() - interval '2 minutes' where enviado_em is not null;
set local role service_role;
select public.whatsapp_resultado(l.id, false, null, 'timeout') from public.whatsapp_reservar_lote(1) l;
select is((select status || ' ' || (proximo_envio_em > now() + interval '50 seconds') from public.whatsapp_mensagens where erro = 'timeout'), 'pendente true', 'Falha temporária: tenta de novo em 1 minuto');

reset role;
select set_config('request.jwt.claims', '{"sub":"b1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$ select public.registrar_whatsapp_funcionario('b1300000-0000-0000-0000-000000000001', null, false) $$, 'Funcionário sai (revoga o aceite)');
reset role;
select is((select whatsapp is null and whatsapp_optin_em is null from public.funcionarios where id = 'b1300000-0000-0000-0000-000000000001'), true, 'Revogar apaga o número');

select * from finish();
rollback;
