-- Ponto.IA — Testes do bloqueio de login e da gestão de sessões.
begin;
select plan(9);

-- Funções de tentativas de login não podem ser chamadas pelo navegador
set local role anon;
select throws_ok($$ select * from public.login_status(repeat('a', 64), '1.1.1.1') $$, '42501', null,
  'Anônimo não consulta status de login');
reset role;
set local role authenticated;
select throws_ok($$ select public.registrar_tentativa_login(repeat('a', 64), '1.1.1.1', false) $$, '42501', null,
  'Usuário logado não registra tentativas');
reset role;

-- Regras de bloqueio (como service_role)
set local role service_role;
select is((select falhas from public.login_status(repeat('b', 64), '2.2.2.2')), 0, 'Sem falhas no início');
select public.registrar_tentativa_login(repeat('b', 64), '2.2.2.2', false) from generate_series(1, 3);
select ok((select exige_captcha and not bloqueado from public.login_status(repeat('b', 64), '2.2.2.2')),
  '3 falhas exigem captcha, sem bloquear');
select public.registrar_tentativa_login(repeat('b', 64), '2.2.2.2', false) from generate_series(1, 2);
select ok((select bloqueado from public.login_status(repeat('b', 64), '2.2.2.2')), '5 falhas bloqueiam a conta');
select ok((select not bloqueado from public.login_status(repeat('c', 64), '3.3.3.3')),
  'Bloqueio de uma conta não afeta outra conta/IP');
select public.registrar_tentativa_login(repeat('b', 64), '2.2.2.2', true);
select is((select falhas from public.login_status(repeat('b', 64), '2.2.2.2')), 0, 'Login certo zera as falhas');
reset role;

-- Sessões: usuário só vê e encerra as próprias
insert into auth.users (id, email, aud, role) values
  ('e0000000-0000-0000-0000-000000000001', 's1@teste.local', 'authenticated', 'authenticated'),
  ('e0000000-0000-0000-0000-000000000002', 's2@teste.local', 'authenticated', 'authenticated');
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('e1000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', now(), now(), 'aal1'),
  ('e1000000-0000-0000-0000-000000000002', 'e0000000-0000-0000-0000-000000000002', now(), now(), 'aal1');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"e0000000-0000-0000-0000-000000000001","role":"authenticated","session_id":"e1000000-0000-0000-0000-000000000001"}', true);
select is((select count(*)::int from public.minhas_sessoes()), 1, 'Usuário vê apenas as próprias sessões');
select ok(not public.encerrar_sessao('e1000000-0000-0000-0000-000000000002'), 'Usuário não encerra sessão de outra pessoa');

select * from finish();
rollback;
