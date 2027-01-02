-- Ponto.IA — Etapa 2: tratamento de batidas (incluir esquecida, desconsiderar errada, pedido pelo Meu ponto).
begin;
-- "Hoje" no fuso da empresa: entre 21h e meia-noite o dia em UTC já é outro.
set local timezone = 'America/Sao_Paulo';
select plan(22);
-- O teste não é sobre feriado: sem feriado nacional nos dias usados, o resultado não depende da data em que roda
-- (desfeito no rollback do fim).
delete from public.feriados where empresa_id is null and data between current_date - 45 and current_date + 5;

insert into auth.users (id, email, aud, role) values
  ('b4100000-0000-0000-0000-000000000001', 'rh@aj.local',     'authenticated', 'authenticated'),
  ('b4100000-0000-0000-0000-000000000002', 'gestor@aj.local', 'authenticated', 'authenticated'),
  ('b4100000-0000-0000-0000-000000000003', 'outro@aj.local',  'authenticated', 'authenticated'),
  ('b4100000-0000-0000-0000-000000000004', 'f@aj.invalid',    'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('b4110000-0000-0000-0000-000000000001', 'Ajuste Ltda', '73419026000142'),
  ('b4110000-0000-0000-0000-000000000002', 'Outra Aj Ltda', '73419026000223');
insert into public.regras_empresa (empresa_id, inicio_apuracao) values ('b4110000-0000-0000-0000-000000000001', '2020-01-01');
insert into public.filiais (id, empresa_id, nome, fuso) values
  ('b4120000-0000-0000-0000-000000000001', 'b4110000-0000-0000-0000-000000000001', 'Matriz', 'America/Sao_Paulo');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('b4100000-0000-0000-0000-000000000001', 'b4110000-0000-0000-0000-000000000001', 'rh'),
  ('b4100000-0000-0000-0000-000000000003', 'b4110000-0000-0000-0000-000000000002', 'dono');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil, filiais_permitidas) values
  ('b4100000-0000-0000-0000-000000000002', 'b4110000-0000-0000-0000-000000000001', 'gestor', array['b4120000-0000-0000-0000-000000000001']::uuid[]);
insert into public.funcionarios (id, empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado) values
  ('b4130000-0000-0000-0000-000000000001', 'b4110000-0000-0000-0000-000000000001', 'b4120000-0000-0000-0000-000000000001',
   'Func Aj', private.cifrar('52998224725'), private.hmac('52998224725'), '***.982.247-**');
insert into public.portal_acessos (funcionario_id, empresa_id, usuario_id) values
  ('b4130000-0000-0000-0000-000000000001', 'b4110000-0000-0000-0000-000000000001', 'b4100000-0000-0000-0000-000000000004');
insert into public.jornadas_funcionario (empresa_id, funcionario_id, vigente_desde, tipo, dias, carga_semanal_min)
values ('b4110000-0000-0000-0000-000000000001', 'b4130000-0000-0000-0000-000000000001', current_date - 30, 'personalizada',
  (select jsonb_build_array(d, d, d, d, d, d, d) from (select '{"entrada":"08:00","saida_intervalo":"12:00","volta_intervalo":"13:00","saida":"17:00"}'::jsonb d) x), 3360);

create function pg_temp.bater(p_quando timestamptz, p_tipo public.tipo_marcacao) returns uuid language plpgsql as $$
declare v_nsr bigint; v_ant text; v_hash text; v_id uuid; v_emp uuid := 'b4110000-0000-0000-0000-000000000001'; v_f uuid := 'b4130000-0000-0000-0000-000000000001';
begin
  insert into private.contadores_nsr (empresa_id) values (v_emp) on conflict do nothing;
  select ultimo_nsr + 1, ultimo_hash into v_nsr, v_ant from private.contadores_nsr where empresa_id = v_emp for update;
  v_hash := private.calcular_hash_marcacao(v_nsr, v_emp, v_f, p_tipo, p_quando, v_ant);
  insert into public.marcacoes (empresa_id, filial_id, funcionario_id, nsr, tipo, data_hora, fuso, metodo_identificacao, hash, hash_anterior)
  values (v_emp, 'b4120000-0000-0000-0000-000000000001', v_f, v_nsr, p_tipo, p_quando, 'America/Sao_Paulo', 'pin', v_hash, v_ant) returning id into v_id;
  update private.contadores_nsr set ultimo_nsr = v_nsr, ultimo_hash = v_hash where empresa_id = v_emp;
  return v_id;
end $$;
create function pg_temp.h(p_dias int, p_hora text) returns timestamptz language sql as $$ select ((current_date - p_dias)::text || ' ' || p_hora || ':00-03')::timestamptz $$;
create function pg_temp.situacao(p_dias int) returns text language sql as $$
  select situacao || ' ' || trabalhado_min from public.apuracao_diaria where funcionario_id = 'b4130000-0000-0000-0000-000000000001' and data = current_date - p_dias
$$;
grant execute on function pg_temp.h(int, text), pg_temp.situacao(int) to authenticated;

-- Dia de ontem: esqueceu a volta do almoço (3 batidas). Anteontem: bateu a entrada duas vezes.
select pg_temp.bater(pg_temp.h(1, '08:00'), 'entrada');
select pg_temp.bater(pg_temp.h(1, '12:00'), 'saida_almoco');
select pg_temp.bater(pg_temp.h(1, '17:00'), 'saida');
select pg_temp.bater(pg_temp.h(2, '08:00'), 'entrada');
create temp table dup as select pg_temp.bater(pg_temp.h(2, '08:03'), 'saida_almoco') as id;
grant select on dup to authenticated;
select pg_temp.bater(pg_temp.h(2, '12:00'), 'saida_almoco');
select pg_temp.bater(pg_temp.h(2, '13:00'), 'volta_almoco');
select pg_temp.bater(pg_temp.h(2, '17:00'), 'saida');

