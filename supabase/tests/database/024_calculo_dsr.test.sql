-- Ponto.IA — Etapa 3: opção de cálculo do reflexo no DSR nas regras da empresa.
begin;
select plan(6);

insert into auth.users (id, email, aud, role) values
  ('b5100000-0000-0000-0000-000000000001', 'dono@dsr.local',  'authenticated', 'authenticated'),
  ('b5100000-0000-0000-0000-000000000002', 'outro@dsr.local', 'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('b5110000-0000-0000-0000-000000000001', 'DSR Ltda', '73419026000576'),
  ('b5110000-0000-0000-0000-000000000002', 'Outra DSR Ltda', '73419026000657');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('b5100000-0000-0000-0000-000000000001', 'b5110000-0000-0000-0000-000000000001', 'dono'),
  ('b5100000-0000-0000-0000-000000000002', 'b5110000-0000-0000-0000-000000000002', 'dono');
insert into public.regras_empresa (empresa_id) values ('b5110000-0000-0000-0000-000000000001'), ('b5110000-0000-0000-0000-000000000002');

select is((select calculo_dsr from public.regras_empresa where empresa_id = 'b5110000-0000-0000-0000-000000000001'), 'portaria',
  'Padrão: 1/6 da Portaria 2.041');
select throws_ok($$ update public.regras_empresa set calculo_dsr = 'qualquer' where empresa_id = 'b5110000-0000-0000-0000-000000000001' $$,
  '23514', null, 'Só aceita portaria ou dias_uteis');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b5100000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select lives_ok($$ update public.regras_empresa set calculo_dsr = 'dias_uteis' where empresa_id = 'b5110000-0000-0000-0000-000000000001' $$,
  'Dono troca para dias úteis');

select set_config('request.jwt.claims', '{"sub":"b5100000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
update public.regras_empresa set calculo_dsr = 'portaria' where empresa_id = 'b5110000-0000-0000-0000-000000000001';
reset role;
select is((select calculo_dsr from public.regras_empresa where empresa_id = 'b5110000-0000-0000-0000-000000000001'), 'dias_uteis',
  'Outra empresa não altera a regra (RLS)');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b5100000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.regras_empresa), 0, 'Sem 2FA (AAL1) o dono não vê as regras');
reset role;

select ok(pg_get_functiondef('public.meu_ponto(date, date)'::regprocedure) ~ 'devido_min.*compensado_min',
  'Meu ponto entrega as horas devidas e a folga do banco (mesma conta do painel)');

select * from finish();
rollback;
