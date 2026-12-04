-- Ponto.IA — Folga compensatória na mesma semana: repouso trabalhado sem dobra.
begin;
select plan(9);

create temp table j as select '{"entrada":"08:00","saida_intervalo":"12:00","volta_intervalo":"13:00","saida":"17:00"}'::jsonb as d;
insert into auth.users (id, email, aud, role) values ('b0000000-0000-0000-0000-000000000001', 'rh@k.local', 'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values ('b0100000-0000-0000-0000-000000000001', 'Compensa Ltda', '98765432000198');
-- Apuração vale desde 2020 (os testes usam dias sem batida antes da primeira marcação).
insert into public.regras_empresa (empresa_id, inicio_apuracao) values ('b0100000-0000-0000-0000-000000000001', '2020-01-01');
insert into public.filiais (id, empresa_id, nome, fuso) values ('b0200000-0000-0000-0000-000000000001', 'b0100000-0000-0000-0000-000000000001', 'Matriz', 'America/Sao_Paulo');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values ('b0000000-0000-0000-0000-000000000001', 'b0100000-0000-0000-0000-000000000001', 'rh');
insert into public.funcionarios (id, empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado) values
  ('b0300000-0000-0000-0000-000000000001', 'b0100000-0000-0000-0000-000000000001', 'b0200000-0000-0000-0000-000000000001',
   'Func', private.cifrar('52998224725'), private.hmac('52998224725'), '***.982.247-**');
-- Trabalhou no domingo 22/11 (dia de repouso na jornada seg–sex), das 08:00 às 17:00 com 1h de almoço
do $$
declare t timestamptz; v_nsr bigint; v_ant text; v_hash text; i int := 0; h text;
  tipos public.tipo_marcacao[] := array['entrada','saida_almoco','volta_almoco','saida'];
begin
  insert into private.contadores_nsr (empresa_id) values ('b0100000-0000-0000-0000-000000000001') on conflict do nothing;
  foreach h in array array['2026-11-22 08:02','2026-11-22 12:00','2026-11-22 13:00','2026-11-22 17:01'] loop
    i := i + 1; t := (h || ':00-03')::timestamptz;
    select ultimo_nsr + 1, ultimo_hash into v_nsr, v_ant from private.contadores_nsr where empresa_id = 'b0100000-0000-0000-0000-000000000001' for update;
    v_hash := private.calcular_hash_marcacao(v_nsr, 'b0100000-0000-0000-0000-000000000001', 'b0300000-0000-0000-0000-000000000001', tipos[i], t, v_ant);
    insert into public.marcacoes (empresa_id, filial_id, funcionario_id, nsr, tipo, data_hora, fuso, metodo_identificacao, hash, hash_anterior)
    values ('b0100000-0000-0000-0000-000000000001', 'b0200000-0000-0000-0000-000000000001', 'b0300000-0000-0000-0000-000000000001', v_nsr, tipos[i], t, 'America/Sao_Paulo', 'pin', v_hash, v_ant);
    update private.contadores_nsr set ultimo_nsr = v_nsr, ultimo_hash = v_hash where empresa_id = 'b0100000-0000-0000-0000-000000000001';
  end loop;
end $$;
insert into public.jornadas_funcionario (empresa_id, funcionario_id, vigente_desde, tipo, dias, carga_semanal_min)
select 'b0100000-0000-0000-0000-000000000001', 'b0300000-0000-0000-0000-000000000001', '2026-11-16', '5x2', jsonb_build_array(d, d, d, d, d, null, null), 2400 from j;

select is((select extra_repouso_min || ' ' || situacao from public.apuracao_diaria where funcionario_id = 'b0300000-0000-0000-0000-000000000001' and data = '2026-11-22'),
  '479 repouso', 'Sem compensação: domingo trabalhado é extra em repouso (dobro)');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select lives_ok($$ insert into public.escala_folgas (empresa_id, funcionario_id, data, compensa_data, criado_por)
  values ('b0100000-0000-0000-0000-000000000001', 'b0300000-0000-0000-0000-000000000001', '2026-11-18', '2026-11-22', auth.uid()) $$,
  'RH dá folga na quarta 18/11 compensando o domingo 22/11 (mesma semana)');
select is((select situacao || ' ' || extra_repouso_min || ' ' || saldo_min || ' ' || tolerancia_aplicada from public.apuracao_diaria where funcionario_id = 'b0300000-0000-0000-0000-000000000001' and data = '2026-11-22'),
  'normal 0 0 true', 'Domingo compensado vale como dia normal: sem dobra, saldo 0 (tolerância com o horário da quarta)');
select is((select situacao || ' ' || falta from public.apuracao_diaria where funcionario_id = 'b0300000-0000-0000-0000-000000000001' and data = '2026-11-18'),
  'repouso nao', 'A quarta da folga compensatória não é falta');
select is((select coalesce(sum(minutos), 0)::int from public.banco_horas_lancamentos where funcionario_id = 'b0300000-0000-0000-0000-000000000001' and data in ('2026-11-18', '2026-11-22')), 0,
  'Banco de horas da semana zera (sem crédito em dobro nem falta)');
select throws_ok($$ insert into public.escala_folgas (empresa_id, funcionario_id, data, compensa_data, criado_por)
  values ('b0100000-0000-0000-0000-000000000001', 'b0300000-0000-0000-0000-000000000001', '2026-11-24', '2026-11-22', auth.uid()) $$,
  '23514', null, 'Compensação em outra semana é recusada');
select throws_ok($$ insert into public.escala_folgas (empresa_id, funcionario_id, data, compensa_data, criado_por)
  values ('b0100000-0000-0000-0000-000000000001', 'b0300000-0000-0000-0000-000000000001', '2026-11-19', '2026-11-22', auth.uid()) $$,
  '23505', null, 'O mesmo domingo não é compensado duas vezes');
select lives_ok($$ delete from public.escala_folgas where data = '2026-11-18' $$, 'RH desfaz a compensação');
select is((select extra_repouso_min || ' ' || situacao from public.apuracao_diaria where funcionario_id = 'b0300000-0000-0000-0000-000000000001' and data = '2026-11-22'),
  '479 repouso', 'Sem a compensação, o domingo volta a ser extra em repouso');

select * from finish();
rollback;
