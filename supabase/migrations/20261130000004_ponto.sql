-- =============================================================================
-- Ponto.IA — Migration 004: funcionários, tablets (quiosque) e marcações (REP-P)
--
--   * CPF/PIS criptografados (pgcrypto + chave no Supabase Vault). Busca e
--     unicidade por HMAC ("blind index"). O painel só vê o CPF mascarado.
--   * PIN de 6 dígitos gerado pelo sistema, guardado como HMAC (único por empresa).
--   * Tablets se conectam com código de pareamento de uso único (10 min) e
--     recebem um token próprio (só o hash fica no banco), revogável no painel.
--   * Marcações SOMENTE INSERÇÃO, NSR sequencial sem buracos por empresa e hash
--     encadeado (cada marcação inclui o hash da anterior) — Portaria MTP 671/2021.
--   * Hora sempre do servidor (clock_timestamp), nunca do tablet.
--   * Funções do quiosque só podem ser chamadas pelo servidor (service_role).
-- =============================================================================

create type public.tipo_marcacao as enum ('entrada', 'saida_almoco', 'volta_almoco', 'saida');
create type public.metodo_identificacao as enum ('pin', 'nome_foto', 'facial', 'qr');

-- -----------------------------------------------------------------------------
-- Chave de criptografia (gerada aleatoriamente no Vault; nunca fica no git)
-- -----------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'ponto_chave_dados') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'ponto_chave_dados',
      'Ponto.IA: criptografia de CPF/PIS e HMAC de PIN/códigos'
    );
  end if;
end $$;

create or replace function private.chave_dados()
returns text language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'ponto_chave_dados' limit 1;
$$;

create or replace function private.cifrar(p_texto text)
returns bytea language sql volatile security definer set search_path = '' as $$
  select extensions.pgp_sym_encrypt(p_texto, private.chave_dados(), 'cipher-algo=aes256');
$$;

create or replace function private.decifrar(p_dado bytea)
returns text language sql stable security definer set search_path = '' as $$
  select extensions.pgp_sym_decrypt(p_dado, private.chave_dados());
$$;

create or replace function private.hmac(p_texto text)
returns text language sql stable security definer set search_path = '' as $$
  select encode(extensions.hmac(p_texto, private.chave_dados(), 'sha256'), 'hex');
$$;

create or replace function private.sha256(p_texto text)
returns text language sql immutable set search_path = '' as $$
  select encode(extensions.digest(p_texto, 'sha256'), 'hex');
$$;

create or replace function private.cpf_valido(p_cpf text)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  v text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  soma int; resto int; i int;
begin
  if length(v) <> 11 or v ~ '^(\d)\1{10}$' then return false; end if;
  soma := 0;
  for i in 1..9 loop soma := soma + substr(v, i, 1)::int * (11 - i); end loop;
  resto := (soma * 10) % 11; if resto = 10 then resto := 0; end if;
  if resto <> substr(v, 10, 1)::int then return false; end if;
  soma := 0;
  for i in 1..10 loop soma := soma + substr(v, i, 1)::int * (12 - i); end loop;
  resto := (soma * 10) % 11; if resto = 10 then resto := 0; end if;
  return resto = substr(v, 11, 1)::int;
end;
$$;

-- "Maria Aparecida Souza" -> "Maria S."
create or replace function private.nome_curto(p_nome text)
returns text language sql immutable set search_path = '' as $$
  select case
    when array_length(regexp_split_to_array(trim(p_nome), '\s+'), 1) > 1
      then split_part(trim(p_nome), ' ', 1) || ' ' ||
           left((regexp_split_to_array(trim(p_nome), '\s+'))[array_length(regexp_split_to_array(trim(p_nome), '\s+'), 1)], 1) || '.'
    else trim(p_nome)
  end;
$$;

revoke all on function private.chave_dados() from public, anon, authenticated;
revoke all on function private.cifrar(text) from public, anon, authenticated;
revoke all on function private.decifrar(bytea) from public, anon, authenticated;
revoke all on function private.hmac(text) from public, anon, authenticated;

-- A auditoria nunca grava campos sensíveis (cifrados, hashes de PIN/token).
create or replace function private.auditar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_headers jsonb := nullif(current_setting('request.headers', true), '')::jsonb;
  v_ocultar text[] := array['cpf_cifrado', 'pis_cifrado', 'cpf_hash', 'pin_hmac', 'token_hash'];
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
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) - v_ocultar end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) - v_ocultar end,
    split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1),
    left(v_headers ->> 'user-agent', 300)
  );
  return coalesce(new, old);
