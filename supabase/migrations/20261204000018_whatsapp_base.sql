-- =============================================================================
-- Ponto.IA — Migration 018: base do WhatsApp (Fase 6 / Módulo G, Parte 1)
--
--   * Provedor: UAZAPI (NÃO é a API oficial da Meta: risco de bloqueio do número;
--     decisão do dono do produto em 30/11/2026). O sistema fala com um ADAPTADOR,
--     para trocar pela API oficial depois sem refazer nada.
--   * Token da instância guardado SÓ no Vault; nenhum usuário lê. O painel usa uma
--     função exclusiva do service_role para chamar a UAZAPI.
--   * Aceite do funcionário (LGPD): número + consentimento tipo 'whatsapp' na tabela
--     imutável de consentimentos; revogar apaga o número.
--   * Fila de mensagens com reenvio (1, 5, 15 min; até 4 tentativas), controle de
--     velocidade por empresa e status entregue/lido pelo webhook. O pg_cron chama o
--     painel a cada minuto quando há mensagem na fila (mesmo token do Vault dos alertas).
-- =============================================================================

create table public.whatsapp_config (
  empresa_id          uuid primary key references public.empresas(id) on delete cascade,
  provedor            text not null default 'uazapi' check (provedor in ('uazapi')),
  servidor_url        text not null check (servidor_url ~ '^https://[a-zA-Z0-9.-]+(:[0-9]{2,5})?$'),
  numero              text check (numero ~ '^[0-9]{10,15}$'),
  status              text not null default 'desconectado' check (status in ('desconectado', 'conectando', 'conectado')),
  ativo               boolean not null default true,
  limite_por_minuto   integer not null default 10 check (limite_por_minuto between 1 and 30),
  atualizado_em       timestamptz not null default now()
);
create trigger whatsapp_config_atualizado_em before update on public.whatsapp_config
  for each row execute function private.definir_atualizado_em();
create trigger whatsapp_config_auditoria after insert or update on public.whatsapp_config
  for each row execute function private.auditar();

alter table public.whatsapp_config enable row level security;
create policy whatsapp_config_select on public.whatsapp_config for select to authenticated
  using (private.tem_perfil(empresa_id, array['dono','admin']::public.perfil_usuario[]));
revoke all on public.whatsapp_config from anon, authenticated;
grant select on public.whatsapp_config to authenticated;

-- Segredos (fora do alcance de qualquer usuário)
create table private.whatsapp_segredos (
  empresa_id       uuid primary key references public.empresas(id) on delete cascade,
  token_secret_id  uuid not null,       -- vault.secrets.id com o token da instância
  webhook_segredo  text not null check (webhook_segredo ~ '^[0-9a-f]{48}$')
);

-- Salvar/trocar servidor e token (dono/admin com 2FA). O token vai direto para o Vault.
create or replace function public.salvar_whatsapp_config(p_empresa uuid, p_servidor_url text, p_token text)
returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_seg private.whatsapp_segredos; v_id uuid; v_url text := rtrim(trim(coalesce(p_servidor_url, '')), '/');
begin
  if not private.tem_perfil(p_empresa, array['dono','admin']::public.perfil_usuario[]) then
    raise exception 'Sem permissão para configurar o WhatsApp.' using errcode = '42501';
  end if;
  if v_url !~ '^https://[a-zA-Z0-9.-]+(:[0-9]{2,5})?$' then
    raise exception 'Endereço do servidor inválido (use https://...).' using errcode = 'P0001';
  end if;
  select * into v_seg from private.whatsapp_segredos where empresa_id = p_empresa;
  if p_token is not null and length(trim(p_token)) > 0 then
    if length(trim(p_token)) not between 8 and 300 then raise exception 'Token inválido.' using errcode = 'P0001'; end if;
    if v_seg.empresa_id is null then
      v_id := vault.create_secret(trim(p_token), 'ponto_wa_token_' || p_empresa::text, 'Ponto.IA: token UAZAPI da empresa');
      insert into private.whatsapp_segredos (empresa_id, token_secret_id, webhook_segredo)
      values (p_empresa, v_id, encode(extensions.gen_random_bytes(24), 'hex'));
    else
      perform vault.update_secret(v_seg.token_secret_id, trim(p_token));
    end if;
  elsif v_seg.empresa_id is null then
    raise exception 'Informe o token da instância.' using errcode = 'P0001';
  end if;
  insert into public.whatsapp_config (empresa_id, servidor_url, status)
  values (p_empresa, v_url, 'desconectado')
  on conflict (empresa_id) do update set servidor_url = excluded.servidor_url, status = 'desconectado', numero = null;
