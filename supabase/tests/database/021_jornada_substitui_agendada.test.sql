-- Ponto.IA — Jornada salva "a partir de" uma data substitui as jornadas agendadas para depois.
begin;
select plan(8);

insert into auth.users (id, email, aud, role) values
  ('b2100000-0000-0000-0000-000000000001', 'rh@subst.local',    'authenticated', 'authenticated'),
  ('b2100000-0000-0000-0000-000000000002', 'outro@subst.local', 'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('b2110000-0000-0000-0000-000000000001', 'Substitui Ltda', '73419026000142'),
  ('b2110000-0000-0000-0000-000000000002', 'Outra Subst Ltda', '73419026000223');
insert into public.filiais (id, empresa_id, nome) values
  ('b2120000-0000-0000-0000-000000000001', 'b2110000-0000-0000-0000-000000000001', 'Matriz');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('b2100000-0000-0000-0000-000000000001', 'b2110000-0000-0000-0000-000000000001', 'rh'),
  ('b2100000-0000-0000-0000-000000000002', 'b2110000-0000-0000-0000-000000000002', 'dono');
insert into public.funcionarios (id, empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado) values
  ('b2130000-0000-0000-0000-000000000001', 'b2110000-0000-0000-0000-000000000001', 'b2120000-0000-0000-0000-000000000001',
   'Func Subst', private.cifrar('52998224725'), private.hmac('52998224725'), '***.982.247-**');

-- Jornada antiga, salva há uma hora, agendada para 16/12 (8h às 17h, sábado e domingo de folga).
insert into public.jornadas_funcionario (empresa_id, funcionario_id, vigente_desde, tipo, dias, carga_semanal_min, criado_em)
values ('b2110000-0000-0000-0000-000000000001', 'b2130000-0000-0000-0000-000000000001', current_date + 12, '5x2',
  '[{"entrada":"08:00","saida":"17:00"},{"entrada":"08:00","saida":"17:00"},{"entrada":"08:00","saida":"17:00"},{"entrada":"08:00","saida":"17:00"},{"entrada":"08:00","saida":"17:00"},null,null]',
  2700, now() - interval '1 hour');

-- Jornada em vigor numa data, do mesmo jeito que o cálculo do ponto escolhe.
create function pg_temp.entrada_em(p_data date, p_dia int) returns text language sql as $$
  select coalesce(dias->p_dia->>'entrada', 'folga') from public.jornadas_funcionario
   where funcionario_id = 'b2130000-0000-0000-0000-000000000001' and vigente_desde <= p_data
   order by vigente_desde desc, criado_em desc limit 1
$$;
grant execute on function pg_temp.entrada_em(date, int) to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b2100000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);

-- RH corrige para valer desde hoje: entrada 09:00 e folga também na sexta.
select lives_ok($$ select public.definir_jornada('b2130000-0000-0000-0000-000000000001', current_date, '5x2',
  '[{"entrada":"09:00","saida":"18:00"},{"entrada":"09:00","saida":"18:00"},{"entrada":"09:00","saida":"18:00"},{"entrada":"09:00","saida":"18:00"},null,null,null]',
  2160) $$, 'RH salva a jornada corrigida valendo desde hoje');

select is(pg_temp.entrada_em(current_date, 0), '09:00', 'Hoje já vale a jornada nova');
select is(pg_temp.entrada_em(current_date + 12, 0), '09:00', 'Na data que estava agendada continua valendo a nova (não volta a antiga)');
select is(pg_temp.entrada_em(current_date + 40, 4), 'folga', 'Dia marcado como folga continua folga depois da data agendada');
select is((select count(*)::int from public.jornadas_funcionario where observacao like 'Substitui a jornada que estava agendada%'), 1,
  'Histórico registra a substituição da jornada agendada');
select is((select count(*)::int from public.jornadas_funcionario), 3, 'Nada foi apagado: o histórico guarda as três versões');

-- Salvar de novo com data futura não mexe no que vale antes dela.
select lives_ok($$ select public.definir_jornada('b2130000-0000-0000-0000-000000000001', current_date + 60, '5x2',
  '[{"entrada":"07:00","saida":"16:00"},{"entrada":"07:00","saida":"16:00"},{"entrada":"07:00","saida":"16:00"},{"entrada":"07:00","saida":"16:00"},{"entrada":"07:00","saida":"16:00"},null,null]',
  2700) $$, 'Agendar uma jornada futura continua possível');

select set_config('request.jwt.claims', '{"sub":"b2100000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.jornadas_funcionario), 0, 'Outra empresa não vê as jornadas');

select * from finish();
rollback;