select is(pg_temp.situacao(1), 'incompleto 240', 'Batida esquecida: dia incompleto');

set local role authenticated;
-- Gestor pede (fica pendente, não muda o cálculo).
select set_config('request.jwt.claims', '{"sub":"b4100000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
create temp table pedido_gestor as select public.ajustar_marcacao('b4130000-0000-0000-0000-000000000001', 'incluir', null, pg_temp.h(1, '13:00'), 'volta_almoco', 'Esqueceu de bater a volta do almoço') as id;
select is((select status from public.marcacoes_ajustes_situacao), 'pendente', 'Gestor lança: fica pendente');
select is(pg_temp.situacao(1), 'incompleto 240', 'Pendente não muda o cálculo');
select throws_ok($$ select public.decidir_ajuste((select id from pedido_gestor), 'aprovado') $$, '42501', null, 'Gestor não aprova');

-- RH aprova: dia completo, 8h.
select set_config('request.jwt.claims', '{"sub":"b4100000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select lives_ok($$ select public.decidir_ajuste((select id from pedido_gestor), 'aprovado') $$, 'RH aprova a inclusão');
select is(pg_temp.situacao(1), 'normal 480', 'Batida incluída conta: dia normal com 8h');
select is((select count(*)::int from public.marcacoes where funcionario_id = 'b4130000-0000-0000-0000-000000000001'), 8,
  'A batida original não muda: a incluída fica à parte (sem NSR)');

-- RH desconsidera a batida duplicada de anteontem (já aprovado).
select matches(pg_temp.situacao(2), '^incompleto', 'Batida duplicada: 5 batidas, dia incompleto');
select lives_ok($$ select public.ajustar_marcacao('b4130000-0000-0000-0000-000000000001', 'desconsiderar', (select id from dup), null, null, 'Bateu a entrada duas vezes por engano') $$,
  'RH desconsidera a batida duplicada');
select is(pg_temp.situacao(2), 'normal 480', 'Sem a duplicada: dia normal');
select throws_ok($$ select public.ajustar_marcacao('b4130000-0000-0000-0000-000000000001', 'desconsiderar', (select id from dup), null, null, 'De novo a mesma batida errada') $$,
  'P0001', 'Essa batida já tem uma correção pedida ou aprovada.', 'Não desconsidera a mesma batida duas vezes');
select throws_ok($$ select public.ajustar_marcacao('b4130000-0000-0000-0000-000000000001', 'incluir', null, pg_temp.h(1, '13:00'), 'volta_almoco', 'Mesma batida incluída de novo') $$,
  'P0001', 'Já existe uma batida nesse horário.', 'Não inclui batida repetida no mesmo horário');
select throws_ok($$ select public.ajustar_marcacao('b4130000-0000-0000-0000-000000000001', 'incluir', null, now() + interval '2 hours', 'saida', 'Saída que ainda não aconteceu') $$,
  'P0001', 'Não dá para incluir batida no futuro.', 'Não inclui batida no futuro');
select throws_ok($$ select public.ajustar_marcacao('b4130000-0000-0000-0000-000000000001', 'incluir', null, pg_temp.h(3, '08:00'), 'entrada', 'curto') $$,
  'P0001', 'Explique o motivo (mínimo de 10 letras).', 'Motivo é obrigatório');
select throws_ok($$ update public.marcacoes_ajustes set motivo = 'alterado depois' $$, '42501', null, 'Correção não pode ser alterada (histórico)');

-- Cancelar desfaz.
select lives_ok($$ select public.decidir_ajuste((select id from pedido_gestor), 'cancelado', 'Lançado no dia errado') $$, 'RH cancela a inclusão');
select is(pg_temp.situacao(1), 'incompleto 240', 'Cancelar desfaz o cálculo');

-- Funcionário pede pelo Meu ponto.
select set_config('request.jwt.claims', '{"sub":"b4100000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$ select public.solicitar_ajuste('incluir', null, pg_temp.h(1, '13:05'), 'volta_almoco', 'Voltei do almoço e esqueci de bater') $$,
  'Funcionário pede a inclusão pelo Meu ponto');
select is((select string_agg(status || '/' || origem, ',' order by criado_em, status) from public.meus_ajustes(current_date - 5, current_date)), 'aprovado/painel,cancelado/painel,pendente/funcionario',
  'Funcionário vê as correções do período: as do RH e o próprio pedido');
select throws_ok($$ select public.solicitar_ajuste('incluir', null, pg_temp.h(40, '08:00'), 'entrada', 'Faz tempo que esqueci essa batida') $$,
  'P0001', 'Só dá para corrigir os últimos 30 dias.', 'Pedido do funcionário só até 30 dias para trás');
select throws_ok($$ select public.solicitar_ajuste('desconsiderar', 987654321, null, null, 'Essa batida não é minha de jeito nenhum') $$,
  'P0001', 'Batida não encontrada.', 'Funcionário só desconsidera batida dele (pelo NSR)');

select set_config('request.jwt.claims', '{"sub":"b4100000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.marcacoes_ajustes), 0, 'Outra empresa não vê as correções');

select * from finish();
rollback;