end;
$$;

-- Status vindo do provedor (o painel consulta a UAZAPI e grava aqui).
create or replace function public.atualizar_whatsapp_status(p_empresa uuid, p_status text, p_numero text)
returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.tem_perfil(p_empresa, array['dono','admin']::public.perfil_usuario[]) then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  update public.whatsapp_config
     set status = case when p_status in ('desconectado', 'conectando', 'conectado') then p_status else 'desconectado' end,
         numero = case when p_numero ~ '^[0-9]{10,15}$' then p_numero else null end
   where empresa_id = p_empresa;
end;
$$;

-- Credenciais para o servidor do painel (somente service_role).
create or replace function public.whatsapp_credenciais(p_empresa uuid)
returns table (servidor_url text, token text, webhook_segredo text)
language sql stable security definer set search_path = '' as $$
  select c.servidor_url, ds.decrypted_secret, s.webhook_segredo
    from public.whatsapp_config c
    join private.whatsapp_segredos s on s.empresa_id = c.empresa_id
    join vault.decrypted_secrets ds on ds.id = s.token_secret_id
   where c.empresa_id = p_empresa;
$$;

revoke all on function public.salvar_whatsapp_config(uuid, text, text), public.atualizar_whatsapp_status(uuid, text, text) from public, anon;
grant execute on function public.salvar_whatsapp_config(uuid, text, text), public.atualizar_whatsapp_status(uuid, text, text) to authenticated;
revoke all on function public.whatsapp_credenciais(uuid) from public, anon, authenticated;
grant execute on function public.whatsapp_credenciais(uuid) to service_role;

-- -----------------------------------------------------------------------------
-- Aceite do funcionário (LGPD)
-- -----------------------------------------------------------------------------
alter table public.consentimentos drop constraint consentimentos_tipo_check;
alter table public.consentimentos add constraint consentimentos_tipo_check check (tipo in ('imagem_biometria', 'whatsapp'));
alter table public.funcionarios
  add column whatsapp text check (whatsapp ~ '^[0-9]{12,13}$'),
  add column whatsapp_optin_em timestamptz,
  add constraint funcionarios_whatsapp_optin check ((whatsapp is null) = (whatsapp_optin_em is null));
-- O painel lê o número; a gravação é só pela função abaixo.
create or replace function public.registrar_whatsapp_funcionario(p_funcionario uuid, p_numero text, p_aceite boolean)
returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_f public.funcionarios; v_num text := regexp_replace(coalesce(p_numero, ''), '\D', '', 'g');
begin
  if not private.pode_gerir_funcionario(p_funcionario) then
    raise exception 'Sem permissão para alterar este funcionário.' using errcode = '42501';
  end if;
  select * into v_f from public.funcionarios where id = p_funcionario;
  if p_aceite then
    if length(v_num) in (10, 11) then v_num := '55' || v_num; end if;   -- DDD + número → +55
    if v_num !~ '^55[1-9][0-9][0-9]{8,9}$' then
      raise exception 'Número de WhatsApp inválido. Use DDD + número (ex.: 85 99999-9999).' using errcode = 'P0001';
    end if;
    update public.funcionarios set whatsapp = v_num, whatsapp_optin_em = now() where id = p_funcionario;
    insert into public.consentimentos (empresa_id, funcionario_id, tipo, aceito, forma, versao_termo, registrado_por)
    values (v_f.empresa_id, v_f.id, 'whatsapp', true, 'termo_assinado', 'whatsapp-2026-12-v1', auth.uid());
  else
    update public.funcionarios set whatsapp = null, whatsapp_optin_em = null where id = p_funcionario;
    insert into public.consentimentos (empresa_id, funcionario_id, tipo, aceito, forma, versao_termo, registrado_por)
    values (v_f.empresa_id, v_f.id, 'whatsapp', false, 'revogacao', 'whatsapp-2026-12-v1', auth.uid());
    update public.whatsapp_mensagens set status = 'cancelado', erro = 'Consentimento revogado'
     where funcionario_id = p_funcionario and status = 'pendente';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Fila de mensagens