end;
$$;

-- -----------------------------------------------------------------------------
-- Funcionários
-- -----------------------------------------------------------------------------
create table public.funcionarios (
  id                       uuid primary key default gen_random_uuid(),
  empresa_id               uuid not null references public.empresas(id) on delete restrict,
  filial_id                uuid not null,
  nome                     text not null check (length(trim(nome)) between 2 and 120),
  cpf_cifrado              bytea not null,
  cpf_hash                 text not null,
  cpf_mascarado            text not null,
  pis_cifrado              bytea,
  cargo                    text check (length(cargo) <= 80),
  departamento             text check (length(departamento) <= 80),
  data_admissao            date,
  pin_hmac                 text,
  pin_definido_em          timestamptz,
  foto_cadastro_path       text,
  biometria_cadastrada     boolean not null default false,
  consentimento_imagem_em  timestamptz,
  ativo                    boolean not null default true,
  criado_em                timestamptz not null default now(),
  atualizado_em            timestamptz not null default now(),
  foreign key (empresa_id, filial_id) references public.filiais (empresa_id, id),
  unique (empresa_id, cpf_hash),
  unique (empresa_id, pin_hmac),
  unique (empresa_id, id)
);
create index funcionarios_filial_idx on public.funcionarios (empresa_id, filial_id) where ativo;

create trigger funcionarios_atualizado_em before update on public.funcionarios
  for each row execute function private.definir_atualizado_em();
create trigger funcionarios_auditoria after insert or update or delete on public.funcionarios
  for each row execute function private.auditar();

alter table public.funcionarios enable row level security;
create policy funcionarios_select on public.funcionarios for select to authenticated
  using (private.pode_acessar_filial(empresa_id, filial_id));

-- O painel nunca lê CPF/PIS cifrados nem o HMAC do PIN.
revoke all on public.funcionarios from authenticated, anon;
grant select (id, empresa_id, filial_id, nome, cpf_mascarado, cargo, departamento, data_admissao,
              pin_definido_em, foto_cadastro_path, biometria_cadastrada, consentimento_imagem_em,
              ativo, criado_em, atualizado_em)
  on public.funcionarios to authenticated;

-- Gera um PIN aleatório de 6 dígitos, sem sequências óbvias e único na empresa.
create or replace function private.gerar_pin(p_empresa uuid)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  v_pin text;
  i int := 0;
begin
  loop
    i := i + 1;
    v_pin := lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
    continue when v_pin ~ '^(\d)\1{5}$' or v_pin in ('123456', '654321', '012345', '543210', '123123', '121212');
    exit when not exists (
      select 1 from public.funcionarios where empresa_id = p_empresa and pin_hmac = private.hmac(p_empresa::text || ':' || v_pin)
    );
    if i > 50 then raise exception 'Não foi possível gerar um PIN único.' using errcode = 'P0001'; end if;
  end loop;
  return v_pin;
end;
$$;
revoke all on function private.gerar_pin(uuid) from public, anon, authenticated;

create or replace function public.criar_funcionario(
  p_empresa       uuid,
  p_filial        uuid,
  p_nome          text,
  p_cpf           text,
  p_pis           text default null,
  p_cargo         text default null,
  p_departamento  text default null,
  p_data_admissao date default null
)
returns table (funcionario_id uuid, pin text)
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  v_pis text := nullif(regexp_replace(coalesce(p_pis, ''), '\D', '', 'g'), '');
  v_pin text;
  v_id uuid;
