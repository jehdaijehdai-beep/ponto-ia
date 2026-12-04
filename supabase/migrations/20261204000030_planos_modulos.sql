-- Ponto.IA — Painel Evolution, Etapa C (docs/PLANO-PAINEL-EVOLUTION.md): planos, limites, módulos e WhatsApp centralizado.
--   * Planos com limites de funcionários ativos, filiais e tablets, e módulos (WhatsApp e Aparência do login).
--     Cálculo de horas, banco de horas, escala e fiscalização ficam em todos os planos (a lei e a conta dependem deles).
--   * Por cliente, a Evolution pode ajustar os limites e ligar/desligar módulos (exceção ao plano).
--   * No limite, o cadastro novo é recusado com aviso. Nada que já existe é apagado ou desativado.
--   * Módulo WhatsApp desligado: nenhuma mensagem nova entra na fila. Aparência desligada: login com a marca padrão.
--   * WhatsApp centralizado: a Evolution guarda o servidor e o token principal da UAZAPI (Vault) e cria a
--     instância de cada cliente. O cliente só lê o QR Code e escolhe as mensagens automáticas.

-- -----------------------------------------------------------------------------
-- 1) Catálogo de planos (da plataforma, não de um cliente)
-- -----------------------------------------------------------------------------
create table public.planos (
  id                   text primary key check (id ~ '^[a-z0-9][a-z0-9-]{1,29}$'),
  nome                 text not null check (length(trim(nome)) between 2 and 60),
  limite_funcionarios  integer check (limite_funcionarios between 1 and 100000),
  limite_filiais       integer check (limite_filiais between 1 and 10000),
  limite_tablets       integer check (limite_tablets between 1 and 10000),
  whatsapp             boolean not null default false,
  aparencia            boolean not null default false,
  ativo                boolean not null default true,
  ordem                integer not null default 0,
  criado_em            timestamptz not null default now(),
  atualizado_em        timestamptz not null default now()
);
comment on table public.planos is 'Planos da plataforma (limites null = sem limite). Mantidos pela Evolution.';
create trigger planos_atualizado_em before update on public.planos
  for each row execute function private.definir_atualizado_em();
create trigger planos_auditoria after insert or update on public.planos
  for each row execute function private.auditar();

alter table public.planos enable row level security;
-- Catálogo sem dado sensível: quem está logado pode ver (o cliente vê o nome e os limites do próprio plano).
create policy planos_select on public.planos for select to authenticated using (true);
revoke all on public.planos from anon, authenticated;
grant select on public.planos to authenticated;

insert into public.planos (id, nome, limite_funcionarios, limite_filiais, limite_tablets, whatsapp, aparencia, ordem) values
  ('essencial',    'Essencial',    20,   1,    1,    false, false, 1),
  ('profissional', 'Profissional', 50,   3,    3,    true,  true,  2),
  ('empresarial',  'Empresarial',  null, null, null, true,  true,  3);

-- Clientes que já existem ficam no plano sem limites (nada muda para eles).
alter table public.empresas alter column plano set default 'empresarial';
update public.empresas set plano = 'empresarial' where plano not in (select id from public.planos);
alter table public.empresas add constraint empresas_plano_fk foreign key (plano) references public.planos(id);

-- Ajustes por cliente (null = vale o do plano)
alter table public.empresas
  add column limite_funcionarios integer check (limite_funcionarios between 1 and 100000),
  add column limite_filiais      integer check (limite_filiais between 1 and 10000),
  add column limite_tablets      integer check (limite_tablets between 1 and 10000),
  add column whatsapp_liberado   boolean,
  add column aparencia_liberada  boolean;

-- O histórico da situação passa a registrar as mudanças de plano.
alter table public.empresas_situacao_historico drop constraint empresas_situacao_historico_acao_check;
alter table public.empresas_situacao_historico add constraint empresas_situacao_historico_acao_check
  check (acao in ('cadastro', 'liberar', 'suspender', 'reativar', 'teste', 'plano'));