-- -----------------------------------------------------------------------------
create table public.whatsapp_mensagens (
  id                bigint generated always as identity primary key,
  empresa_id        uuid not null references public.empresas(id) on delete cascade,
  funcionario_id    uuid,
  usuario_id        uuid,
  destino           text not null check (destino ~ '^[0-9]{10,15}$'),
  tipo              text not null check (length(tipo) between 2 and 40),
  texto             text not null check (length(texto) between 1 and 4000),
  referencia        text check (length(referencia) <= 100),
  status            text not null default 'pendente' check (status in ('pendente', 'enviando', 'enviado', 'entregue', 'lido', 'falhou', 'cancelado')),
  tentativas        integer not null default 0,
  proximo_envio_em  timestamptz not null default now(),
  provedor_id       text check (length(provedor_id) <= 200),
  erro              text check (length(erro) <= 500),
  criado_em         timestamptz not null default now(),
  enviado_em        timestamptz,
  entregue_em       timestamptz,
  lido_em           timestamptz,
  unique (empresa_id, tipo, referencia)
);
create index whatsapp_fila_idx on public.whatsapp_mensagens (proximo_envio_em) where status = 'pendente';
create index whatsapp_mensagens_empresa_idx on public.whatsapp_mensagens (empresa_id, criado_em desc);
create index whatsapp_mensagens_provedor_idx on public.whatsapp_mensagens (provedor_id) where provedor_id is not null;

alter table public.whatsapp_mensagens enable row level security;
create policy whatsapp_mensagens_select on public.whatsapp_mensagens for select to authenticated
  using (private.tem_perfil(empresa_id, array['dono','admin']::public.perfil_usuario[]));
revoke all on public.whatsapp_mensagens from anon, authenticated;
grant select on public.whatsapp_mensagens to authenticated;

-- Mensagem de teste (dono/admin)
create or replace function public.enfileirar_whatsapp_teste(p_empresa uuid, p_numero text)
returns bigint
language plpgsql volatile security definer set search_path = '' as $$
declare v_num text := regexp_replace(coalesce(p_numero, ''), '\D', '', 'g'); v_id bigint;
begin
  if not private.tem_perfil(p_empresa, array['dono','admin']::public.perfil_usuario[]) then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.whatsapp_config where empresa_id = p_empresa and status = 'conectado') then
    raise exception 'Conecte o WhatsApp antes de enviar o teste.' using errcode = 'P0001';
  end if;
  if length(v_num) in (10, 11) then v_num := '55' || v_num; end if;
  if v_num !~ '^[0-9]{12,13}$' then raise exception 'Número inválido. Use DDD + número.' using errcode = 'P0001'; end if;
  insert into public.whatsapp_mensagens (empresa_id, usuario_id, destino, tipo, texto, referencia)
  values (p_empresa, auth.uid(), v_num, 'teste',
          '✅ *Ponto.IA* — mensagem de teste. Se você recebeu, o WhatsApp da empresa está funcionando.',
          'teste-' || extract(epoch from clock_timestamp())::bigint)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.enfileirar_whatsapp_teste(uuid, text) from public, anon;
grant execute on function public.enfileirar_whatsapp_teste(uuid, text) to authenticated;

-- Reserva um lote para envio, respeitando o limite por minuto de cada empresa (service_role).
create or replace function public.whatsapp_reservar_lote(p_max integer default 30)
returns table (id bigint, empresa_id uuid, destino text, texto text, tentativas integer)
language plpgsql volatile security definer set search_path = '' as $$
begin
  -- mensagens presas em "enviando" há mais de 5 min voltam para a fila
  update public.whatsapp_mensagens m set status = 'pendente'
   where m.status = 'enviando' and m.proximo_envio_em < now() - interval '5 minutes';
  return query
  with candidatas as (
    select m.id, m.empresa_id,
           row_number() over (partition by m.empresa_id order by m.proximo_envio_em, m.id) as ordem,
           c.limite_por_minuto
             - (select count(*) from public.whatsapp_mensagens x
                 where x.empresa_id = m.empresa_id and x.enviado_em > now() - interval '1 minute') as vagas
      from public.whatsapp_mensagens m
      join public.whatsapp_config c on c.empresa_id = m.empresa_id and c.ativo and c.status = 'conectado'
     where m.status = 'pendente' and m.proximo_envio_em <= now()
  ),
  escolhidas as (
    select c.id from candidatas c where c.ordem <= c.vagas order by c.id limit p_max
  )
  update public.whatsapp_mensagens m
     set status = 'enviando', tentativas = m.tentativas + 1, proximo_envio_em = now()
    from escolhidas e
   where m.id = e.id
  returning m.id, m.empresa_id, m.destino, m.texto, m.tentativas;