begin
  if not private.tem_perfil(p_empresa, array['dono','admin','rh']::public.perfil_usuario[])
     or not private.pode_acessar_filial(p_empresa, p_filial) then
    raise exception 'Sem permissão para cadastrar funcionários nesta filial.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.filiais where id = p_filial and empresa_id = p_empresa and ativo) then
    raise exception 'Filial inválida.' using errcode = 'P0001';
  end if;
  if not private.cpf_valido(v_cpf) then
    raise exception 'CPF inválido.' using errcode = 'P0001';
  end if;
  if v_pis is not null and length(v_pis) <> 11 then
    raise exception 'PIS deve ter 11 números.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.funcionarios where empresa_id = p_empresa and cpf_hash = private.hmac(v_cpf)) then
    raise exception 'Já existe funcionário com este CPF.' using errcode = 'P0001';
  end if;

  v_pin := private.gerar_pin(p_empresa);

  insert into public.funcionarios (
    empresa_id, filial_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado, pis_cifrado,
    cargo, departamento, data_admissao, pin_hmac, pin_definido_em
  ) values (
    p_empresa, p_filial, trim(p_nome), private.cifrar(v_cpf), private.hmac(v_cpf),
    '***.' || substr(v_cpf, 4, 3) || '.' || substr(v_cpf, 7, 3) || '-**',
    case when v_pis is null then null else private.cifrar(v_pis) end,
    nullif(trim(p_cargo), ''), nullif(trim(p_departamento), ''), p_data_admissao,
    private.hmac(p_empresa::text || ':' || v_pin), now()
  ) returning id into v_id;

  return query select v_id, v_pin;
end;
$$;

create or replace function public.atualizar_funcionario(
  p_funcionario   uuid,
  p_filial        uuid,
  p_nome          text,
  p_cargo         text,
  p_departamento  text,
  p_data_admissao date,
  p_ativo         boolean
)
returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_f public.funcionarios;
begin
  select * into v_f from public.funcionarios where id = p_funcionario for update;
  if not found
     or not private.tem_perfil(v_f.empresa_id, array['dono','admin','rh']::public.perfil_usuario[])
     or not private.pode_acessar_filial(v_f.empresa_id, v_f.filial_id)
     or not private.pode_acessar_filial(v_f.empresa_id, p_filial) then
    raise exception 'Sem permissão para alterar este funcionário.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.filiais where id = p_filial and empresa_id = v_f.empresa_id) then
    raise exception 'Filial inválida.' using errcode = 'P0001';
  end if;

  update public.funcionarios
     set filial_id = p_filial,
         nome = trim(p_nome),
         cargo = nullif(trim(p_cargo), ''),
         departamento = nullif(trim(p_departamento), ''),
         data_admissao = p_data_admissao,
         ativo = p_ativo
   where id = p_funcionario;
end;
$$;

create or replace function public.redefinir_pin(p_funcionario uuid)
returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_f public.funcionarios;
  v_pin text;
begin
  select * into v_f from public.funcionarios where id = p_funcionario for update;
  if not found
     or not private.tem_perfil(v_f.empresa_id, array['dono','admin','rh']::public.perfil_usuario[])
     or not private.pode_acessar_filial(v_f.empresa_id, v_f.filial_id) then
    raise exception 'Sem permissão para alterar este funcionário.' using errcode = '42501';
  end if;
  v_pin := private.gerar_pin(v_f.empresa_id);
  update public.funcionarios
     set pin_hmac = private.hmac(v_f.empresa_id::text || ':' || v_pin), pin_definido_em = now()
   where id = p_funcionario;
  return v_pin;
end;
$$;

-- -----------------------------------------------------------------------------
-- Tablets (dispositivos) e pareamento
-- -----------------------------------------------------------------------------
create table public.dispositivos (
  id                uuid primary key default gen_random_uuid(),
  empresa_id        uuid not null references public.empresas(id) on delete restrict,
  filial_id         uuid not null,
  nome              text not null check (length(trim(nome)) between 2 and 60),
  token_hash        text not null unique,
  user_agent        text,
  ultimo_heartbeat  timestamptz,
  ativo             boolean not null default true,
  revogado_em       timestamptz,
  criado_por        uuid,
  criado_em         timestamptz not null default now(),
  foreign key (empresa_id, filial_id) references public.filiais (empresa_id, id)
);
create index dispositivos_empresa_idx on public.dispositivos (empresa_id);

create trigger dispositivos_auditoria after insert or update or delete on public.dispositivos
  for each row execute function private.auditar();

alter table public.dispositivos enable row level security;
create policy dispositivos_select on public.dispositivos for select to authenticated
  using (private.pode_acessar_filial(empresa_id, filial_id));
revoke all on public.dispositivos from authenticated, anon;
grant select (id, empresa_id, filial_id, nome, user_agent, ultimo_heartbeat, ativo, revogado_em, criado_em)
  on public.dispositivos to authenticated;