-- -----------------------------------------------------------------------------
-- 2) Recursos efetivos de um cliente (plano + ajustes)
-- -----------------------------------------------------------------------------
create or replace function private.recursos_empresa(p_empresa uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'plano', p.id, 'nome_plano', p.nome,
    'limite_funcionarios', coalesce(e.limite_funcionarios, p.limite_funcionarios),
    'limite_filiais',      coalesce(e.limite_filiais, p.limite_filiais),
    'limite_tablets',      coalesce(e.limite_tablets, p.limite_tablets),
    'whatsapp',  coalesce(e.whatsapp_liberado, p.whatsapp),
    'aparencia', coalesce(e.aparencia_liberada, p.aparencia),
    'ajustes', jsonb_strip_nulls(jsonb_build_object(
      'limite_funcionarios', e.limite_funcionarios, 'limite_filiais', e.limite_filiais, 'limite_tablets', e.limite_tablets,
      'whatsapp', e.whatsapp_liberado, 'aparencia', e.aparencia_liberada))
  )
    from public.empresas e join public.planos p on p.id = e.plano
   where e.id = p_empresa;
$$;
revoke all on function private.recursos_empresa(uuid) from public, anon, authenticated;

create or replace function private.modulo_liberado(p_empresa uuid, p_modulo text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((private.recursos_empresa(p_empresa) ->> p_modulo)::boolean, false);
$$;
revoke all on function private.modulo_liberado(uuid, text) from public, anon, authenticated;

-- Plano do cliente, para o painel dele (mostra limites e esconde o que não está no plano).
create or replace function public.meu_plano(p_empresa uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.pode_acessar_empresa(p_empresa) then raise exception 'Sem permissão.' using errcode = '42501'; end if;
  return private.recursos_empresa(p_empresa) - 'ajustes' || jsonb_build_object(
    'funcionarios', (select count(*) from public.funcionarios where empresa_id = p_empresa and ativo),
    'filiais',      (select count(*) from public.filiais where empresa_id = p_empresa and ativo),
    'tablets',      (select count(*) from public.dispositivos where empresa_id = p_empresa and ativo and revogado_em is null));
end;
$$;
revoke all on function public.meu_plano(uuid) from public, anon;
grant execute on function public.meu_plano(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 3) Limites aplicados no banco (cadastro novo ou reativação)
-- -----------------------------------------------------------------------------
create or replace function private.conferir_limite_plano()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_limite int;
  v_uso int;
  v_o_que text;
begin
  -- Na alteração, só conta quando um cadastro desativado volta a ficar ativo.
  if tg_op = 'UPDATE' then
    if not (new.ativo and not old.ativo) then return new; end if;
  end if;
  if tg_table_name = 'funcionarios' then
    v_limite := (private.recursos_empresa(new.empresa_id) ->> 'limite_funcionarios')::int;
    select count(*) into v_uso from public.funcionarios where empresa_id = new.empresa_id and ativo and id <> new.id;
    v_o_que := 'funcionários ativos';
  elsif tg_table_name = 'filiais' then
    v_limite := (private.recursos_empresa(new.empresa_id) ->> 'limite_filiais')::int;
    select count(*) into v_uso from public.filiais where empresa_id = new.empresa_id and ativo and id <> new.id;
    v_o_que := 'filiais';
  else -- dispositivos e códigos de pareamento
    v_limite := (private.recursos_empresa(new.empresa_id) ->> 'limite_tablets')::int;
    select count(*) into v_uso from public.dispositivos where empresa_id = new.empresa_id and ativo and revogado_em is null;
    v_o_que := 'tablets';
  end if;
  if v_limite is not null and v_uso >= v_limite then
    raise exception 'Seu plano permite até % %. Para ampliar, fale com a Evolution Automation.', v_limite, v_o_que using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.conferir_limite_plano() from public, anon, authenticated;

create trigger funcionarios_limite_plano before insert or update of ativo on public.funcionarios
  for each row execute function private.conferir_limite_plano();
create trigger filiais_limite_plano before insert or update of ativo on public.filiais
  for each row execute function private.conferir_limite_plano();
create trigger codigos_pareamento_limite_plano before insert on private.codigos_pareamento
  for each row execute function private.conferir_limite_plano();
create trigger dispositivos_limite_plano before insert on public.dispositivos
  for each row execute function private.conferir_limite_plano();

-- -----------------------------------------------------------------------------
-- 4) Módulos: WhatsApp desligado não enfileira; Aparência desligada usa a marca padrão no login
-- -----------------------------------------------------------------------------
create or replace function private.whatsapp_so_com_modulo()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not private.modulo_liberado(new.empresa_id, 'whatsapp') then return null; end if;
  return new;
end;
$$;
revoke all on function private.whatsapp_so_com_modulo() from public, anon, authenticated;
create trigger whatsapp_mensagens_modulo before insert on public.whatsapp_mensagens
  for each row execute function private.whatsapp_so_com_modulo();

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
         case when m.ok then b.logo_path end,
         case when m.ok then b.imagem_fundo_path end,
         case when m.ok then b.cor_primaria else '#0b4d31' end,
         case when m.ok then b.cor_texto_primaria else '#FFFFFF' end,
         case when m.ok then b.mensagem_login end
    from public.empresa_branding b
    join public.empresas e on e.id = b.empresa_id
    cross join lateral (select private.modulo_liberado(e.id, 'aparencia') as ok) m
   where b.slug = lower(p_slug)::extensions.citext
     and e.status = 'ativa';
$$;

-- -----------------------------------------------------------------------------
-- 5) WhatsApp centralizado na Evolution
-- -----------------------------------------------------------------------------
-- Servidor e token principal (admintoken) da UAZAPI da Evolution, no Vault.
create or replace function public.evolution_salvar_uazapi(p_servidor text, p_admintoken text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_url text := rtrim(trim(coalesce(p_servidor, '')), '/');
  v_id uuid;
begin
  perform private.exigir_evolution();
  if v_url !~ '^https://[a-zA-Z0-9.-]+(:[0-9]{2,5})?$' then
    raise exception 'Endereço do servidor inválido (use https://...).' using errcode = 'P0001';
  end if;
  select id into v_id from vault.secrets where name = 'ponto_uazapi_servidor';
  if v_id is null then perform vault.create_secret(v_url, 'ponto_uazapi_servidor', 'Ponto.IA: servidor UAZAPI da Evolution');
  else perform vault.update_secret(v_id, v_url); end if;
  if p_admintoken is not null and length(trim(p_admintoken)) > 0 then
    if length(trim(p_admintoken)) not between 8 and 300 then raise exception 'Token inválido.' using errcode = 'P0001'; end if;
    select id into v_id from vault.secrets where name = 'ponto_uazapi_admintoken';
    if v_id is null then perform vault.create_secret(trim(p_admintoken), 'ponto_uazapi_admintoken', 'Ponto.IA: token principal da UAZAPI da Evolution');
    else perform vault.update_secret(v_id, trim(p_admintoken)); end if;
  elsif not exists (select 1 from vault.secrets where name = 'ponto_uazapi_admintoken') then
    raise exception 'Informe o token principal (admintoken).' using errcode = 'P0001';
  end if;
  insert into public.auditoria (usuario_id, acao, entidade, entidade_id) values (auth.uid(), 'salvar_uazapi', 'plataforma', 'uazapi');
end;
$$;

-- Situação da configuração (sem o token) — para a tela.
create or replace function public.evolution_uazapi_situacao()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.exigir_evolution();
  return jsonb_build_object(
    'servidor', (select decrypted_secret from vault.decrypted_secrets where name = 'ponto_uazapi_servidor'),
    'tem_token', exists (select 1 from vault.secrets where name = 'ponto_uazapi_admintoken'));
end;
$$;

-- Credenciais para o servidor do site chamar a UAZAPI (nunca vão para o navegador).
create or replace function public.evolution_uazapi_credenciais()
returns table (servidor text, admintoken text) language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.exigir_evolution();
  return query
    select (select decrypted_secret from vault.decrypted_secrets where name = 'ponto_uazapi_servidor'),
           (select decrypted_secret from vault.decrypted_secrets where name = 'ponto_uazapi_admintoken');
end;
$$;

-- Guarda a instância criada para o cliente (token da instância vai para o Vault).
create or replace function public.evolution_salvar_instancia(p_empresa uuid, p_token text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_seg private.whatsapp_segredos;
  v_id uuid;
  v_url text := (select decrypted_secret from vault.decrypted_secrets where name = 'ponto_uazapi_servidor');
begin
  perform private.exigir_evolution();
  if v_url is null then raise exception 'Configure o servidor da UAZAPI primeiro.' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.empresas where id = p_empresa and status <> 'cancelada') then
    raise exception 'Cliente não encontrado.' using errcode = 'P0001';
  end if;
  if length(trim(coalesce(p_token, ''))) not between 8 and 300 then raise exception 'Token inválido.' using errcode = 'P0001'; end if;
  select * into v_seg from private.whatsapp_segredos where empresa_id = p_empresa;
  if v_seg.empresa_id is null then
    v_id := vault.create_secret(trim(p_token), 'ponto_wa_token_' || p_empresa::text, 'Ponto.IA: token UAZAPI da empresa');
    insert into private.whatsapp_segredos (empresa_id, token_secret_id, webhook_segredo)
    values (p_empresa, v_id, encode(extensions.gen_random_bytes(24), 'hex'));
  else
    perform vault.update_secret(v_seg.token_secret_id, trim(p_token));
  end if;
  insert into public.whatsapp_config (empresa_id, servidor_url, status)
  values (p_empresa, v_url, 'desconectado')
  on conflict (empresa_id) do update set servidor_url = excluded.servidor_url, status = 'desconectado', numero = null;
end;
$$;

-- Segredo do webhook da instância (para a Evolution configurar o aviso de entregue/lido).
create or replace function public.evolution_whatsapp_webhook(p_empresa uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.exigir_evolution();
  return (select webhook_segredo from private.whatsapp_segredos where empresa_id = p_empresa);
end;
$$;

-- O painel do cliente não mostra mais servidor/token (isso é da Evolution). A função antiga continua
-- existindo para quem já tinha configurado a própria UAZAPI.

-- -----------------------------------------------------------------------------
-- 6) Planos no painel Evolution
-- -----------------------------------------------------------------------------
create or replace function public.evolution_salvar_plano(
  p_id text, p_nome text, p_limite_funcionarios integer, p_limite_filiais integer, p_limite_tablets integer,
  p_whatsapp boolean, p_aparencia boolean, p_ativo boolean default true
)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.exigir_evolution();
  if p_id !~ '^[a-z0-9][a-z0-9-]{1,29}$' then
    raise exception 'Código do plano inválido: use letras minúsculas, números e hífen.' using errcode = 'P0001';
  end if;
  if not p_ativo and exists (select 1 from public.empresas where plano = p_id and status <> 'cancelada') then
    raise exception 'Há clientes neste plano. Troque o plano deles antes de desativar.' using errcode = 'P0001';
  end if;
  insert into public.planos (id, nome, limite_funcionarios, limite_filiais, limite_tablets, whatsapp, aparencia, ativo, ordem)
  values (p_id, trim(p_nome), p_limite_funcionarios, p_limite_filiais, p_limite_tablets, p_whatsapp, p_aparencia, p_ativo,
          coalesce((select max(ordem) + 1 from public.planos), 1))
  on conflict (id) do update set nome = excluded.nome, limite_funcionarios = excluded.limite_funcionarios,
    limite_filiais = excluded.limite_filiais, limite_tablets = excluded.limite_tablets,
    whatsapp = excluded.whatsapp, aparencia = excluded.aparencia, ativo = excluded.ativo;
end;
$$;

create or replace function public.evolution_planos()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.exigir_evolution();
  return coalesce((
    select jsonb_agg(to_jsonb(p) || jsonb_build_object(
             'clientes', (select count(*) from public.empresas e where e.plano = p.id and e.status <> 'cancelada')) order by p.ordem, p.nome)
      from public.planos p), '[]'::jsonb);
end;
$$;

-- Plano, limites e módulos de um cliente (com motivo no histórico).
create or replace function public.evolution_definir_plano(
  p_empresa uuid, p_plano text,
  p_limite_funcionarios integer, p_limite_filiais integer, p_limite_tablets integer,
  p_whatsapp boolean, p_aparencia boolean, p_motivo text
)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_e public.empresas;
begin
  perform private.exigir_evolution();
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Informe o motivo.' using errcode = 'P0001'; end if;
  select * into v_e from public.empresas where id = p_empresa for update;
  if v_e.id is null or v_e.status = 'cancelada' then raise exception 'Cliente não encontrado.' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.planos where id = p_plano and (ativo or id = v_e.plano)) then
    raise exception 'Plano inválido.' using errcode = 'P0001';
  end if;
  update public.empresas
     set plano = p_plano, limite_funcionarios = p_limite_funcionarios, limite_filiais = p_limite_filiais,
         limite_tablets = p_limite_tablets, whatsapp_liberado = p_whatsapp, aparencia_liberada = p_aparencia
   where id = p_empresa;
  insert into public.empresas_situacao_historico (empresa_id, acao, status, teste_ate, motivo, autor_id)
  values (p_empresa, 'plano', v_e.status, v_e.teste_ate,
          (select nome from public.planos where id = p_plano) || ': ' || trim(p_motivo), auth.uid());
