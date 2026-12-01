-- Ponto.IA — Testes das notificações (quem recebe cada batida).
begin;
select plan(11);

insert into auth.users (id, email, aud, role) values
  ('a6000000-0000-0000-0000-000000000001', 'dono@n.local',     'authenticated', 'authenticated'),
  ('a6000000-0000-0000-0000-000000000002', 'gestor1@n.local',  'authenticated', 'authenticated'),
  ('a6000000-0000-0000-0000-000000000003', 'gestor2@n.local',  'authenticated', 'authenticated'),
  ('a6000000-0000-0000-0000-000000000004', 'outro@n.local',    'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('a6100000-0000-0000-0000-000000000001', 'Notif Ltda', '98765432000198'),
  ('a6100000-0000-0000-0000-000000000002', 'Outra Ltda', '13579246000101');
insert into public.filiais (id, empresa_id, nome, fuso) values
  ('a6200000-0000-0000-0000-000000000001', 'a6100000-0000-0000-0000-000000000001', 'Matriz', 'America/Sao_Paulo'),
  ('a6200000-0000-0000-0000-000000000002', 'a6100000-0000-0000-0000-000000000001', 'Filial 2', 'America/Sao_Paulo');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil, filiais_permitidas) values
  ('a6000000-0000-0000-0000-000000000001', 'a6100000-0000-0000-0000-000000000001', 'dono', null),
  ('a6000000-0000-0000-0000-000000000002', 'a6100000-0000-0000-0000-000000000001', 'gestor', array['a6200000-0000-0000-0000-000000000001']::uuid[]),
  ('a6000000-0000-0000-0000-000000000003', 'a6100000-0000-0000-0000-000000000001', 'gestor', array['a6200000-0000-0000-0000-000000000002']::uuid[]),
  ('a6000000-0000-0000-0000-000000000004', 'a6100000-0000-0000-0000-000000000002', 'dono', null);
insert into public.funcionarios (id, empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado) values
  ('a6300000-0000-0000-0000-000000000001', 'a6100000-0000-0000-0000-000000000001', 'a6200000-0000-0000-0000-000000000001',
   'Func Matriz', private.cifrar('52998224725'), private.hmac('52998224725'), '***.982.247-**');

create temporary table t (chave text primary key, valor text) on commit drop;
grant all on t to authenticated, service_role;
insert into t select 'm', (private.registrar_marcacao('a6100000-0000-0000-0000-000000000001', 'a6200000-0000-0000-0000-000000000001',
  'a6300000-0000-0000-0000-000000000001', null, 'entrada', 'pin', null, 'America/Sao_Paulo')).id::text;

set local role authenticated;
-- Cada usuário inscreve o próprio aparelho
select set_config('request.jwt.claims', '{"sub":"a6000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
insert into public.inscricoes_push (usuario_id, empresa_id, endpoint, p256dh, auth)
values ('a6000000-0000-0000-0000-000000000001', 'a6100000-0000-0000-0000-000000000001', 'https://push.exemplo/dono', repeat('a', 87), repeat('b', 22));
select throws_ok($$ insert into public.inscricoes_push (usuario_id, empresa_id, endpoint, p256dh, auth)
  values ('a6000000-0000-0000-0000-000000000002', 'a6100000-0000-0000-0000-000000000001', 'https://push.exemplo/x', repeat('a', 87), repeat('b', 22)) $$,
  '42501', null, 'Ninguém inscreve aparelho em nome de outra pessoa');
select throws_ok($$ insert into public.inscricoes_push (usuario_id, empresa_id, endpoint, p256dh, auth)
  values ('a6000000-0000-0000-0000-000000000001', 'a6100000-0000-0000-0000-000000000002', 'https://push.exemplo/y', repeat('a', 87), repeat('b', 22)) $$,
  '42501', null, 'Não inscreve aparelho em empresa sem vínculo');

select set_config('request.jwt.claims', '{"sub":"a6000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
insert into public.inscricoes_push (usuario_id, empresa_id, endpoint, p256dh, auth)
values ('a6000000-0000-0000-0000-000000000002', 'a6100000-0000-0000-0000-000000000001', 'https://push.exemplo/gestor1', repeat('a', 87), repeat('b', 22));
select is((select count(*)::int from public.inscricoes_push), 1, 'Usuário vê só os próprios aparelhos');

select set_config('request.jwt.claims', '{"sub":"a6000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}', true);
insert into public.inscricoes_push (usuario_id, empresa_id, endpoint, p256dh, auth)
values ('a6000000-0000-0000-0000-000000000003', 'a6100000-0000-0000-0000-000000000001', 'https://push.exemplo/gestor2', repeat('a', 87), repeat('b', 22));
select throws_ok($$ select * from public.destinatarios_batida((select valor::uuid from t where chave = 'm')) $$,
  '42501', null, 'Usuário não consulta destinatários (só o servidor)');

-- ---------- Servidor ----------
reset role;
set local role service_role;
select is((select count(*)::int from public.destinatarios_batida((select valor::uuid from t where chave = 'm'))), 2,
  'Batida da Matriz notifica o dono e o gestor da Matriz');
select ok(not exists (select 1 from public.destinatarios_batida((select valor::uuid from t where chave = 'm'))
  where usuario_id = 'a6000000-0000-0000-0000-000000000003'), 'Gestor de outra filial não recebe');

-- Preferências: desligar e horário de silêncio
reset role;
insert into public.preferencias_notificacao (usuario_id, empresa_id, batidas)
values ('a6000000-0000-0000-0000-000000000002', 'a6100000-0000-0000-0000-000000000001', false);
set local role service_role;
select is((select count(*)::int from public.destinatarios_batida((select valor::uuid from t where chave = 'm'))), 1,
  'Quem desligou as notificações não recebe');
reset role;
insert into public.preferencias_notificacao (usuario_id, empresa_id, silencio_inicio, silencio_fim, ocultar_nome)
values ('a6000000-0000-0000-0000-000000000001', 'a6100000-0000-0000-0000-000000000001', '00:00', '23:59:59', true);
set local role service_role;
select is((select count(*)::int from public.destinatarios_batida((select valor::uuid from t where chave = 'm'))), 0,
  'Dentro do horário de silêncio, não recebe');
reset role;
update public.preferencias_notificacao set silencio_inicio = null, silencio_fim = null
 where usuario_id = 'a6000000-0000-0000-0000-000000000001';
set local role service_role;
select ok((select ocultar_nome from public.destinatarios_batida((select valor::uuid from t where chave = 'm'))), 'Preferência "ocultar nome" chega ao servidor');
reset role;
select throws_ok($$ insert into public.preferencias_notificacao (usuario_id, empresa_id, silencio_inicio)
  values ('a6000000-0000-0000-0000-000000000003', 'a6100000-0000-0000-0000-000000000001', '22:00') $$,
  '23514', null, 'Horário de silêncio precisa de início e fim');
set local role authenticated;
select throws_ok($$ select * from public.notificacoes_log $$, '42501', null, 'Log de envios não é lido pelo painel');

select * from finish();
rollback;