end;
$$;

-- Resultado do envio (service_role): sucesso ou nova tentativa com espera crescente.
create or replace function public.whatsapp_resultado(p_id bigint, p_ok boolean, p_provedor_id text, p_erro text, p_definitivo boolean default false)
returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_t int;
begin
  select tentativas into v_t from public.whatsapp_mensagens where id = p_id;
  if p_ok then
    update public.whatsapp_mensagens set status = 'enviado', provedor_id = left(p_provedor_id, 200), enviado_em = now(), erro = null where id = p_id;
  elsif p_definitivo or v_t >= 4 then
    update public.whatsapp_mensagens set status = 'falhou', erro = left(p_erro, 500) where id = p_id;
  else
    update public.whatsapp_mensagens
       set status = 'pendente', erro = left(p_erro, 500),
           proximo_envio_em = now() + case v_t when 1 then interval '1 minute' when 2 then interval '5 minutes' else interval '15 minutes' end
     where id = p_id;
  end if;
end;
$$;

-- Webhook (service_role): confere o segredo da URL e avança o status (nunca volta).
create or replace function public.whatsapp_webhook_status(p_segredo text, p_ids text[], p_estado text)
returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare v_empresa uuid; v_n int;
begin
  select empresa_id into v_empresa from private.whatsapp_segredos where webhook_segredo = p_segredo;
  if v_empresa is null then return -1; end if;
  if lower(p_estado) in ('delivered', 'deliveryack', 'server_ack') then
    update public.whatsapp_mensagens set status = 'entregue', entregue_em = coalesce(entregue_em, now())
     where empresa_id = v_empresa and provedor_id = any (p_ids) and status in ('enviando', 'enviado');
  elsif lower(p_estado) in ('read', 'played') then
    update public.whatsapp_mensagens set status = 'lido', lido_em = now(), entregue_em = coalesce(entregue_em, now())
     where empresa_id = v_empresa and provedor_id = any (p_ids) and status in ('enviando', 'enviado', 'entregue');
  else
    return 0;
  end if;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function public.whatsapp_reservar_lote(integer), public.whatsapp_resultado(bigint, boolean, text, text, boolean),
  public.whatsapp_webhook_status(text, text[], text) from public, anon, authenticated;
grant execute on function public.whatsapp_reservar_lote(integer), public.whatsapp_resultado(bigint, boolean, text, text, boolean),
  public.whatsapp_webhook_status(text, text[], text) to service_role;
revoke all on function public.registrar_whatsapp_funcionario(uuid, text, boolean) from public, anon;
grant execute on function public.registrar_whatsapp_funcionario(uuid, text, boolean) to authenticated;

-- Agendador: a cada minuto, se houver mensagem vencida na fila, chama o painel.
create or replace function private.disparar_whatsapp()
returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_url text; v_token text;
begin
  if not exists (select 1 from public.whatsapp_mensagens where status = 'pendente' and proximo_envio_em <= now()) then return; end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'ponto_app_url';
  select decrypted_secret into v_token from vault.decrypted_secrets where name = 'ponto_cron_token';
  perform net.http_post(
    url := v_url || '/api/cron/whatsapp',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-ponto-cron', v_token),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
end;
$$;
revoke all on function private.disparar_whatsapp() from public, anon, authenticated;
select cron.schedule('ponto-whatsapp-fila', '* * * * *', 'select private.disparar_whatsapp()');

-- O painel vê só SE o funcionário aceitou; o número aparece mascarado para quem gerencia o funcionário.
grant select (whatsapp_optin_em) on public.funcionarios to authenticated;
create or replace function public.whatsapp_funcionario_mascarado(p_funcionario uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case when private.pode_gerir_funcionario(p_funcionario) and f.whatsapp is not null
              then '+' || substr(f.whatsapp, 1, 2) || ' ' || substr(f.whatsapp, 3, 2) || ' ' || repeat('•', length(f.whatsapp) - 8) || '-' || right(f.whatsapp, 4)
         end
    from public.funcionarios f where f.id = p_funcionario;
$$;
revoke all on function public.whatsapp_funcionario_mascarado(uuid) from public, anon;
grant execute on function public.whatsapp_funcionario_mascarado(uuid) to authenticated;
