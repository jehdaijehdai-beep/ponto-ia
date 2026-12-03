-- Ponto.IA — Mensagens automáticas do WhatsApp: porta da fila, lembrete da véspera e preferências.
begin;
select plan(14);

create temp table j as select '{"entrada":"08:00","saida_intervalo":"12:00","volta_intervalo":"13:00","saida":"17:00"}'::jsonb as d;
insert into auth.users (id, email, aud, role) values ('b2000000-0000-0000-0000-000000000001', 'dono@m.local', 'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values ('b2100000-0000-0000-0000-000000000001', 'Msg Ltda', '98765432000198');
insert into public.filiais (id, empresa_id, nome, fuso) values ('b2200000-0000-0000-0000-000000000001', 'b2100000-0000-0000-0000-000000000001', 'Matriz', 'America/Sao_Paulo');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values ('b2000000-0000-0000-0000-000000000001', 'b2100000-0000-0000-0000-000000000001', 'dono');
insert into public.funcionarios (id, empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado, whatsapp, whatsapp_optin_em) values
  ('b2300000-0000-0000-0000-000000000001', 'b2100000-0000-0000-0000-000000000001', 'b2200000-0000-0000-0000-000000000001',
   'Ana Souza', private.cifrar('52998224725'), private.hmac('52998224725'), '***.982.247-**', '5585988887777', now()),
  ('b2300000-0000-0000-0000-000000000002', 'b2100000-0000-0000-0000-000000000001', 'b2200000-0000-0000-0000-000000000001',
   'Bruno Lima', private.cifrar('11144477735'), private.hmac('11144477735'), '***.444.777-**', null, null);
insert into public.jornadas_funcionario (empresa_id, funcionario_id, vigente_desde, tipo, dias, carga_semanal_min)
select 'b2100000-0000-0000-0000-000000000001', f, '2026-12-01', '5x2', jsonb_build_array(d, d, d, d, d, null, null), 2400
  from j, unnest(array['b2300000-0000-0000-0000-000000000001', 'b2300000-0000-0000-0000-000000000002']::uuid[]) f;
insert into private.whatsapp_segredos (empresa_id, token_secret_id, webhook_segredo)
values ('b2100000-0000-0000-0000-000000000001', gen_random_uuid(), repeat('a', 48));
insert into public.whatsapp_config (empresa_id, servidor_url, status) values ('b2100000-0000-0000-0000-000000000001', 'https://x.uazapi.com', 'desconectado');

select is(private.enfileirar_lembretes_folga('2027-01-08'), 0, 'Desconectado: nenhum lembrete');
update public.whatsapp_config set status = 'conectado';
select is(private.enfileirar_lembretes_folga('2027-01-07'), 0, 'Quinta (amanhã é dia de trabalho): nenhum lembrete');
select is(private.enfileirar_lembretes_folga('2027-01-08'), 1, 'Sexta (amanhã sábado é folga): 1 lembrete — só para quem autorizou');
select is((select destino || ' ' || tipo from public.whatsapp_mensagens), '5585988887777 folga_amanha', 'Lembrete para o WhatsApp da Ana');
select ok((select texto like '%Amanhã é sua folga*, Ana!%Sábado, 09/01%' from public.whatsapp_mensagens), 'Texto com primeiro nome, dia da semana e data');
select is(private.enfileirar_lembretes_folga('2027-01-08'), 0, 'Rodar de novo não duplica');
select is(private.enfileirar_lembretes_folga('2027-01-09'), 0, 'Sábado (hoje já é folga): não repete no domingo');
-- folga da escala na quarta → lembrete na terça
insert into public.escala_folgas (empresa_id, funcionario_id, data) values ('b2100000-0000-0000-0000-000000000001', 'b2300000-0000-0000-0000-000000000001', '2027-01-13');
select is(private.enfileirar_lembretes_folga('2027-01-12'), 1, 'Folga da escala na quarta: lembrete na terça');
update public.whatsapp_config set lembrete_folga = false;
select is(private.enfileirar_lembretes_folga('2027-01-15'), 0, 'Lembrete desligado na configuração: nada');

-- Porta da fila
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b2000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$ select public.enfileirar_whatsapp('b2100000-0000-0000-0000-000000000001', '5585900000000', 'x', 'y', 'z') $$, '42501', null, 'Usuário do painel não insere direto na fila');
select lives_ok($$ insert into public.preferencias_notificacao (usuario_id, empresa_id, whatsapp_numero) values (auth.uid(), 'b2100000-0000-0000-0000-000000000001', '5585977776666') $$,
  'Dono cadastra o próprio WhatsApp para alertas');
select throws_ok($$ update public.preferencias_notificacao set whatsapp_numero = '123' $$, '23514', null, 'Número inválido é recusado');
select lives_ok($$ select public.salvar_opcoes_whatsapp('b2100000-0000-0000-0000-000000000001', false, true, true) $$, 'Dono desliga o cartão da batida');
reset role;
set local role service_role;
select is((select count(*)::int from public.enfileirar_whatsapp('b2100000-0000-0000-0000-000000000001', '5585900000000', 'batida', 'oi', 'ref-1') x where x is not null), 1, 'Servidor enfileira pela porta da fila');

select * from finish();
rollback;
