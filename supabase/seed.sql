-- =============================================================================
-- Ponto.IA — Dados de DEMONSTRAÇÃO (somente ambiente local).
-- NUNCA executar em produção. Senha de todos os usuários: PontoIA-dev-2026
-- =============================================================================

-- Empresas demo (CNPJs válidos de teste, não pertencem a empresas reais)
insert into public.empresas (id, razao_social, nome_fantasia, cnpj) values
  ('d0000000-0000-4000-8000-000000000001', 'Padaria Aurora Demonstração Ltda', 'Padaria Aurora', '11222333000181'),
  ('d0000000-0000-4000-8000-000000000002', 'Clínica Vida Demonstração Ltda',  'Clínica Vida',  '11444777000161');

insert into public.empresa_branding (empresa_id, slug, cor_primaria, mensagem_login) values
  ('d0000000-0000-4000-8000-000000000001', 'padaria-aurora', '#B45309', 'Bom trabalho hoje! Acesse o painel da equipe.'),
  ('d0000000-0000-4000-8000-000000000002', 'clinica-vida',   '#0F766E', 'Painel de gestão de ponto da Clínica Vida.');

insert into public.filiais (empresa_id, nome, fuso) values
  ('d0000000-0000-4000-8000-000000000001', 'Matriz Centro', 'America/Fortaleza'),
  ('d0000000-0000-4000-8000-000000000001', 'Loja Bairro Novo', 'America/Fortaleza'),
  ('d0000000-0000-4000-8000-000000000002', 'Unidade Principal', 'America/Sao_Paulo');

-- Usuários demo (Supabase Auth)
do $$
declare
  u record;
begin
  for u in
    select * from (values
      ('d1000000-0000-4000-8000-000000000001'::uuid, 'dono@aurora.demo',  'Ana Dono (Aurora)'),
      ('d1000000-0000-4000-8000-000000000002'::uuid, 'gestor@aurora.demo','Bruno Gestor (Aurora)'),
      ('d1000000-0000-4000-8000-000000000003'::uuid, 'dono@vida.demo',    'Carla Dono (Vida)'),
      ('d1000000-0000-4000-8000-000000000004'::uuid, 'contador@demo.demo','Diego Contador (Aurora + Vida)'),
      ('d1000000-0000-4000-8000-000000000009'::uuid, 'suporte@pontoia.demo','Suporte Ponto.IA')
    ) as t(id, email, nome)
  loop
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token
    ) values (
      '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
      extensions.crypt('PontoIA-dev-2026', extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}', jsonb_build_object('nome', u.nome), now(), now(),
      '', '', '', ''
    );
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), u.id, u.id::text,
            jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
            'email', now(), now(), now());
  end loop;
end $$;

update public.usuarios set super_admin = true where id = 'd1000000-0000-4000-8000-000000000009';

insert into public.usuarios_empresas (usuario_id, empresa_id, perfil, filiais_permitidas) values
  ('d1000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'dono',   null),
  ('d1000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001', 'gestor',
     (select array_agg(id) from public.filiais where nome = 'Matriz Centro')),
  ('d1000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000002', 'dono',   null),
  ('d1000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000001', 'contador', null),
  ('d1000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000002', 'contador', null);

-- Funcionários demo (Padaria Aurora). PINs fixos SOMENTE para teste local.
insert into public.funcionarios (empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado, cargo, departamento, data_admissao, pin_hmac, pin_definido_em)
select 'd0000000-0000-4000-8000-000000000001', f.id, v.nome,
       private.cifrar(v.cpf), private.hmac(v.cpf),
       '***.' || substr(v.cpf, 4, 3) || '.' || substr(v.cpf, 7, 3) || '-**',
       v.cargo, v.depto, v.admissao::date,
       private.hmac('d0000000-0000-4000-8000-000000000001:' || v.pin), now()
  from (values
    ('João Pereira da Silva',  '52998224725', 'Padeiro',       'Produção',   '2025-03-10', '246810', 'Matriz Centro'),
    ('Maria Aparecida Souza',  '11144477735', 'Atendente',     'Vendas',     '2024-08-01', '135790', 'Matriz Centro'),
    ('Carlos Eduardo Lima',    '15350946056', 'Confeiteiro',   'Produção',   '2023-11-20', '802461', 'Matriz Centro'),
    ('Fernanda Oliveira Costa','74682489070', 'Caixa',         'Vendas',     '2026-02-02', '975310', 'Loja Bairro Novo')
  ) as v(nome, cpf, cargo, depto, admissao, pin, filial)
  join public.filiais f on f.nome = v.filial and f.empresa_id = 'd0000000-0000-4000-8000-000000000001';

-- Desenvolvimento: o agendador chama o painel local (Docker → computador), não a produção.
select vault.update_secret((select id from vault.secrets where name = 'ponto_app_url'), 'http://host.docker.internal:3000');
