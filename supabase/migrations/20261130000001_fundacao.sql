-- =============================================================================
-- Ponto.IA — Migration 001: Fundação multi-empresa, login white-label e auditoria
-- -----------------------------------------------------------------------------
-- Princípios:
--   * Toda tabela de negócio tem empresa_id e RLS habilitada.
--   * Perfis administrativos (dono/admin/rh) só leem dados com sessão AAL2 (2FA).
--   * Auditoria e log de acesso a dados pessoais são SOMENTE INSERÇÃO.
--   * Funções auxiliares ficam no schema "private" (não exposto pela API).
-- =============================================================================

create extension if not exists citext with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated, anon, service_role;

-- -----------------------------------------------------------------------------
-- Tipos
-- -----------------------------------------------------------------------------
create type public.perfil_usuario as enum ('dono', 'admin', 'rh', 'gestor');
create type public.status_empresa as enum ('ativa', 'suspensa', 'cancelada');

-- -----------------------------------------------------------------------------
-- Funções utilitárias puras
-- -----------------------------------------------------------------------------

-- CNPJ numérico ou alfanumérico (IN RFB 2.229/2024, vigente desde jul/2026):
-- 12 caracteres [0-9A-Z] + 2 dígitos verificadores numéricos.
-- Valor de cada caractere = código ASCII - 48 (dígitos mantêm o valor).
create or replace function private.cnpj_valido(p_cnpj text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := upper(coalesce(p_cnpj, ''));
  pesos1 int[] := array[5,4,3,2,9,8,7,6,5,4,3,2];
  pesos2 int[] := array[6,5,4,3,2,9,8,7,6,5,4,3,2];
  soma int;
  resto int;
  dv1 int;
  dv2 int;
  i int;
begin
  if v !~ '^[0-9A-Z]{12}[0-9]{2}$' then
    return false;
  end if;
  if v ~ '^(.)\1{13}$' then  -- todos os caracteres iguais
    return false;
  end if;

  soma := 0;
  for i in 1..12 loop
    soma := soma + (ascii(substr(v, i, 1)) - 48) * pesos1[i];
  end loop;
  resto := soma % 11;
  dv1 := case when resto < 2 then 0 else 11 - resto end;

  soma := 0;
  for i in 1..13 loop
    soma := soma + (ascii(substr(v, i, 1)) - 48) * pesos2[i];
  end loop;
  resto := soma % 11;
  dv2 := case when resto < 2 then 0 else 11 - resto end;

  return dv1 = (ascii(substr(v, 13, 1)) - 48)
     and dv2 = (ascii(substr(v, 14, 1)) - 48);
end;
$$;

-- Escolhe a cor de texto (branco ou quase-preto) com maior contraste WCAG
-- sobre a cor de fundo informada (#RRGGBB).
create or replace function private.cor_texto_contraste(p_hex text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  r numeric; g numeric; b numeric;
  lum numeric;
  contraste_branco numeric;
  contraste_escuro numeric;
  lum_escuro constant numeric := 0.0116; -- luminância de #0F172A
begin
  if p_hex !~* '^#[0-9a-f]{6}$' then
    return '#FFFFFF';
  end if;
  r := ('x' || substr(p_hex, 2, 2))::bit(8)::int / 255.0;
  g := ('x' || substr(p_hex, 4, 2))::bit(8)::int / 255.0;
  b := ('x' || substr(p_hex, 6, 2))::bit(8)::int / 255.0;
  r := case when r <= 0.03928 then r / 12.92 else power((r + 0.055) / 1.055, 2.4) end;
  g := case when g <= 0.03928 then g / 12.92 else power((g + 0.055) / 1.055, 2.4) end;
  b := case when b <= 0.03928 then b / 12.92 else power((b + 0.055) / 1.055, 2.4) end;
  lum := 0.2126 * r + 0.7152 * g + 0.0722 * b;
  contraste_branco := 1.05 / (lum + 0.05);
  contraste_escuro := (lum + 0.05) / (lum_escuro + 0.05);
  return case when contraste_branco >= contraste_escuro then '#FFFFFF' else '#0F172A' end;
end;
$$;

create or replace function private.definir_atualizado_em()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.atualizado_em := now();
  return new;
end;
$$;

-- Bloqueia UPDATE/DELETE/TRUNCATE em tabelas somente-inserção.
create or replace function private.bloquear_alteracao()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Tabela % é somente inserção: % não é permitido.', tg_table_name, tg_op
    using errcode = 'insufficient_privilege';
end;
$$;

-- -----------------------------------------------------------------------------
-- Tabelas
-- -----------------------------------------------------------------------------
create table public.empresas (
  id              uuid primary key default gen_random_uuid(),
  razao_social    text not null check (length(trim(razao_social)) between 2 and 200),
  nome_fantasia   text check (length(nome_fantasia) <= 120),
  cnpj            text not null unique check (private.cnpj_valido(cnpj)),
  status          public.status_empresa not null default 'ativa',
  plano           text not null default 'trial',
  config_regras   jsonb not null default '{}'::jsonb,
  inpi_registro   text,
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now()
);
comment on table public.empresas is 'Clientes do SaaS (tenants).';

create table public.empresa_branding (
  empresa_id          uuid primary key references public.empresas(id) on delete cascade,
  slug                extensions.citext not null unique
                        check (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$')
                        check (slug not in ('admin','app','www','api','auth','login','static','suporte','status','mail')),
  logo_path           text,
  imagem_fundo_path   text,
  cor_primaria        text not null default '#2563EB' check (cor_primaria ~* '^#[0-9a-f]{6}$'),
  cor_texto_primaria  text not null default '#FFFFFF',
  mensagem_login      text check (length(mensagem_login) <= 160),
  atualizado_em       timestamptz not null default now()
);
comment on table public.empresa_branding is 'Aparência da tela de login de cada empresa (white-label).';

create table public.filiais (
  id            uuid primary key default gen_random_uuid(),
  empresa_id    uuid not null references public.empresas(id) on delete restrict,
  nome          text not null check (length(trim(nome)) between 2 and 120),
  cnpj          text check (cnpj is null or private.cnpj_valido(cnpj)),
  endereco      jsonb not null default '{}'::jsonb,
  fuso          text not null default 'America/Sao_Paulo',
  geo_lat       numeric(9,6) check (geo_lat between -90 and 90),
  geo_lng       numeric(9,6) check (geo_lng between -180 and 180),
  raio_m        integer check (raio_m between 10 and 5000),
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (empresa_id, id)
);
create index filiais_empresa_idx on public.filiais (empresa_id);

-- Perfil público de cada conta do Supabase Auth.
create table public.usuarios (
  id            uuid primary key references auth.users(id) on delete cascade,
  nome          text not null default '' check (length(nome) <= 120),
  email         extensions.citext not null,
  super_admin   boolean not null default false,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- Vínculo N:N usuário <-> empresa (um contador pode atender várias empresas).
create table public.usuarios_empresas (
  usuario_id          uuid not null references public.usuarios(id) on delete cascade,
  empresa_id          uuid not null references public.empresas(id) on delete cascade,
  perfil              public.perfil_usuario not null,
  filiais_permitidas  uuid[],            -- null = todas as filiais
  ativo               boolean not null default true,
  criado_em           timestamptz not null default now(),
  atualizado_em       timestamptz not null default now(),
  primary key (usuario_id, empresa_id)
);
create index usuarios_empresas_empresa_idx on public.usuarios_empresas (empresa_id);

-- Auditoria de ações (somente inserção).
create table public.auditoria (
  id           bigint generated always as identity primary key,
  empresa_id   uuid references public.empresas(id) on delete restrict,
  usuario_id   uuid,
  acao         text not null,
  entidade     text not null,
  entidade_id  text,
  antes        jsonb,
  depois       jsonb,
  ip           text,
  user_agent   text,
  criado_em    timestamptz not null default now()
);
create index auditoria_empresa_data_idx on public.auditoria (empresa_id, criado_em desc);

-- Quem VISUALIZOU dados pessoais (LGPD) — somente inserção.
create table public.log_acesso_dados (
  id           bigint generated always as identity primary key,
  empresa_id   uuid not null references public.empresas(id) on delete restrict,
  usuario_id   uuid not null,
  entidade     text not null,
  entidade_id  text not null,
  campo        text,
  motivo       text,
  ip           text,
  criado_em    timestamptz not null default now()
);
create index log_acesso_dados_empresa_data_idx on public.log_acesso_dados (empresa_id, criado_em desc);

-- -----------------------------------------------------------------------------
-- Funções de autorização (SECURITY DEFINER, schema private)
-- -----------------------------------------------------------------------------

-- Sessão com 2FA concluído?
create or replace function private.sessao_aal2()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2';
$$;

create or replace function private.eh_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.sessao_aal2()
     and exists (select 1 from public.usuarios u where u.id = auth.uid() and u.super_admin);
$$;

-- Perfil do usuário logado na empresa (null se não tiver vínculo ativo).
create or replace function private.perfil_na_empresa(p_empresa uuid)
returns public.perfil_usuario
language sql
stable
security definer
set search_path = ''
as $$
  select ue.perfil
    from public.usuarios_empresas ue
    join public.empresas e on e.id = ue.empresa_id
   where ue.usuario_id = auth.uid()
     and ue.empresa_id = p_empresa
     and ue.ativo
     and e.status <> 'cancelada';
$$;

-- Pode ler dados da empresa? Dono/admin/rh exigem AAL2; gestor aceita AAL1.
create or replace function private.pode_acessar_empresa(p_empresa uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case private.perfil_na_empresa(p_empresa)
           when 'gestor' then true
           when 'dono'   then private.sessao_aal2()
           when 'admin'  then private.sessao_aal2()
           when 'rh'     then private.sessao_aal2()
           else false
         end
      or private.eh_super_admin();
$$;

-- Tem um dos perfis informados (sempre exige AAL2 — usada em escritas e dados sensíveis).
-- IMPORTANTE: nunca retorna NULL. Sem vínculo, perfil_na_empresa() é NULL e
-- "NULL = any(...)" seria NULL; em PL/pgSQL, "if not NULL" não dispara o bloqueio.
create or replace function private.tem_perfil(p_empresa uuid, p_perfis public.perfil_usuario[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    private.sessao_aal2() and private.perfil_na_empresa(p_empresa) = any (p_perfis),
    false
  );
$$;

-- Pode ver a filial? Respeita filiais_permitidas para rh/gestor.
create or replace function private.pode_acessar_filial(p_empresa uuid, p_filial uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.eh_super_admin()
      or (
        private.pode_acessar_empresa(p_empresa)
        and exists (
          select 1 from public.usuarios_empresas ue
           where ue.usuario_id = auth.uid()
             and ue.empresa_id = p_empresa
             and ue.ativo
             and (ue.filiais_permitidas is null or p_filial = any (ue.filiais_permitidas))
        )
      );
$$;

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Triggers
-- -----------------------------------------------------------------------------

-- Cria o perfil público quando uma conta é criada no Supabase Auth.
create or replace function private.criar_usuario_publico()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.usuarios (id, email, nome)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'nome', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger ao_criar_conta
  after insert on auth.users
  for each row execute function private.criar_usuario_publico();

-- Mantém a cor de texto do botão sempre legível sobre a cor da marca.
create or replace function private.ajustar_cor_texto_branding()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.cor_primaria := upper(new.cor_primaria);
  new.cor_texto_primaria := private.cor_texto_contraste(new.cor_primaria);
  return new;
end;
$$;

create trigger branding_cor_texto
  before insert or update of cor_primaria on public.empresa_branding
  for each row execute function private.ajustar_cor_texto_branding();

-- Impede que o próprio usuário se promova a super admin ou troque o e-mail pelo perfil público.
create or replace function private.proteger_campos_usuario()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.super_admin := old.super_admin;
    new.email := old.email;
  end if;
  return new;
end;
$$;

create trigger usuarios_proteger_campos
  before update on public.usuarios
  for each row execute function private.proteger_campos_usuario();

-- Auditoria genérica de alterações.
create or replace function private.auditar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_headers jsonb := nullif(current_setting('request.headers', true), '')::jsonb;
  v_registro jsonb := to_jsonb(coalesce(new, old));
  v_empresa uuid;
begin
  v_empresa := case
    when tg_table_name = 'empresas' then (v_registro ->> 'id')::uuid
    else (v_registro ->> 'empresa_id')::uuid
  end;

  insert into public.auditoria (empresa_id, usuario_id, acao, entidade, entidade_id, antes, depois, ip, user_agent)
  values (
    v_empresa,
    auth.uid(),
    lower(tg_op),
    tg_table_name,
    coalesce(v_registro ->> 'id', v_registro ->> 'empresa_id'),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end,
    split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1),
    left(v_headers ->> 'user-agent', 300)
  );
  return coalesce(new, old);
end;
$$;

create or replace function private.validar_fuso_filial()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.fuso) then
    raise exception 'Fuso horário inválido: %', new.fuso using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger filiais_validar_fuso before insert or update of fuso on public.filiais
  for each row execute function private.validar_fuso_filial();

create trigger empresas_atualizado_em before update on public.empresas
  for each row execute function private.definir_atualizado_em();
create trigger branding_atualizado_em before update on public.empresa_branding
  for each row execute function private.definir_atualizado_em();
create trigger filiais_atualizado_em before update on public.filiais
  for each row execute function private.definir_atualizado_em();
create trigger usuarios_atualizado_em before update on public.usuarios
  for each row execute function private.definir_atualizado_em();
create trigger usuarios_empresas_atualizado_em before update on public.usuarios_empresas
  for each row execute function private.definir_atualizado_em();

create trigger empresas_auditoria after insert or update or delete on public.empresas
  for each row execute function private.auditar();
create trigger branding_auditoria after insert or update or delete on public.empresa_branding
  for each row execute function private.auditar();
create trigger filiais_auditoria after insert or update or delete on public.filiais
  for each row execute function private.auditar();
create trigger usuarios_empresas_auditoria after insert or update or delete on public.usuarios_empresas
  for each row execute function private.auditar();

-- Somente inserção.
create trigger auditoria_imutavel before update or delete on public.auditoria
  for each row execute function private.bloquear_alteracao();
create trigger auditoria_sem_truncate before truncate on public.auditoria
  for each statement execute function private.bloquear_alteracao();
create trigger log_acesso_imutavel before update or delete on public.log_acesso_dados
  for each row execute function private.bloquear_alteracao();
create trigger log_acesso_sem_truncate before truncate on public.log_acesso_dados
  for each statement execute function private.bloquear_alteracao();

-- -----------------------------------------------------------------------------
-- Privilégios: anon não acessa nenhuma tabela; escritas sensíveis só pelo servidor.
-- -----------------------------------------------------------------------------
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from anon, public;

revoke insert, update, delete, truncate on public.empresas, public.usuarios_empresas from authenticated;
revoke insert, delete, truncate on public.usuarios, public.empresa_branding from authenticated;
revoke update, delete, truncate on public.auditoria, public.log_acesso_dados from authenticated, service_role;
revoke insert on public.auditoria from authenticated;
revoke update on public.usuarios from authenticated;
grant update (nome) on public.usuarios to authenticated;
revoke update on public.empresas from authenticated;
grant update (nome_fantasia, config_regras) on public.empresas to authenticated;
-- empresa_id e slug nunca mudam pelo painel (slug só pelo suporte).
revoke update on public.empresa_branding from authenticated;
grant update (logo_path, imagem_fundo_path, cor_primaria, mensagem_login) on public.empresa_branding to authenticated;
revoke update on public.filiais from authenticated;
grant update (nome, cnpj, endereco, fuso, geo_lat, geo_lng, raio_m, ativo) on public.filiais to authenticated;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.empresas          enable row level security;
alter table public.empresa_branding  enable row level security;
alter table public.filiais           enable row level security;
alter table public.usuarios          enable row level security;
alter table public.usuarios_empresas enable row level security;
alter table public.auditoria         enable row level security;
alter table public.log_acesso_dados  enable row level security;

-- empresas
create policy empresas_select on public.empresas for select to authenticated
  using (private.pode_acessar_empresa(id));
create policy empresas_update on public.empresas for update to authenticated
  using (private.tem_perfil(id, array['dono','admin']::public.perfil_usuario[]))
  with check (private.tem_perfil(id, array['dono','admin']::public.perfil_usuario[]));

-- empresa_branding
create policy branding_select on public.empresa_branding for select to authenticated
  using (private.pode_acessar_empresa(empresa_id));
create policy branding_update on public.empresa_branding for update to authenticated
  using (private.tem_perfil(empresa_id, array['dono','admin']::public.perfil_usuario[]))
  with check (private.tem_perfil(empresa_id, array['dono','admin']::public.perfil_usuario[]));

-- filiais
create policy filiais_select on public.filiais for select to authenticated
  using (private.pode_acessar_filial(empresa_id, id));
create policy filiais_insert on public.filiais for insert to authenticated
  with check (private.tem_perfil(empresa_id, array['dono','admin']::public.perfil_usuario[]));
create policy filiais_update on public.filiais for update to authenticated
  using (private.tem_perfil(empresa_id, array['dono','admin']::public.perfil_usuario[]))
  with check (private.tem_perfil(empresa_id, array['dono','admin']::public.perfil_usuario[]));
-- Sem DELETE: filial é desativada (ativo = false), nunca apagada.

-- usuarios: cada um vê a si mesmo; dono/admin veem membros da própria empresa.
create policy usuarios_select on public.usuarios for select to authenticated
  using (
    id = auth.uid()
    or private.eh_super_admin()
    or exists (
      select 1 from public.usuarios_empresas ue
       where ue.usuario_id = usuarios.id
         and private.tem_perfil(ue.empresa_id, array['dono','admin']::public.perfil_usuario[])
    )
  );
create policy usuarios_update_self on public.usuarios for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- usuarios_empresas: o próprio vínculo é visível mesmo em AAL1
-- (necessário para saber se o 2FA é obrigatório e listar empresas).
create policy usuarios_empresas_select on public.usuarios_empresas for select to authenticated
  using (
    usuario_id = auth.uid()
    or private.tem_perfil(empresa_id, array['dono','admin']::public.perfil_usuario[])
    or private.eh_super_admin()
  );
-- Escritas apenas pelo servidor (convites via service role + auditoria).

-- auditoria / log de acesso: leitura por dono/admin com 2FA.
create policy auditoria_select on public.auditoria for select to authenticated
  using (
    private.eh_super_admin()
    or (empresa_id is not null and private.tem_perfil(empresa_id, array['dono','admin']::public.perfil_usuario[]))
  );
create policy log_acesso_select on public.log_acesso_dados for select to authenticated
  using (
    private.eh_super_admin()
    or private.tem_perfil(empresa_id, array['dono','admin']::public.perfil_usuario[])
  );
create policy log_acesso_insert on public.log_acesso_dados for insert to authenticated
  with check (usuario_id = auth.uid() and private.pode_acessar_empresa(empresa_id));

-- -----------------------------------------------------------------------------
-- API pública mínima para a tela de login (anon)
-- -----------------------------------------------------------------------------
-- Retorna APENAS dados de aparência. Empresa inexistente ou inativa => nenhuma linha
-- (a tela mostra o login neutro, sem revelar se a empresa existe).
create or replace function public.branding_publico(p_slug text)
returns table (
  slug               text,
  nome_exibicao      text,
  logo_path          text,
  imagem_fundo_path  text,
  cor_primaria       text,
  cor_texto_primaria text,
  mensagem_login     text
)
language sql
stable
security definer
set search_path = ''
as $$
  select b.slug::text,
         coalesce(e.nome_fantasia, e.razao_social),
         b.logo_path,
         b.imagem_fundo_path,
         b.cor_primaria,
         b.cor_texto_primaria,
         b.mensagem_login
    from public.empresa_branding b
    join public.empresas e on e.id = b.empresa_id
   where b.slug = lower(p_slug)::extensions.citext
     and e.status = 'ativa';
$$;

revoke all on function public.branding_publico(text) from public;
grant execute on function public.branding_publico(text) to anon, authenticated;

-- Empresas do usuário logado (tela "Escolher empresa"); funciona em AAL1.
create or replace function public.minhas_empresas()
returns table (
  empresa_id     uuid,
  nome_exibicao  text,
  slug           text,
  perfil         public.perfil_usuario,
  exige_2fa      boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id,
         coalesce(e.nome_fantasia, e.razao_social),
         b.slug::text,
         ue.perfil,
         ue.perfil in ('dono', 'admin', 'rh')
    from public.usuarios_empresas ue
    join public.empresas e on e.id = ue.empresa_id
    left join public.empresa_branding b on b.empresa_id = e.id
   where ue.usuario_id = auth.uid()
     and ue.ativo
     and e.status = 'ativa'
   order by 2;
$$;

revoke all on function public.minhas_empresas() from public, anon;
grant execute on function public.minhas_empresas() to authenticated;

-- -----------------------------------------------------------------------------
-- Storage: logos e fundos do login (leitura pública, escrita só dono/admin)
-- Sem SVG (evita XSS). Caminho obrigatório: <empresa_id>/<arquivo>
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('branding', 'branding', true, 1048576, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy branding_upload on storage.objects for insert to authenticated
  with check (
    bucket_id = 'branding'
    and private.tem_perfil(((storage.foldername(name))[1])::uuid, array['dono','admin']::public.perfil_usuario[])
  );
create policy branding_update_obj on storage.objects for update to authenticated
  using (
    bucket_id = 'branding'
    and private.tem_perfil(((storage.foldername(name))[1])::uuid, array['dono','admin']::public.perfil_usuario[])
  );
create policy branding_delete_obj on storage.objects for delete to authenticated
  using (
    bucket_id = 'branding'
    and private.tem_perfil(((storage.foldername(name))[1])::uuid, array['dono','admin']::public.perfil_usuario[])
  );