create table private.codigos_pareamento (
  id           uuid primary key default gen_random_uuid(),
  empresa_id   uuid not null references public.empresas(id) on delete cascade,
  filial_id    uuid not null,
  nome         text not null,
  codigo_hash  text not null unique,
  expira_em    timestamptz not null,
  usado_em     timestamptz,
  criado_por   uuid,
  criado_em    timestamptz not null default now()
);

create table private.tentativas_quiosque (
  id             bigint generated always as identity primary key,
  tipo           text not null check (tipo in ('pareamento', 'pin')),
  chave          text not null,  -- IP (pareamento) ou id do tablet (PIN)
  sucesso        boolean not null,
  criado_em      timestamptz not null default now()
);
create index tentativas_quiosque_idx on private.tentativas_quiosque (tipo, chave, criado_em desc);

-- Código de 8 caracteres sem letras/números ambíguos (0/O, 1/I/L).
create or replace function public.gerar_codigo_pareamento(p_empresa uuid, p_filial uuid, p_nome text)
returns table (codigo text, expira_em timestamptz)
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_alfabeto constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_bytes bytea := extensions.gen_random_bytes(8);
  v_codigo text := '';
  v_expira timestamptz := now() + interval '10 minutes';
  i int;
begin
  if not private.tem_perfil(p_empresa, array['dono','admin']::public.perfil_usuario[]) then
    raise exception 'Sem permissão para conectar tablets.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.filiais where id = p_filial and empresa_id = p_empresa and ativo) then
    raise exception 'Filial inválida.' using errcode = 'P0001';
  end if;
  if length(trim(coalesce(p_nome, ''))) < 2 then
    raise exception 'Dê um nome ao tablet (ex.: Entrada principal).' using errcode = 'P0001';
  end if;
  for i in 0..7 loop
    v_codigo := v_codigo || substr(v_alfabeto, (get_byte(v_bytes, i) % length(v_alfabeto)) + 1, 1);
  end loop;

  insert into private.codigos_pareamento (empresa_id, filial_id, nome, codigo_hash, expira_em, criado_por)
  values (p_empresa, p_filial, trim(p_nome), private.hmac(v_codigo), v_expira, auth.uid());

  insert into public.auditoria (empresa_id, usuario_id, acao, entidade, entidade_id)
  values (p_empresa, auth.uid(), 'gerar_codigo_pareamento', 'filiais', p_filial::text);

  return query select v_codigo, v_expira;
end;
$$;

create or replace function public.revogar_dispositivo(p_dispositivo uuid)
returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_d public.dispositivos;
begin
  select * into v_d from public.dispositivos where id = p_dispositivo for update;
  if not found or not private.tem_perfil(v_d.empresa_id, array['dono','admin']::public.perfil_usuario[]) then
    raise exception 'Sem permissão para revogar este tablet.' using errcode = '42501';
  end if;
  update public.dispositivos set ativo = false, revogado_em = now() where id = p_dispositivo;
end;
$$;

-- -----------------------------------------------------------------------------
-- Marcações (somente inserção) + NSR + hash encadeado
-- -----------------------------------------------------------------------------
create table private.contadores_nsr (
  empresa_id   uuid primary key references public.empresas(id) on delete restrict,
  ultimo_nsr   bigint not null default 0,
  ultimo_hash  text not null default repeat('0', 64)
);

create table public.marcacoes (
  id                     uuid primary key default gen_random_uuid(),
  empresa_id             uuid not null references public.empresas(id) on delete restrict,
  filial_id              uuid not null,
  funcionario_id         uuid not null,
  dispositivo_id         uuid references public.dispositivos(id) on delete restrict,
  nsr                    bigint not null,
  tipo                   public.tipo_marcacao not null,
  data_hora              timestamptz not null,
  fuso                   text not null,
  metodo_identificacao   public.metodo_identificacao not null,
  foto_path              text,
  foto_rosto_detectado   boolean,
  offline                boolean not null default false,
  data_hora_dispositivo  timestamptz,
  hash                   text not null unique,
  hash_anterior          text not null,
  criado_em              timestamptz not null default now(),
  unique (empresa_id, nsr),
  foreign key (empresa_id, filial_id) references public.filiais (empresa_id, id),
  foreign key (empresa_id, funcionario_id) references public.funcionarios (empresa_id, id)
);
create index marcacoes_funcionario_data_idx on public.marcacoes (funcionario_id, data_hora desc);
create index marcacoes_empresa_data_idx on public.marcacoes (empresa_id, data_hora desc);

