-- Ponto.IA — Aviso 30 min antes do limite de 2h extras.
-- Jornada curta (00:00–01:00 = 1h, limite 3h, aviso a partir de 2h30) em um fuso onde agora
-- está entre 03:00 e 23:00, para o teste não depender da hora em que roda.
begin;
select plan(14);

create temp table cfg as
select case when (now() at time zone 'America/Sao_Paulo')::time between '03:00' and '23:00' then 'America/Sao_Paulo' else 'Asia/Tokyo' end as fuso;
-- Se hoje for feriado nacional, o aviso não roda: tira o feriado só dentro deste teste.
delete from public.feriados where empresa_id is null and data = (now() at time zone (select fuso from cfg))::date;

insert into auth.users (id, email, aud, role) values
  ('ac000000-0000-0000-0000-000000000001', 'dono@a.local',  'authenticated', 'authenticated'),
  ('ac000000-0000-0000-0000-000000000004', 'outro@a.local', 'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('ac100000-0000-0000-0000-000000000001', 'Alerta Ltda', '98765432000198'),
  ('ac100000-0000-0000-0000-000000000002', 'Outra Ltda', '13579246000101');
insert into public.filiais (id, empresa_id, nome, fuso)
select 'ac200000-0000-0000-0000-000000000001', 'ac100000-0000-0000-0000-000000000001', 'Matriz', fuso from cfg;
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('ac000000-0000-0000-0000-000000000001', 'ac100000-0000-0000-0000-000000000001', 'dono'),
  ('ac000000-0000-0000-0000-000000000004', 'ac100000-0000-0000-0000-000000000002', 'dono');
insert into public.funcionarios (id, empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado) values
  ('ac300000-0000-0000-0000-000000000001', 'ac100000-0000-0000-0000-000000000001', 'ac200000-0000-0000-0000-000000000001', 'Ana Longe',  private.cifrar('52998224725'), private.hmac('52998224725'), '***.982.247-**'),
  ('ac300000-0000-0000-0000-000000000002', 'ac100000-0000-0000-0000-000000000001', 'ac200000-0000-0000-0000-000000000001', 'Bia Perto',  private.cifrar('11144477735'), private.hmac('11144477735'), '***.444.777-**'),
  ('ac300000-0000-0000-0000-000000000003', 'ac100000-0000-0000-0000-000000000001', 'ac200000-0000-0000-0000-000000000001', 'Caio Saiu',  private.cifrar('39053344705'), private.hmac('39053344705'), '***.533.447-**');
insert into public.jornadas_funcionario (empresa_id, funcionario_id, vigente_desde, tipo, dias, carga_semanal_min)
select 'ac100000-0000-0000-0000-000000000001', f, current_date - 3, 'personalizada',
       (select jsonb_agg('{"entrada":"00:00","saida":"01:00"}'::jsonb) from generate_series(1, 7)), 420
  from unnest(array['ac300000-0000-0000-0000-000000000001', 'ac300000-0000-0000-0000-000000000002', 'ac300000-0000-0000-0000-000000000003']::uuid[]) f;

-- Batidas relativas a agora: Ana entrou há 100 min; Bia há 155 min; Caio entrou há 200 e saiu há 10.
do $$
declare
  v_nsr bigint; v_ant text; v_hash text; r record; v_fuso text := (select fuso from cfg);
begin
  insert into private.contadores_nsr (empresa_id) values ('ac100000-0000-0000-0000-000000000001') on conflict do nothing;
  for r in select * from (values
      ('ac300000-0000-0000-0000-000000000001'::uuid, 'entrada'::public.tipo_marcacao, now() - interval '100 min'),
      ('ac300000-0000-0000-0000-000000000002'::uuid, 'entrada'::public.tipo_marcacao, now() - interval '155 min'),
      ('ac300000-0000-0000-0000-000000000003'::uuid, 'entrada'::public.tipo_marcacao, now() - interval '200 min'),
      ('ac300000-0000-0000-0000-000000000003'::uuid, 'saida'::public.tipo_marcacao,   now() - interval '10 min')) x(func, tipo, quando)
    order by quando
  loop
    select ultimo_nsr + 1, ultimo_hash into v_nsr, v_ant from private.contadores_nsr where empresa_id = 'ac100000-0000-0000-0000-000000000001' for update;
    v_hash := private.calcular_hash_marcacao(v_nsr, 'ac100000-0000-0000-0000-000000000001', r.func, r.tipo, r.quando, v_ant);
    insert into public.marcacoes (empresa_id, filial_id, funcionario_id, nsr, tipo, data_hora, fuso, metodo_identificacao, hash, hash_anterior)
    values ('ac100000-0000-0000-0000-000000000001', 'ac200000-0000-0000-0000-000000000001', r.func, v_nsr, r.tipo, r.quando, v_fuso, 'pin', v_hash, v_ant);
    update private.contadores_nsr set ultimo_nsr = v_nsr, ultimo_hash = v_hash where empresa_id = 'ac100000-0000-0000-0000-000000000001';
  end loop;
end $$;

select is(private.detectar_alertas_extra(), 1, 'Detecta 1 alerta: só quem está trabalhando e já passou de previsto + 2h − 30 min');
select is((select f.nome from public.alertas_jornada a join public.funcionarios f on f.id = a.funcionario_id), 'Bia Perto', 'O alerta é da Bia (155 min de 180)');
select ok((select limite_em between now() + interval '24 min' and now() + interval '26 min' from public.alertas_jornada), 'Hora-limite calculada: daqui a 25 min');
select is(private.detectar_alertas_extra(), 0, 'Não repete o alerta no mesmo dia');

-- Disparo: chama o painel pelo pg_net com o token do Vault
select lives_ok($$ select private.disparar_alertas() $$, 'Disparo enfileira a chamada ao painel');
select ok(exists (select 1 from net.http_request_queue where url like '%/api/cron/alertas'), 'Chamada para /api/cron/alertas na fila do pg_net');

-- Envio (service_role)
insert into public.inscricoes_push (usuario_id, empresa_id, endpoint, p256dh, auth, descricao) values
  ('ac000000-0000-0000-0000-000000000001', 'ac100000-0000-0000-0000-000000000001', 'https://push.exemplo/x', repeat('a', 87), repeat('b', 22), 'teste');
set local role service_role;
select is((select array_agg(nome || ' ' || filial) from public.alertas_para_enviar()), array['Bia Perto Matriz'], 'Painel recebe o alerta com o aparelho do dono');
select is((select count(*)::int from public.alertas_para_enviar()), 0, 'Depois de pego, o alerta não volta');
select ok(not public.cron_token_valido('x'), 'Token errado é recusado');
select ok(public.cron_token_valido((select decrypted_secret from vault.decrypted_secrets where name = 'ponto_cron_token')), 'Token do Vault é aceito');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"ac000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$ select public.alertas_para_enviar() $$, '42501', null, 'Usuário do painel não chama a função de envio');
select is((select count(*)::int from public.alertas_jornada), 1, 'Dono vê os alertas da empresa');
select set_config('request.jwt.claims', '{"sub":"ac000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.alertas_jornada), 0, 'Outra empresa não vê os alertas');
reset role;

select is((select schedule from cron.job where jobname = 'ponto-alertas-extra'), '*/5 * * * *', 'Verificação agendada a cada 5 minutos');

select * from finish();
rollback;
