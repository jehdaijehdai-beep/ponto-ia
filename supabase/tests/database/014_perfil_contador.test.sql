-- Ponto.IA — Perfil contador: somente leitura, com 2FA, sem fotos e sem notificações.
begin;
select plan(27);

insert into auth.users (id, email, aud, role) values
  ('ae000000-0000-0000-0000-000000000001', 'contador@c.local', 'authenticated', 'authenticated'),
  ('ae000000-0000-0000-0000-000000000003', 'dono@c.local',     'authenticated', 'authenticated');
insert into public.empresas (id, razao_social, cnpj) values
  ('ae100000-0000-0000-0000-000000000001', 'Cliente Ltda', '98765432000198'),
  ('ae100000-0000-0000-0000-000000000002', 'Outra Ltda', '13579246000101');
insert into public.filiais (id, empresa_id, nome) values
  ('ae200000-0000-0000-0000-000000000001', 'ae100000-0000-0000-0000-000000000001', 'Matriz'),
  ('ae200000-0000-0000-0000-000000000002', 'ae100000-0000-0000-0000-000000000002', 'Outra');
insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values
  ('ae000000-0000-0000-0000-000000000001', 'ae100000-0000-0000-0000-000000000001', 'contador'),
  ('ae000000-0000-0000-0000-000000000003', 'ae100000-0000-0000-0000-000000000001', 'dono');
insert into public.funcionarios (id, empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado, consentimento_imagem_em) values
  ('ae300000-0000-0000-0000-000000000001', 'ae100000-0000-0000-0000-000000000001', 'ae200000-0000-0000-0000-000000000001',
   'Func', private.cifrar('52998224725'), private.hmac('52998224725'), '***.982.247-**', now()),
  ('ae300000-0000-0000-0000-000000000002', 'ae100000-0000-0000-0000-000000000002', 'ae200000-0000-0000-0000-000000000002',
   'Alheio', private.cifrar('11144477735'), private.hmac('11144477735'), '***.444.777-**', null);
insert into public.funcionarios_remuneracao (empresa_id, funcionario_id, vigente_desde, salario_mensal) values
  ('ae100000-0000-0000-0000-000000000001', 'ae300000-0000-0000-0000-000000000001', '2026-01-01', 2100),
  ('ae100000-0000-0000-0000-000000000002', 'ae300000-0000-0000-0000-000000000002', '2026-01-01', 9999);
insert into public.consentimentos (empresa_id, funcionario_id, forma, versao_termo, aceito)
values ('ae100000-0000-0000-0000-000000000001', 'ae300000-0000-0000-0000-000000000001', 'termo_assinado', '2026-11-v1', true);
insert into public.fechamentos_mensais (id, empresa_id, competencia, status)
values ('ae400000-0000-0000-0000-000000000001', 'ae100000-0000-0000-0000-000000000001', '2026-10-01', 'fechado');
insert into public.fechamentos_documentos (empresa_id, fechamento_id, versao, codigo, sha256_pdf, pdf_path)
values ('ae100000-0000-0000-0000-000000000001', 'ae400000-0000-0000-0000-000000000001', 1, repeat('1', 32), repeat('2', 64), 'ae100000-0000-0000-0000-000000000001/2026-10/v1.pdf');
insert into storage.objects (bucket_id, name) values
  ('fechamentos', 'ae100000-0000-0000-0000-000000000001/2026-10/v1.pdf'),
  ('selfies', 'ae100000-0000-0000-0000-000000000001/ae200000-0000-0000-0000-000000000001/2026-10-05/x.jpg'),
  ('fotos-cadastro', 'ae100000-0000-0000-0000-000000000001/ae300000-0000-0000-0000-000000000001/f.jpg');
insert into public.inscricoes_push (usuario_id, empresa_id, endpoint, p256dh, auth) values
  ('ae000000-0000-0000-0000-000000000001', 'ae100000-0000-0000-0000-000000000001', 'https://push.exemplo/contador', repeat('a', 87), repeat('b', 22)),
  ('ae000000-0000-0000-0000-000000000003', 'ae100000-0000-0000-0000-000000000001', 'https://push.exemplo/dono', repeat('a', 87), repeat('b', 22));

set local role authenticated;

