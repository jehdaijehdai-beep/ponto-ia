-- Ponto.IA — Relatório de batidas pelo celular suspeitas: sinais certos, período, filial e isolamento.
begin;
select plan(14);

insert into auth.users (id, email, aud, role) values
  ('c3500000-0000-0000-0000-000000000001', 'rh@susp.local',       'authenticated', 'authenticated'),
  ('c3500000-0000-0000-0000-000000000002', 'dono@outra.local',    'authenticated', 'authenticated'),
  ('c3500000-0000-0000-0000-000000000003', 'contador@susp.local', 'authenticated', 'authenticated'),
  ('c3500000-0000-0000-0000-000000000010', 'f-c3530000-0000-0000-0000-000000000001@funcionario.ponto-ia.invalid', 'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('c3510000-0000-0000-0000-000000000001', 'Suspeitas Ltda', '73419026000142'),
  ('c3510000-0000-0000-0000-000000000002', 'Outra Ltda',     '73419026000223');
insert into public.filiais (id, empresa_id, nome, fuso, geo_lat, geo_lng, raio_m) values
  ('c3520000-0000-0000-0000-000000000001', 'c3510000-0000-0000-0000-000000000001', 'Matriz', 'America/Sao_Paulo', -23.550520, -46.633308, 200),
  ('c3520000-0000-0000-0000-000000000002', 'c3510000-0000-0000-0000-000000000002', 'Sede',   'America/Sao_Paulo', null, null, null);
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('c3500000-0000-0000-0000-000000000001', 'c3510000-0000-0000-0000-000000000001', 'rh'),
  ('c3500000-0000-0000-0000-000000000002', 'c3510000-0000-0000-0000-000000000002', 'dono'),
  ('c3500000-0000-0000-0000-000000000003', 'c3510000-0000-0000-0000-000000000001', 'contador');
insert into public.funcionarios (id, empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado, batida_celular) values
  ('c3530000-0000-0000-0000-000000000001', 'c3510000-0000-0000-0000-000000000001', 'c3520000-0000-0000-0000-000000000001',
   'Ana Souza', private.cifrar('52998224725'), private.hmac('52998224725'), '***.982.247-**', true);
insert into public.portal_acessos (funcionario_id, empresa_id, usuario_id, ativo) values
  ('c3530000-0000-0000-0000-000000000001', 'c3510000-0000-0000-0000-000000000001', 'c3500000-0000-0000-0000-000000000010', true);

-- Batidas de teste (gravadas direto, com hora do passado)
create function pg_temp.bater(p_quando timestamptz, p_tipo public.tipo_marcacao, p_situacao text, p_lat numeric, p_lng numeric,
                              p_precisao int, p_ip_lat numeric default null, p_ip_lng numeric default null)
returns void language plpgsql as $$
declare v_m public.marcacoes;
begin
  v_m := private.registrar_marcacao('c3510000-0000-0000-0000-000000000001', 'c3520000-0000-0000-0000-000000000001',
    'c3530000-0000-0000-0000-000000000001', null, p_tipo, 'celular', null, 'America/Sao_Paulo', p_quando);
  insert into public.marcacoes_celular (marcacao_id, empresa_id, filial_id, situacao, latitude, longitude, precisao_m, confirmacao, ip_latitude, ip_longitude)
  values (v_m.id, 'c3510000-0000-0000-0000-000000000001', 'c3520000-0000-0000-0000-000000000001', p_situacao, p_lat, p_lng, p_precisao, 'digital', p_ip_lat, p_ip_lng);
end;
$$;
select pg_temp.bater('2026-12-07 08:00-03', 'entrada',      'dentro', -23.551000, -46.633500, 15);        -- normal
select pg_temp.bater('2026-12-07 12:00-03', 'saida_almoco', 'fora',   -23.560000, -46.640000, 1);         -- precisão irreal + ponto repetido
select pg_temp.bater('2026-12-08 08:00-03', 'entrada',      'fora',   -23.560000, -46.640000, 10);        -- ponto repetido
select pg_temp.bater('2026-12-08 09:00-03', 'saida_almoco', 'fora',   -22.906847, -43.172897, 12);        -- ~360 km em 1 h
select pg_temp.bater('2026-12-09 08:00-03', 'entrada',      'sem_localizacao', null, null, null);
select pg_temp.bater('2026-12-09 09:00-03', 'saida_almoco', 'dentro', -23.551100, -46.633400, 500, -3.1190, -60.0217); -- precisão ruim, internet em Manaus

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c3500000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
create temp table r as select * from public.batidas_celular_suspeitas('c3510000-0000-0000-0000-000000000001', '2026-12-07', '2026-12-09');
select is((select count(*)::int from r), 5, 'Aponta 5 batidas (a normal fica de fora)');
select is((select motivos from r where data_hora = '2026-12-07 12:00-03'), array['fora', 'precisao_irreal', 'ponto_repetido'], 'Precisão irreal e mesmo ponto de outro dia');
select is((select motivos from r where data_hora = '2026-12-08 08:00-03'), array['fora', 'ponto_repetido'], 'Mesmo ponto exato em dias diferentes');
select ok((select 'deslocamento' = any(motivos) from r where data_hora = '2026-12-08 09:00-03'), 'Deslocamento impossível (~360 km em 1 hora)');
select is((select motivos from r where data_hora = '2026-12-09 08:00-03'), array['sem_localizacao'], 'Sem localização');
select is((select motivos from r where data_hora = '2026-12-09 09:00-03'), array['precisao_ruim', 'rede_distante'], 'Precisão ruim e internet de outra região');
select is((select count(*)::int from public.batidas_celular_suspeitas('c3510000-0000-0000-0000-000000000001', '2026-12-09', '2026-12-09')), 2, 'Respeita o período');
select is((select count(*)::int from public.batidas_celular_suspeitas('c3510000-0000-0000-0000-000000000001', '2026-12-07', '2026-12-09', 'c3520000-0000-0000-0000-000000000002')), 0, 'Respeita a filial');

select set_config('request.jwt.claims', '{"sub":"c3500000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.batidas_celular_suspeitas('c3510000-0000-0000-0000-000000000001', '2026-12-07', '2026-12-09')), 0, 'RH sem 2FA não vê');
select set_config('request.jwt.claims', '{"sub":"c3500000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.batidas_celular_suspeitas('c3510000-0000-0000-0000-000000000001', '2026-12-07', '2026-12-09')), 0, 'Contador não vê');
select set_config('request.jwt.claims', '{"sub":"c3500000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.batidas_celular_suspeitas('c3510000-0000-0000-0000-000000000001', '2026-12-07', '2026-12-09')), 0, 'Outra empresa não vê');
select set_config('request.jwt.claims', '{"sub":"c3500000-0000-0000-0000-000000000010","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.batidas_celular_suspeitas('c3510000-0000-0000-0000-000000000001', '2026-12-07', '2026-12-09')), 0, 'Funcionário não vê');
reset role;

-- A batida grava a região da internet junto
create temp table t (token text);
grant all on t to authenticated;
insert into t select public.emitir_confirmacao_batida('c3530000-0000-0000-0000-000000000001', 'digital')::text;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c3500000-0000-0000-0000-000000000010","role":"authenticated","aal":"aal1"}', true);
select is((public.portal_registrar_batida('saida', (select token::uuid from t), null, -23.5510, -46.6335, 10, null, null, true,
  'São Paulo', -23.5475, -46.63611) ->> 'status'), 'ok', 'Bate com a região da internet');
reset role;
select is((select ip_cidade || '|' || ip_latitude from public.marcacoes_celular mc join public.marcacoes m on m.id = mc.marcacao_id where m.tipo = 'saida'
  and m.funcionario_id = 'c3530000-0000-0000-0000-000000000001'), 'São Paulo|-23.5475', 'Região da internet gravada (aproximada)');

select * from finish();
rollback;
