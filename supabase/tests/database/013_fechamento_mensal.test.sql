-- Ponto.IA — Fechamento mensal: trava da competência, versões do PDF e validação pública.
begin;
select plan(25);

create temp table j as select '{"entrada":"08:00","saida_intervalo":"12:00","volta_intervalo":"13:00","saida":"17:00"}'::jsonb as d;
insert into auth.users (id, email, aud, role) values
  ('ad000000-0000-0000-0000-000000000001', 'rh@f.local',     'authenticated', 'authenticated'),
  ('ad000000-0000-0000-0000-000000000002', 'gestor@f.local', 'authenticated', 'authenticated'),
  ('ad000000-0000-0000-0000-000000000003', 'dono@f.local',   'authenticated', 'authenticated'),
  ('ad000000-0000-0000-0000-000000000004', 'outro@f.local',  'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('ad100000-0000-0000-0000-000000000001', 'Fecha Ltda', '98765432000198'),
  ('ad100000-0000-0000-0000-000000000002', 'Outra Ltda', '13579246000101');
-- Apuração vale desde 2020 (os testes usam dias sem batida antes da primeira marcação).
insert into public.regras_empresa (empresa_id, inicio_apuracao) values ('ad100000-0000-0000-0000-000000000001', '2020-01-01'), ('ad100000-0000-0000-0000-000000000002', '2020-01-01');
insert into public.filiais (id, empresa_id, nome) values
  ('ad200000-0000-0000-0000-000000000001', 'ad100000-0000-0000-0000-000000000001', 'Matriz');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('ad000000-0000-0000-0000-000000000001', 'ad100000-0000-0000-0000-000000000001', 'rh'),
  ('ad000000-0000-0000-0000-000000000002', 'ad100000-0000-0000-0000-000000000001', 'gestor'),
  ('ad000000-0000-0000-0000-000000000003', 'ad100000-0000-0000-0000-000000000001', 'dono'),
  ('ad000000-0000-0000-0000-000000000004', 'ad100000-0000-0000-0000-000000000002', 'dono');
insert into public.funcionarios (id, empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado) values
  ('ad300000-0000-0000-0000-000000000001', 'ad100000-0000-0000-0000-000000000001', 'ad200000-0000-0000-0000-000000000001',
   'Func', private.cifrar('52998224725'), private.hmac('52998224725'), '***.982.247-**');
-- Jornada de outubro a novembro/2026 (seg–sex 8h); sem batidas = faltas
insert into public.jornadas_funcionario (empresa_id, funcionario_id, vigente_desde, tipo, dias, carga_semanal_min)
select 'ad100000-0000-0000-0000-000000000001', 'ad300000-0000-0000-0000-000000000001', '2026-11-01', '5x2', jsonb_build_array(d, d, d, d, d, null, null), 2400 from j;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"ad000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);

select throws_ok($$ select public.fechar_mes('ad100000-0000-0000-0000-000000000001', date_trunc('month', current_date)::date) $$,
  'P0001', 'Só é possível fechar um mês que já terminou.', 'Mês em andamento não fecha');
select lives_ok($$ select public.fechar_mes('ad100000-0000-0000-0000-000000000001', '2026-11-15') $$, 'RH fecha novembro/2026');
select is((select competencia || ' ' || status from public.fechamentos_mensais), '2026-11-01 fechado', 'Competência gravada como o 1º dia do mês');
select ok((select count(*) from public.apuracao_diaria where funcionario_id = 'ad300000-0000-0000-0000-000000000001' and data between '2026-11-01' and '2026-11-30') = 30,
  'Fechar recalcula todos os dias do mês');
select throws_ok($$ select public.fechar_mes('ad100000-0000-0000-0000-000000000001', '2026-11-01') $$, 'P0001', 'Este mês já está fechado.', 'Não fecha duas vezes');

-- Travas
select throws_ok($$ select public.registrar_tratamento('ad300000-0000-0000-0000-000000000001', 'atestado', '2026-11-30', '2026-12-01', true) $$,
  'P0001', null, 'Atestado que toca o mês fechado é recusado');
select throws_ok($$ insert into public.feriados (empresa_id, data, descricao) values ('ad100000-0000-0000-0000-000000000001', '2026-11-25', 'Tarde demais') $$,
  'P0001', null, 'Feriado em mês fechado é recusado');
select throws_ok($$ select public.lancar_banco_horas('ad300000-0000-0000-0000-000000000001', '2026-11-30', 60, 'ajuste', 'ate_15_12_2026', 'Ajuste dentro do mês fechado') $$,
  'P0001', null, 'Lançamento no banco em mês fechado é recusado');
select lives_ok($$ select public.lancar_banco_horas('ad300000-0000-0000-0000-000000000001', '2026-12-01', 60, 'ajuste', 'ate_15_12_2026', 'Correção de novembro no mês seguinte') $$,
  'Correção entra como ajuste no mês seguinte');
select throws_ok($$ select public.definir_jornada('ad300000-0000-0000-0000-000000000001', '2026-11-20', '5x2',
  '[{"entrada":"08:00","saida":"12:00"},null,null,null,null,null,null]', 240) $$, 'P0001', null, 'Jornada que começa em mês fechado é recusada');

reset role;
create temp table antes as select count(*) as n from public.banco_horas_lancamentos where funcionario_id = 'ad300000-0000-0000-0000-000000000001';
select ok(not private.apurar_funcionario_dia('ad300000-0000-0000-0000-000000000001', '2026-11-10'), 'Apuração não mexe em dia de mês fechado');
select is((select count(*) from public.banco_horas_lancamentos where funcionario_id = 'ad300000-0000-0000-0000-000000000001'), (select n from antes), 'Extrato do mês fechado não muda');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"ad000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);

-- Documento e validação pública
select is(public.registrar_documento_fechamento((select id from public.fechamentos_mensais), repeat('a', 32), repeat('f', 64),
  'ad100000-0000-0000-0000-000000000001/2026-11/v1.pdf', 'ad100000-0000-0000-0000-000000000001/2026-11/v1.csv'), 1, 'Primeiro PDF é a versão 1');
select throws_ok($$ select public.registrar_documento_fechamento((select id from public.fechamentos_mensais), repeat('b', 32), repeat('f', 64), 'ad100000-0000-0000-0000-000000000002/x.pdf', null) $$,
  'P0001', 'Arquivo inválido.', 'Arquivo de outra empresa é recusado');
select throws_ok($$ update public.fechamentos_documentos set codigo = repeat('c', 32) $$, '42501', null, 'Documento registrado não pode ser alterado');
set local role anon;
select is((select situacao || ' ' || versao from public.fechamento_por_codigo(repeat('a', 32))), 'valido 1', 'Validação pública: documento válido');
select is((select count(*)::int from public.fechamento_por_codigo('nao-e-codigo')), 0, 'Código fora do formato não encontra nada');
set local role authenticated;

-- Reabertura
select throws_ok($$ select public.reabrir_mes('ad100000-0000-0000-0000-000000000001', '2026-11-01', 'RH tentando reabrir') $$, '42501', null, 'RH não reabre o mês');
select set_config('request.jwt.claims', '{"sub":"ad000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$ select public.reabrir_mes('ad100000-0000-0000-0000-000000000001', '2026-11-01', 'curto') $$, 'P0001', null, 'Reabrir exige motivo');
select lives_ok($$ select public.reabrir_mes('ad100000-0000-0000-0000-000000000001', '2026-11-01', 'Atestado entregue com atraso') $$, 'Dono reabre com motivo');
select is((select situacao from public.fechamento_por_codigo(repeat('a', 32))), 'reaberto', 'PDF antigo aparece como "mês reaberto"');
select lives_ok($$ select public.registrar_tratamento('ad300000-0000-0000-0000-000000000001', 'atestado', '2026-11-30', '2026-11-30', true) $$, 'Com o mês reaberto, o atestado entra');
select lives_ok($$ select public.fechar_mes('ad100000-0000-0000-0000-000000000001', '2026-11-01');
                   select public.registrar_documento_fechamento((select id from public.fechamentos_mensais), repeat('d', 32), repeat('e', 64), 'ad100000-0000-0000-0000-000000000001/2026-11/v2.pdf', null) $$,
  'Fecha de novo e gera a versão 2');
select is((select situacao from public.fechamento_por_codigo(repeat('a', 32))) || ' / ' || (select situacao from public.fechamento_por_codigo(repeat('d', 32))),
  'substituido / valido', 'Versão 1 substituída, versão 2 válida');

select set_config('request.jwt.claims', '{"sub":"ad000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.fechamentos_mensais) + (select count(*)::int from public.fechamentos_documentos), 0, 'Gestor não vê fechamentos');

select * from finish();
rollback;
