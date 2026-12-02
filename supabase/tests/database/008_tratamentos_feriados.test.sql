-- Ponto.IA — Testes de feriados, tratamentos (atestados/abonos) e horário da filial.
begin;
select plan(30);

insert into auth.users (id, email, aud, role) values
  ('a8000000-0000-0000-0000-000000000001', 'rh@t.local',     'authenticated', 'authenticated'),
  ('a8000000-0000-0000-0000-000000000002', 'gestor@t.local', 'authenticated', 'authenticated'),
  ('a8000000-0000-0000-0000-000000000003', 'dono@t.local',   'authenticated', 'authenticated'),
  ('a8000000-0000-0000-0000-000000000004', 'outro@t.local',  'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('a8100000-0000-0000-0000-000000000001', 'Tratamentos Ltda', '98765432000198'),
  ('a8100000-0000-0000-0000-000000000002', 'Outra Ltda', '13579246000101');
insert into public.filiais (id, empresa_id, nome) values
  ('a8200000-0000-0000-0000-000000000001', 'a8100000-0000-0000-0000-000000000001', 'Matriz'),
  ('a8200000-0000-0000-0000-000000000002', 'a8100000-0000-0000-0000-000000000002', 'Outra Matriz');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('a8000000-0000-0000-0000-000000000001', 'a8100000-0000-0000-0000-000000000001', 'rh'),
  ('a8000000-0000-0000-0000-000000000002', 'a8100000-0000-0000-0000-000000000001', 'gestor'),
  ('a8000000-0000-0000-0000-000000000003', 'a8100000-0000-0000-0000-000000000001', 'dono'),
  ('a8000000-0000-0000-0000-000000000004', 'a8100000-0000-0000-0000-000000000002', 'dono');
insert into public.funcionarios (id, empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado) values
  ('a8300000-0000-0000-0000-000000000001', 'a8100000-0000-0000-0000-000000000001', 'a8200000-0000-0000-0000-000000000001',
   'Func', private.cifrar('52998224725'), private.hmac('52998224725'), '***.982.247-**');

-- Base nacional
select is(private.pascoa(2026), date '2026-04-05', 'Páscoa de 2026 em 05/04');
select is((select count(*)::int from public.feriados where empresa_id is null and data between '2026-01-01' and '2026-12-31' and tipo = 'feriado'), 10,
  '10 feriados nacionais em 2026 (incluindo Consciência Negra)');
select is((select tipo from public.feriados where empresa_id is null and data = '2026-06-04'), 'facultativo', 'Corpus Christi é ponto facultativo');

set local role authenticated;

-- RH (2FA)
select set_config('request.jwt.claims', '{"sub":"a8000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select ok((select count(*) from public.feriados where empresa_id is null) > 100, 'RH vê os feriados nacionais');
select lives_ok($$ insert into public.feriados (empresa_id, data, descricao) values ('a8100000-0000-0000-0000-000000000001', '2026-03-19', 'São José') $$,
  'RH cadastra feriado local da empresa');
select lives_ok($$ insert into public.feriados (empresa_id, filial_id, data, descricao) values ('a8100000-0000-0000-0000-000000000001', 'a8200000-0000-0000-0000-000000000001', '2026-08-15', 'Padroeira') $$,
  'RH cadastra feriado de uma filial');
select throws_ok($$ insert into public.feriados (empresa_id, data, descricao) values ('a8100000-0000-0000-0000-000000000001', '2026-03-19', 'Repetido') $$,
  '23505', null, 'Mesmo feriado duas vezes é recusado');
select throws_ok($$ insert into public.feriados (empresa_id, data, descricao) values (null, '2026-07-01', 'Falso nacional') $$,
  '42501', null, 'Ninguém cria feriado nacional pelo painel');
select throws_ok($$ insert into public.feriados (empresa_id, data, descricao) values ('a8100000-0000-0000-0000-000000000002', '2026-07-01', 'Na outra') $$,
  '42501', null, 'RH não cadastra feriado em outra empresa');
select throws_ok($$ insert into public.feriados (empresa_id, filial_id, data, descricao) values ('a8100000-0000-0000-0000-000000000001', 'a8200000-0000-0000-0000-000000000002', '2026-07-01', 'Filial alheia') $$,
  '23503', null, 'Filial de outra empresa é recusada');
delete from public.feriados where empresa_id is null and data = '2026-12-25';
select is((select count(*)::int from public.feriados where empresa_id is null and data = '2026-12-25'), 1, 'Feriado nacional não pode ser apagado');

-- Tratamentos lançados pelo RH já ficam aprovados
select lives_ok($$ select public.registrar_tratamento('a8300000-0000-0000-0000-000000000001', 'atestado', '2026-11-26', '2026-11-27', true, null, 'Atestado médico',
  'a8100000-0000-0000-0000-000000000001/a8300000-0000-0000-0000-000000000001/x.jpg') $$, 'RH lança atestado de 2 dias com anexo');
select is((select status from public.tratamentos_situacao where tipo = 'atestado'), 'aprovado', 'Lançado pelo RH: aprovado na hora');
select throws_ok($$ select public.registrar_tratamento('a8300000-0000-0000-0000-000000000001', 'atestado', '2026-11-26', '2026-11-26', true, null, null,
  'a8100000-0000-0000-0000-000000000002/a8300000-0000-0000-0000-000000000001/x.jpg') $$, 'P0001', null, 'Anexo de outra empresa é recusado');
select throws_ok($$ select public.registrar_tratamento('a8300000-0000-0000-0000-000000000001', 'declaracao', '2026-11-26', '2026-11-27', false, 120) $$,
  '23514', null, 'Horas parciais só valem para um dia');
select throws_ok($$ update public.tratamentos set motivo = 'outro' $$, '42501', null, 'Tratamento não pode ser alterado');
select throws_ok($$ select public.decidir_tratamento((select id from public.tratamentos where tipo = 'atestado'), 'recusado') $$,
  'P0001', null, 'Lançamento já decidido não é decidido de novo');

-- Gestor lança: fica pendente e não decide
select set_config('request.jwt.claims', '{"sub":"a8000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$ select public.registrar_tratamento('a8300000-0000-0000-0000-000000000001', 'declaracao', '2026-11-30', '2026-11-30', false, 120, 'Consulta') $$,
  'Gestor lança declaração de 2h');
select is((select status from public.tratamentos_situacao where tipo = 'declaracao'), 'pendente', 'Lançado pelo gestor: pendente');
select throws_ok($$ select public.decidir_tratamento((select id from public.tratamentos where tipo = 'declaracao'), 'aprovado') $$,
  '42501', null, 'Gestor não aprova');
select throws_ok($$ insert into public.feriados (empresa_id, data, descricao) values ('a8100000-0000-0000-0000-000000000001', '2026-07-02', 'Gestor') $$,
  '42501', null, 'Gestor não cadastra feriado');

-- RH sem 2FA não lança
select set_config('request.jwt.claims', '{"sub":"a8000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.registrar_tratamento('a8300000-0000-0000-0000-000000000001', 'abono', '2026-11-30', '2026-11-30', true) $$,
  '42501', null, 'RH sem 2FA não lança');

-- Dono aprova e cancela
select set_config('request.jwt.claims', '{"sub":"a8000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select lives_ok($$ select public.decidir_tratamento((select id from public.tratamentos where tipo = 'declaracao'), 'aprovado', 'Ok') $$, 'Dono aprova a declaração');
select is((select status from public.tratamentos_situacao where tipo = 'declaracao'), 'aprovado', 'Situação passa a aprovado');
select lives_ok($$ select public.decidir_tratamento((select id from public.tratamentos where tipo = 'atestado'), 'cancelado', 'Lançado errado') $$, 'Dono cancela o atestado');
select throws_ok($$ update public.tratamentos_decisoes set status = 'aprovado' $$, '42501', null, 'Decisões não podem ser alteradas');

-- Horário de funcionamento
select lives_ok($$ update public.filiais set horario_funcionamento =
  '[{"abre":"06:00","fecha":"20:00"},{"abre":"06:00","fecha":"20:00"},{"abre":"06:00","fecha":"20:00"},{"abre":"06:00","fecha":"20:00"},{"abre":"06:00","fecha":"20:00"},{"abre":"06:00","fecha":"13:00"},null]'
  where id = 'a8200000-0000-0000-0000-000000000001' $$, 'Dono grava o horário de funcionamento');
select throws_ok($$ update public.filiais set horario_funcionamento = '[{"abre":"6h","fecha":"20:00"},null,null,null,null,null,null]'
  where id = 'a8200000-0000-0000-0000-000000000001' $$, '23514', null, 'Horário fora do formato é recusado');

-- Outra empresa não vê nada
select set_config('request.jwt.claims', '{"sub":"a8000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.tratamentos_situacao) + (select count(*)::int from public.tratamentos_decisoes), 0, 'Outra empresa não vê os tratamentos');
select is((select count(*)::int from public.feriados where empresa_id is not null), 0, 'Outra empresa não vê os feriados locais');

select * from finish();
rollback;