end;
$$;

-- Cadastro passa a receber o plano.
drop function public.evolution_criar_cliente(text, text, text, text, integer, text);
create function public.evolution_criar_cliente(
  p_razao_social  text,
  p_nome_fantasia text,
  p_cnpj          text,
  p_slug          text,
  p_dias_teste    integer,
  p_plano         text default 'essencial',
  p_filial        text default 'Matriz'
)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  v_cnpj text := regexp_replace(coalesce(p_cnpj, ''), '\D', '', 'g');
  v_slug text := lower(trim(coalesce(p_slug, '')));
  v_teste date;
  v_id uuid;
begin
  perform private.exigir_evolution();
  if not private.cnpj_valido(v_cnpj) then raise exception 'CNPJ inválido.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.empresas where cnpj = v_cnpj) then
    raise exception 'Já existe um cliente com este CNPJ.' using errcode = 'P0001';
  end if;
  if v_slug !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'
     or v_slug in ('admin','app','www','api','auth','login','static','suporte','status','mail','evolution','painel','meu-ponto','quiosque') then
    raise exception 'Endereço do login inválido: use de 3 a 40 letras minúsculas, números e hífen.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.empresa_branding where slug = v_slug) then
    raise exception 'Este endereço do login já está em uso.' using errcode = 'P0001';
  end if;
  if p_dias_teste is not null and (p_dias_teste < 0 or p_dias_teste > 90) then
    raise exception 'Período de teste: de 0 a 90 dias.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.planos where id = p_plano and ativo) then
    raise exception 'Plano inválido.' using errcode = 'P0001';
  end if;
  v_teste := case when coalesce(p_dias_teste, 0) > 0 then (now() at time zone 'America/Sao_Paulo')::date + p_dias_teste end;

  insert into public.empresas (razao_social, nome_fantasia, cnpj, status, teste_ate, plano)
  values (trim(p_razao_social), nullif(trim(coalesce(p_nome_fantasia, '')), ''), v_cnpj, 'ativa', v_teste, p_plano)
  returning id into v_id;
  insert into public.filiais (empresa_id, nome, cnpj) values (v_id, coalesce(nullif(trim(p_filial), ''), 'Matriz'), v_cnpj);
  insert into public.empresa_branding (empresa_id, slug) values (v_id, v_slug);
  insert into public.empresas_situacao_historico (empresa_id, acao, status, teste_ate, motivo, autor_id)
  values (v_id, 'cadastro', 'ativa', v_teste,
          case when v_teste is null then 'Cliente cadastrado e liberado' else 'Cliente cadastrado em teste' end
          || ' (plano ' || (select nome from public.planos where id = p_plano) || ')', auth.uid());
  return v_id;
