-- Ponto.IA — Etapa 1: início da apuração, admissão, fim do "misto", recálculo automático e da empresa.
begin;
-- "Hoje" no fuso da empresa: entre 21h e meia-noite o dia em UTC já é outro.
set local timezone = 'America/Sao_Paulo';
select plan(15);
-- O teste não é sobre feriado: sem feriado nacional nos dias usados, o resultado não depende da data em que roda
-- (desfeito no rollback do fim).
delete from public.feriados where empresa_id is null and data between current_date - 45 and current_date + 5;

insert into auth.users (id, email, aud, role) values
  ('b3100000-0000-0000-0000-000000000001', 'dono@e1.local',   'authenticated', 'authenticated'),
  ('b3100000-0000-0000-0000-000000000002', 'gestor@e1.local', 'authenticated', 'authenticated'),
  ('b3100000-0000-0000-0000-000000000003', 'outro@e1.local',  'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('b3110000-0000-0000-0000-000000000001', 'Etapa Um Ltda', '73419026000304'),
  ('b3110000-0000-0000-0000-000000000002', 'Outra E1 Ltda', '73419026000495');
insert into public.filiais (id, empresa_id, nome, fuso) values
  ('b3120000-0000-0000-0000-000000000001', 'b3110000-0000-0000-0000-000000000001', 'Matriz', 'America/Sao_Paulo');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('b3100000-0000-0000-0000-000000000001', 'b3110000-0000-0000-0000-000000000001', 'dono'),
  ('b3100000-0000-0000-0000-000000000002', 'b3110000-0000-0000-0000-000000000001', 'gestor'),
  ('b3100000-0000-0000-0000-000000000003', 'b3110000-0000-0000-0000-000000000002', 'dono');
-- Ana: admitida há muito tempo. Beto: admitido há 3 dias.
insert into public.funcionarios (id, empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado, data_admissao) values
  ('b3130000-0000-0000-0000-000000000001', 'b3110000-0000-0000-0000-000000000001', 'b3120000-0000-0000-0000-000000000001',
   'Ana E1', private.cifrar('52998224725'), private.hmac('52998224725'), '***.982.247-**', current_date - 400),
  ('b3130000-0000-0000-0000-000000000002', 'b3110000-0000-0000-0000-000000000001', 'b3120000-0000-0000-0000-000000000001',
   'Beto E1', private.cifrar('11144477735'), private.hmac('11144477735'), '***.444.777-**', current_date - 3);

-- Batida com a cadeia de hash, como o tablet grava.
create function pg_temp.bater(p_func uuid, p_quando timestamptz) returns void language plpgsql as $$
declare v_nsr bigint; v_ant text; v_hash text; v_emp uuid := 'b3110000-0000-0000-0000-000000000001';
begin
  insert into private.contadores_nsr (empresa_id) values (v_emp) on conflict do nothing;
  select ultimo_nsr + 1, ultimo_hash into v_nsr, v_ant from private.contadores_nsr where empresa_id = v_emp for update;
  v_hash := private.calcular_hash_marcacao(v_nsr, v_emp, p_func, 'entrada', p_quando, v_ant);
  insert into public.marcacoes (empresa_id, filial_id, funcionario_id, nsr, tipo, data_hora, fuso, metodo_identificacao, hash, hash_anterior)
  values (v_emp, 'b3120000-0000-0000-0000-000000000001', p_func, v_nsr, 'entrada', p_quando, 'America/Sao_Paulo', 'pin', v_hash, v_ant);
  update private.contadores_nsr set ultimo_nsr = v_nsr, ultimo_hash = v_hash where empresa_id = v_emp;
end $$;
create function pg_temp.faltas(p_func uuid) returns int language sql as $$
  select count(*)::int from public.apuracao_diaria where funcionario_id = p_func and falta = 'injustificada'
$$;
create function pg_temp.saldo(p_func uuid) returns int language sql as $$
  select coalesce(sum(minutos), 0)::int from public.banco_horas_lancamentos where funcionario_id = p_func
$$;
grant execute on function pg_temp.faltas(uuid), pg_temp.saldo(uuid) to authenticated;

-- Jornada de 8h todos os dias, valendo há 30 dias (cadastrada antes de a empresa usar o ponto).
insert into public.jornadas_funcionario (empresa_id, funcionario_id, vigente_desde, tipo, dias, carga_semanal_min)
select 'b3110000-0000-0000-0000-000000000001', f, current_date - 30, 'personalizada',
       (select jsonb_build_array(d, d, d, d, d, d, d) from (select '{"entrada":"08:00","saida":"16:00"}'::jsonb d) x), 3360
  from unnest(array['b3130000-0000-0000-0000-000000000001', 'b3130000-0000-0000-0000-000000000002']::uuid[]) f;

select is(pg_temp.faltas('b3130000-0000-0000-0000-000000000001'), 0, 'Empresa que ainda não bateu ponto: nenhum dia vira falta');
select is(pg_temp.saldo('b3130000-0000-0000-0000-000000000001'), 0, '... e o banco de horas fica zerado');

-- Primeira batida da empresa, há 5 dias (chegou atrasada do tablet sem internet).
select pg_temp.bater('b3130000-0000-0000-0000-000000000001', ((current_date - 5)::text || ' 08:00:00-03')::timestamptz);
select is((select inicio_apuracao from public.regras_empresa where empresa_id = 'b3110000-0000-0000-0000-000000000001'), current_date - 5,
  'A primeira batida marca o início da apuração');
select ok(exists (select 1 from public.apuracao_diaria where funcionario_id = 'b3130000-0000-0000-0000-000000000001' and data = current_date - 5),
  'Batida de dia que já passou é apurada na hora (sem esperar a madrugada)');

-- Os dias desde o início são apurados (jornada inserida de novo dispara o recálculo dos dois).
insert into public.jornadas_funcionario (empresa_id, funcionario_id, vigente_desde, tipo, dias, carga_semanal_min)
select empresa_id, funcionario_id, vigente_desde, tipo, dias, carga_semanal_min from public.jornadas_funcionario
 where empresa_id = 'b3110000-0000-0000-0000-000000000001';
select is((select min(data) from public.apuracao_diaria where funcionario_id = 'b3130000-0000-0000-0000-000000000001'), current_date - 5,
  'Nada é apurado antes do início');
select is(pg_temp.faltas('b3130000-0000-0000-0000-000000000001'), 4, 'Ana: faltas só nos 4 dias depois da primeira batida');
select is(pg_temp.faltas('b3130000-0000-0000-0000-000000000002'), 3, 'Beto: faltas só desde a admissão (3 dias), não desde o início da empresa');

-- "Misto" não existe mais.
select throws_ok($$ update public.regras_empresa set destino_saldo = 'misto' where empresa_id = 'b3110000-0000-0000-0000-000000000001' $$,
  '23514', null, 'Opção "misto" é recusada');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b3100000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);