create trigger marcacoes_imutavel before update or delete on public.marcacoes
  for each row execute function private.bloquear_alteracao();
create trigger marcacoes_sem_truncate before truncate on public.marcacoes
  for each statement execute function private.bloquear_alteracao();

alter table public.marcacoes enable row level security;
create policy marcacoes_select on public.marcacoes for select to authenticated
  using (private.pode_acessar_filial(empresa_id, filial_id));
revoke all on public.marcacoes from authenticated, anon, service_role;
grant select on public.marcacoes to authenticated, service_role;

create or replace function private.calcular_hash_marcacao(
  p_nsr bigint, p_empresa uuid, p_funcionario uuid, p_tipo public.tipo_marcacao,
  p_data_hora timestamptz, p_hash_anterior text
)
returns text language sql immutable set search_path = '' as $$
  select private.sha256(concat_ws('|',
    p_nsr::text, p_empresa::text, p_funcionario::text, p_tipo::text,
    to_char(p_data_hora at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    p_hash_anterior));
$$;

create or replace function private.registrar_marcacao(
  p_empresa uuid, p_filial uuid, p_funcionario uuid, p_dispositivo uuid,
  p_tipo public.tipo_marcacao, p_metodo public.metodo_identificacao,
  p_foto_path text, p_fuso text
)
returns public.marcacoes
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_nsr bigint;
  v_anterior text;
  v_agora timestamptz;
  v_hash text;
  v_m public.marcacoes;
begin
  insert into private.contadores_nsr (empresa_id) values (p_empresa) on conflict do nothing;
  -- Trava o contador da empresa: NSR estritamente sequencial, sem buracos.
  select ultimo_nsr, ultimo_hash into v_nsr, v_anterior
    from private.contadores_nsr where empresa_id = p_empresa for update;

  v_nsr := v_nsr + 1;
  v_agora := date_trunc('second', clock_timestamp());  -- hora do servidor
  v_hash := private.calcular_hash_marcacao(v_nsr, p_empresa, p_funcionario, p_tipo, v_agora, v_anterior);

  insert into public.marcacoes (
    empresa_id, filial_id, funcionario_id, dispositivo_id, nsr, tipo, data_hora, fuso,
    metodo_identificacao, foto_path, hash, hash_anterior
  ) values (
    p_empresa, p_filial, p_funcionario, p_dispositivo, v_nsr, p_tipo, v_agora, p_fuso,
    p_metodo, p_foto_path, v_hash, v_anterior
  ) returning * into v_m;

  update private.contadores_nsr set ultimo_nsr = v_nsr, ultimo_hash = v_hash where empresa_id = p_empresa;
  return v_m;
end;
$$;
revoke all on function private.registrar_marcacao(uuid, uuid, uuid, uuid, public.tipo_marcacao, public.metodo_identificacao, text, text)
  from public, anon, authenticated;

-- Confere a cadeia inteira de uma empresa (para auditoria e job diário).
create or replace function public.verificar_cadeia_marcacoes(p_empresa uuid)
returns table (total bigint, integra boolean, primeiro_nsr_com_problema bigint)
language plpgsql stable security definer set search_path = '' as $$
declare
  r record;
  v_anterior text := repeat('0', 64);
  v_esperado bigint := 0;
  v_total bigint := 0;
begin
  if current_user not in ('service_role', 'postgres')
     and not private.tem_perfil(p_empresa, array['dono','admin']::public.perfil_usuario[]) then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  for r in select * from public.marcacoes where empresa_id = p_empresa order by nsr loop
    v_total := v_total + 1;
    v_esperado := v_esperado + 1;
    if r.nsr <> v_esperado
       or r.hash_anterior <> v_anterior
       or r.hash <> private.calcular_hash_marcacao(r.nsr, r.empresa_id, r.funcionario_id, r.tipo, r.data_hora, r.hash_anterior) then
      return query select v_total, false, r.nsr;
      return;
    end if;
    v_anterior := r.hash;
  end loop;
  return query select v_total, true, null::bigint;
end;
$$;

-- -----------------------------------------------------------------------------
-- API do quiosque (chamada SOMENTE pelo servidor, com o token do tablet)
-- -----------------------------------------------------------------------------
create or replace function private.dispositivo_do_token(p_token text)
returns public.dispositivos
language sql stable security definer set search_path = '' as $$
  select d.*
    from public.dispositivos d
    join public.empresas e on e.id = d.empresa_id
   where d.token_hash = private.sha256(coalesce(p_token, ''))
     and d.ativo
     and e.status = 'ativa';
$$;

create or replace function private.proxima_marcacao(p_funcionario uuid, p_fuso text)
returns public.tipo_marcacao
language sql stable security definer set search_path = '' as $$
  select case (
    select m.tipo from public.marcacoes m
     where m.funcionario_id = p_funcionario
       and (m.data_hora at time zone p_fuso)::date = (now() at time zone p_fuso)::date
     order by m.nsr desc limit 1
  )
    when 'entrada' then 'saida_almoco'::public.tipo_marcacao
    when 'saida_almoco' then 'volta_almoco'::public.tipo_marcacao
    when 'volta_almoco' then 'saida'::public.tipo_marcacao
    else 'entrada'::public.tipo_marcacao
  end;
$$;

create or replace function public.quiosque_parear(p_codigo text, p_ip text, p_user_agent text)
returns table (token text, dispositivo_id uuid)
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_c private.codigos_pareamento;
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
  v_id uuid;
  v_ok boolean;
begin
  if (select count(*) from private.tentativas_quiosque
       where tipo = 'pareamento' and chave = coalesce(p_ip, '') and not sucesso
         and criado_em > now() - interval '15 minutes') >= 10 then
    raise exception 'Muitas tentativas. Aguarde 15 minutos.' using errcode = 'P0001';
  end if;

  select * into v_c from private.codigos_pareamento
   where codigo_hash = private.hmac(upper(regexp_replace(coalesce(p_codigo, ''), '[^A-Za-z0-9]', '', 'g')))
     and usado_em is null and expira_em > now()
   for update;
  v_ok := found;

  insert into private.tentativas_quiosque (tipo, chave, sucesso) values ('pareamento', coalesce(p_ip, ''), v_ok);
  if not v_ok then return; end if;

  update private.codigos_pareamento set usado_em = now() where id = v_c.id;
  insert into public.dispositivos (empresa_id, filial_id, nome, token_hash, user_agent, ultimo_heartbeat, criado_por)
  values (v_c.empresa_id, v_c.filial_id, v_c.nome, private.sha256(v_token), left(p_user_agent, 300), now(), v_c.criado_por)
  returning id into v_id;

  return query select v_token, v_id;
end;
$$;

create or replace function public.quiosque_contexto(p_token text)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_d public.dispositivos := private.dispositivo_do_token(p_token);
begin
  if v_d.id is null then return null; end if;
  update public.dispositivos set ultimo_heartbeat = now() where id = v_d.id;
  return (
    select jsonb_build_object(
      'dispositivo', jsonb_build_object('id', v_d.id, 'nome', v_d.nome),
      'empresa', jsonb_build_object('id', e.id, 'nome', coalesce(e.nome_fantasia, e.razao_social)),
      'filial', jsonb_build_object('id', f.id, 'nome', f.nome, 'fuso', f.fuso),
      'marca', jsonb_build_object('cor', b.cor_primaria, 'cor_texto', b.cor_texto_primaria, 'logo_path', b.logo_path),
      'config', jsonb_build_object(
        'permitir_registro_por_nome', coalesce((e.config_regras ->> 'permitir_registro_por_nome')::boolean, true),
        'exigir_pin_apos_nome', coalesce((e.config_regras ->> 'exigir_pin_apos_nome')::boolean, false)
      )
    )
    from public.empresas e
    join public.filiais f on f.id = v_d.filial_id
    left join public.empresa_branding b on b.empresa_id = e.id
    where e.id = v_d.empresa_id
  );
end;
$$;

create or replace function public.quiosque_funcionarios(p_token text)
returns table (id uuid, nome_exibicao text, foto_cadastro_path text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_d public.dispositivos := private.dispositivo_do_token(p_token);
begin
  if v_d.id is null then return; end if;
  return query
    select f.id, private.nome_curto(f.nome), f.foto_cadastro_path
      from public.funcionarios f
     where f.empresa_id = v_d.empresa_id and f.filial_id = v_d.filial_id and f.ativo
     order by f.nome;
end;
$$;

create or replace function public.quiosque_identificar_pin(p_token text, p_pin text)
returns table (id uuid, nome text, foto_cadastro_path text, proxima public.tipo_marcacao)
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_d public.dispositivos := private.dispositivo_do_token(p_token);
  v_fuso text;
  v_f public.funcionarios;
  v_ok boolean;
begin
  if v_d.id is null then raise exception 'Tablet não autorizado.' using errcode = '42501'; end if;
  if (select count(*) from private.tentativas_quiosque
       where tipo = 'pin' and chave = v_d.id::text and not sucesso
         and criado_em > now() - interval '5 minutes') >= 10 then
    raise exception 'Muitas tentativas de PIN. Aguarde alguns minutos.' using errcode = 'P0001';
  end if;

  select * into v_f from public.funcionarios
   where empresa_id = v_d.empresa_id and ativo
     and pin_hmac = private.hmac(v_d.empresa_id::text || ':' || coalesce(p_pin, ''));
  v_ok := found;

  insert into private.tentativas_quiosque (tipo, chave, sucesso) values ('pin', v_d.id::text, v_ok);
  if not v_ok then return; end if;

  select fl.fuso into v_fuso from public.filiais fl where fl.id = v_d.filial_id;
  return query select v_f.id, private.nome_curto(v_f.nome), v_f.foto_cadastro_path, private.proxima_marcacao(v_f.id, v_fuso);
end;
$$;

create or replace function public.quiosque_proxima(p_token text, p_funcionario uuid)
returns public.tipo_marcacao
language plpgsql stable security definer set search_path = '' as $$
declare
  v_d public.dispositivos := private.dispositivo_do_token(p_token);
begin
  if v_d.id is null then return null; end if;
  return private.proxima_marcacao(p_funcionario, (select fuso from public.filiais where id = v_d.filial_id));
end;
$$;

-- Registra a batida. Retorna status 'recente' (pede confirmação) se a mesma
-- pessoa bateu há menos de 60 s — nunca descarta em silêncio (Portaria 671).
create or replace function public.quiosque_registrar(
  p_token        text,
  p_funcionario  uuid,
  p_tipo         public.tipo_marcacao,
  p_metodo       public.metodo_identificacao,
  p_foto_path    text,
  p_pin          text default null,
  p_confirmar    boolean default false
)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_d public.dispositivos := private.dispositivo_do_token(p_token);
  v_f public.funcionarios;
  v_filial public.filiais;
  v_e public.empresas;
  v_ultima timestamptz;
  v_m public.marcacoes;
begin
  if v_d.id is null then raise exception 'Tablet não autorizado.' using errcode = '42501'; end if;

  select * into v_f from public.funcionarios where id = p_funcionario and empresa_id = v_d.empresa_id and ativo;
  if not found then raise exception 'Funcionário não encontrado.' using errcode = 'P0001'; end if;

  select * into v_e from public.empresas where id = v_d.empresa_id;
  select * into v_filial from public.filiais where id = v_d.filial_id;

  if p_metodo = 'nome_foto' and coalesce((v_e.config_regras ->> 'exigir_pin_apos_nome')::boolean, false)
     and v_f.pin_hmac is distinct from private.hmac(v_e.id::text || ':' || coalesce(p_pin, '')) then
    raise exception 'PIN incorreto.' using errcode = 'P0001';
  end if;
  if p_foto_path is not null and p_foto_path not like v_e.id::text || '/%' then
    raise exception 'Foto inválida.' using errcode = 'P0001';
  end if;

  select max(data_hora) into v_ultima from public.marcacoes where funcionario_id = v_f.id;
  if not p_confirmar and v_ultima is not null and v_ultima > clock_timestamp() - interval '60 seconds' then
    return jsonb_build_object('status', 'recente',
      'segundos', extract(epoch from clock_timestamp() - v_ultima)::int);
  end if;

  v_m := private.registrar_marcacao(v_e.id, v_filial.id, v_f.id, v_d.id, p_tipo, p_metodo, p_foto_path, v_filial.fuso);
  update public.dispositivos set ultimo_heartbeat = now() where id = v_d.id;

  return jsonb_build_object(
    'status', 'ok',
    'marcacao', jsonb_build_object('id', v_m.id, 'nsr', v_m.nsr, 'tipo', v_m.tipo, 'data_hora', v_m.data_hora,
                                   'fuso', v_m.fuso, 'hash', v_m.hash),
    'funcionario', jsonb_build_object('nome', private.nome_curto(v_f.nome)),
    'empresa', jsonb_build_object('nome', coalesce(v_e.nome_fantasia, v_e.razao_social)),
    'filial', jsonb_build_object('nome', v_filial.nome)
  );
end;
$$;

-- Comprovante público (QR Code): só com o hash de 64 caracteres, impossível de adivinhar.
create or replace function public.comprovante_por_hash(p_hash text)
returns table (
  razao_social text, cnpj text, filial text, funcionario text, cpf_mascarado text,
  tipo public.tipo_marcacao, data_hora timestamptz, fuso text, nsr bigint, hash text
)
language sql stable security definer set search_path = '' as $$
  select e.razao_social, e.cnpj, fl.nome, f.nome, f.cpf_mascarado, m.tipo, m.data_hora, m.fuso, m.nsr, m.hash
    from public.marcacoes m
    join public.empresas e on e.id = m.empresa_id
    join public.filiais fl on fl.id = m.filial_id
    join public.funcionarios f on f.id = m.funcionario_id
   where p_hash ~ '^[0-9a-f]{64}$' and m.hash = p_hash;
$$;

-- -----------------------------------------------------------------------------
-- Permissões das funções
-- -----------------------------------------------------------------------------
revoke all on function public.criar_funcionario(uuid, uuid, text, text, text, text, text, date) from public, anon;
revoke all on function public.atualizar_funcionario(uuid, uuid, text, text, text, date, boolean) from public, anon;
revoke all on function public.redefinir_pin(uuid) from public, anon;
revoke all on function public.gerar_codigo_pareamento(uuid, uuid, text) from public, anon;
revoke all on function public.revogar_dispositivo(uuid) from public, anon;
revoke all on function public.verificar_cadeia_marcacoes(uuid) from public, anon;
grant execute on function public.criar_funcionario(uuid, uuid, text, text, text, text, text, date) to authenticated;
grant execute on function public.atualizar_funcionario(uuid, uuid, text, text, text, date, boolean) to authenticated;
grant execute on function public.redefinir_pin(uuid) to authenticated;
grant execute on function public.gerar_codigo_pareamento(uuid, uuid, text) to authenticated;
grant execute on function public.revogar_dispositivo(uuid) to authenticated;
grant execute on function public.verificar_cadeia_marcacoes(uuid) to authenticated, service_role;

-- Quiosque: somente o servidor.
revoke all on function public.quiosque_parear(text, text, text) from public, anon, authenticated;
revoke all on function public.quiosque_contexto(text) from public, anon, authenticated;
revoke all on function public.quiosque_funcionarios(text) from public, anon, authenticated;
revoke all on function public.quiosque_identificar_pin(text, text) from public, anon, authenticated;
revoke all on function public.quiosque_proxima(text, uuid) from public, anon, authenticated;
revoke all on function public.quiosque_registrar(text, uuid, public.tipo_marcacao, public.metodo_identificacao, text, text, boolean) from public, anon, authenticated;
grant execute on function public.quiosque_parear(text, text, text) to service_role;
grant execute on function public.quiosque_contexto(text) to service_role;
grant execute on function public.quiosque_funcionarios(text) to service_role;
grant execute on function public.quiosque_identificar_pin(text, text) to service_role;
grant execute on function public.quiosque_proxima(text, uuid) to service_role;
grant execute on function public.quiosque_registrar(text, uuid, public.tipo_marcacao, public.metodo_identificacao, text, text, boolean) to service_role;

revoke all on function public.comprovante_por_hash(text) from public;
grant execute on function public.comprovante_por_hash(text) to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Storage: selfies das batidas (PRIVADO). Caminho: <empresa>/<filial>/<AAAA-MM-DD>/<arquivo>
-- Upload só pelo servidor; leitura só por quem acessa a filial (via URL assinada).
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('selfies', 'selfies', false, 614400, array['image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy selfies_leitura on storage.objects for select to authenticated
  using (
    bucket_id = 'selfies'
    and private.pode_acessar_filial(
      ((storage.foldername(name))[1])::uuid,
      ((storage.foldername(name))[2])::uuid
    )
  );