end;
$$;

-- Ficha do cliente ganha o plano, os recursos e a situação do WhatsApp.
create or replace function public.evolution_cliente(p_empresa uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_e public.empresas;
begin
  perform private.exigir_evolution();
  select * into v_e from public.empresas where id = p_empresa;
  if v_e.id is null then return null; end if;
  return jsonb_build_object(
    'id', v_e.id, 'razao_social', v_e.razao_social, 'nome_fantasia', v_e.nome_fantasia, 'cnpj', v_e.cnpj,
    'slug', (select slug::text from public.empresa_branding where empresa_id = v_e.id),
    'status', v_e.status, 'teste_ate', v_e.teste_ate, 'plano', v_e.plano, 'criado_em', v_e.criado_em,
    'uso', private.uso_empresa(v_e.id),
    'recursos', private.recursos_empresa(v_e.id),
    'whatsapp', (select jsonb_build_object('status', c.status, 'conectado_numero', c.numero is not null, 'atualizado_em', c.atualizado_em)
                   from public.whatsapp_config c where c.empresa_id = v_e.id),
    'usuarios', coalesce((
      select jsonb_agg(jsonb_build_object(
               'nome', u.nome, 'email', u.email::text, 'perfil', ue.perfil, 'ativo', ue.ativo,
               'tem_2fa', exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified'),
               'ultimo_acesso', (select last_sign_in_at from auth.users au where au.id = u.id))
             order by ue.perfil, u.nome)
        from public.usuarios_empresas ue join public.usuarios u on u.id = ue.usuario_id
       where ue.empresa_id = v_e.id), '[]'::jsonb),
    'historico', coalesce((
      select jsonb_agg(jsonb_build_object('acao', h.acao, 'status', h.status, 'teste_ate', h.teste_ate, 'motivo', h.motivo,
                                          'autor', coalesce(nullif(u.nome, ''), u.email::text), 'criado_em', h.criado_em)
             order by h.criado_em desc, h.id desc)
        from public.empresas_situacao_historico h left join public.usuarios u on u.id = h.autor_id
       where h.empresa_id = v_e.id), '[]'::jsonb)
  );
end;
$$;

-- Alerta de cliente acima do limite (ex.: limite reduzido depois do cadastro).
create or replace function public.evolution_clientes()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.exigir_evolution();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', e.id, 'razao_social', e.razao_social, 'nome_fantasia', e.nome_fantasia, 'cnpj', e.cnpj,
             'slug', b.slug::text, 'status', e.status, 'teste_ate', e.teste_ate, 'plano', e.plano,
             'nome_plano', (select nome from public.planos where id = e.plano), 'criado_em', e.criado_em,
             'uso', private.uso_empresa(e.id),
             'dono', (select u.email::text from public.usuarios_empresas ue join public.usuarios u on u.id = ue.usuario_id
                       where ue.empresa_id = e.id and ue.perfil = 'dono' and ue.ativo order by ue.criado_em limit 1))
           order by coalesce(e.nome_fantasia, e.razao_social))
      from public.empresas e
      left join public.empresa_branding b on b.empresa_id = e.id), '[]'::jsonb);