-- Dono muda o início para 10 dias atrás: os dias passam a contar na hora.
select lives_ok($$ update public.regras_empresa set inicio_apuracao = current_date - 10 where empresa_id = 'b3110000-0000-0000-0000-000000000001' $$,
  'Dono ajusta o início da apuração');
select is(pg_temp.faltas('b3130000-0000-0000-0000-000000000001'), 9, 'Mudar o início recalcula na hora');

-- Dono passa a pagar as extras: o banco deixa de receber os dias.
select lives_ok($$ update public.regras_empresa set destino_saldo = 'pagar' where empresa_id = 'b3110000-0000-0000-0000-000000000001' $$,
  'Dono troca para pagar na folha');
select is(pg_temp.saldo('b3130000-0000-0000-0000-000000000001'), 0, 'Com "pagar", o saldo do banco volta a zero (estorno registrado)');

select is(public.reapurar_empresa('b3110000-0000-0000-0000-000000000001', current_date - 10, current_date), 20,
  'Dono recalcula a empresa toda (2 funcionários × 10 dias encerrados)');

select set_config('request.jwt.claims', '{"sub":"b3100000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.reapurar_empresa('b3110000-0000-0000-0000-000000000001', current_date - 10, current_date) $$,
  '42501', null, 'Gestor não recalcula a empresa');

select set_config('request.jwt.claims', '{"sub":"b3100000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$ select public.reapurar_empresa('b3110000-0000-0000-0000-000000000001', current_date - 10, current_date) $$,
  '42501', null, 'Dono de outra empresa não recalcula esta');

select * from finish();
rollback;