-- Sem 2FA: nada
select set_config('request.jwt.claims', '{"sub":"ae000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select is((select exige_2fa from public.minhas_empresas()), true, 'Contador exige verificação em duas etapas');
select is((select count(*)::int from public.funcionarios), 0, 'Contador sem 2FA não vê funcionários');

-- Com 2FA: leitura do necessário para a folha
select set_config('request.jwt.claims', '{"sub":"ae000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select array_agg(nome) from public.funcionarios), array['Func'], 'Contador vê os funcionários da própria empresa');
select is((select array_agg(salario_mensal) from public.funcionarios_remuneracao), array[2100.00]::numeric[], 'Contador vê o salário (só da própria empresa)');
select is((select count(*)::int from public.fechamentos_mensais), 1, 'Contador vê os fechamentos');
select is((select count(*)::int from public.fechamentos_documentos), 1, 'Contador vê os documentos do fechamento');
select is((select count(*)::int from storage.objects where bucket_id = 'fechamentos'), 1, 'Contador consegue baixar o PDF do fechamento');
select ok(private.pode_acessar_empresa('ae100000-0000-0000-0000-000000000001'), 'Contador com 2FA lê dados da empresa');

-- Minimização: imagem e dados pessoais extras ficam de fora
select is((select count(*)::int from storage.objects where bucket_id = 'selfies'), 0, 'Contador NÃO vê as selfies das batidas');
select is((select count(*)::int from storage.objects where bucket_id = 'fotos-cadastro'), 0, 'Contador NÃO vê a foto de cadastro');
select is((select count(*)::int from public.consentimentos), 0, 'Contador NÃO vê os termos de imagem');
select is((select count(*)::int from public.usuarios_empresas), 1, 'Contador vê só o próprio vínculo (não a equipe)');
select is((select count(*)::int from public.auditoria), 0, 'Contador NÃO vê a auditoria');

-- Somente leitura
select throws_ok($$ select public.definir_jornada('ae300000-0000-0000-0000-000000000001', '2026-12-16', '5x2', '[null,null,null,null,null,null,null]', 0) $$, '42501', null, 'Contador não altera jornada');
select throws_ok($$ select public.registrar_tratamento('ae300000-0000-0000-0000-000000000001', 'atestado', '2026-12-01', '2026-12-01', true) $$, '42501', null, 'Contador não lança atestado');
select throws_ok($$ select public.lancar_banco_horas('ae300000-0000-0000-0000-000000000001', current_date, 60, 'ajuste', 'novo', 'Contador tentando') $$, '42501', null, 'Contador não lança no banco de horas');
select throws_ok($$ select public.definir_salario('ae300000-0000-0000-0000-000000000001', '2027-01-01', 5000) $$, '42501', null, 'Contador não altera salário');
select throws_ok($$ select public.fechar_mes('ae100000-0000-0000-0000-000000000001', '2026-11-01') $$, '42501', null, 'Contador não fecha mês');
select throws_ok($$ select public.reabrir_mes('ae100000-0000-0000-0000-000000000001', '2026-10-01', 'Contador tentando reabrir') $$, '42501', null, 'Contador não reabre mês');
select throws_ok($$ insert into public.feriados (empresa_id, data, descricao) values ('ae100000-0000-0000-0000-000000000001', '2026-12-08', 'Contador') $$, '42501', null, 'Contador não cadastra feriado');
select throws_ok($$ insert into public.regras_empresa (empresa_id) values ('ae100000-0000-0000-0000-000000000001') $$, '42501', null, 'Contador não altera as regras');
select throws_ok($$ select public.vincular_usuario('ae100000-0000-0000-0000-000000000001', 'ae000000-0000-0000-0000-000000000003', 'admin') $$, null, null, 'Contador não mexe na equipe');
select is((select count(*)::int from public.funcionarios where nome = 'Alheio'), 0, 'Contador não vê funcionário de empresa que não atende');

-- Notificações: o contador nunca está entre os destinatários
reset role;
do $$
declare v_nsr bigint; v_ant text; v_hash text; t timestamptz := now() - interval '1 hour';
begin
  insert into private.contadores_nsr (empresa_id) values ('ae100000-0000-0000-0000-000000000001') on conflict do nothing;
  select ultimo_nsr + 1, ultimo_hash into v_nsr, v_ant from private.contadores_nsr where empresa_id = 'ae100000-0000-0000-0000-000000000001' for update;
  v_hash := private.calcular_hash_marcacao(v_nsr, 'ae100000-0000-0000-0000-000000000001', 'ae300000-0000-0000-0000-000000000001', 'entrada', t, v_ant);
  insert into public.marcacoes (id, empresa_id, filial_id, funcionario_id, nsr, tipo, data_hora, fuso, metodo_identificacao, hash, hash_anterior)
  values ('ae500000-0000-0000-0000-000000000001', 'ae100000-0000-0000-0000-000000000001', 'ae200000-0000-0000-0000-000000000001', 'ae300000-0000-0000-0000-000000000001',
          v_nsr, 'entrada', t, 'America/Sao_Paulo', 'pin', v_hash, v_ant);
  update private.contadores_nsr set ultimo_nsr = v_nsr, ultimo_hash = v_hash where empresa_id = 'ae100000-0000-0000-0000-000000000001';
end $$;
select is((select array_agg(endpoint) from public.destinatarios_batida('ae500000-0000-0000-0000-000000000001')), array['https://push.exemplo/dono'],
  'Aviso de batida vai para o dono e não para o contador');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"ae000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.marcacoes), 1, 'Contador vê as batidas (horários) da empresa');
select is((select count(*)::int from public.inscricoes_push where usuario_id <> auth.uid()), 0, 'Contador não vê aparelhos de outras pessoas');
select throws_ok($$ select public.conferir_batida('ae500000-0000-0000-0000-000000000001', 'conferida') $$, '42501', null, 'Contador não confere foto de batida');

select * from finish();
rollback;