end;
$$;

revoke all on function public.evolution_salvar_uazapi(text, text) from public, anon;
revoke all on function public.evolution_uazapi_situacao() from public, anon;
revoke all on function public.evolution_uazapi_credenciais() from public, anon;
revoke all on function public.evolution_salvar_instancia(uuid, text) from public, anon;
revoke all on function public.evolution_whatsapp_webhook(uuid) from public, anon;
revoke all on function public.evolution_salvar_plano(text, text, integer, integer, integer, boolean, boolean, boolean) from public, anon;
revoke all on function public.evolution_planos() from public, anon;
revoke all on function public.evolution_definir_plano(uuid, text, integer, integer, integer, boolean, boolean, text) from public, anon;
revoke all on function public.evolution_criar_cliente(text, text, text, text, integer, text, text) from public, anon;
grant execute on function public.evolution_salvar_uazapi(text, text) to authenticated;
grant execute on function public.evolution_uazapi_situacao() to authenticated;
grant execute on function public.evolution_uazapi_credenciais() to authenticated;
grant execute on function public.evolution_salvar_instancia(uuid, text) to authenticated;
grant execute on function public.evolution_whatsapp_webhook(uuid) to authenticated;
grant execute on function public.evolution_salvar_plano(text, text, integer, integer, integer, boolean, boolean, boolean) to authenticated;
grant execute on function public.evolution_planos() to authenticated;
grant execute on function public.evolution_definir_plano(uuid, text, integer, integer, integer, boolean, boolean, text) to authenticated;
grant execute on function public.evolution_criar_cliente(text, text, text, text, integer, text, text) to authenticated;
