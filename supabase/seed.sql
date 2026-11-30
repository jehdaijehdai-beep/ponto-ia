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
  ('d1000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000001', 'rh',     null),
  ('d1000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000002', 'rh',     null);
