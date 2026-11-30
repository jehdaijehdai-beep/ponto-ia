-- =============================================================================
-- Ponto.IA — Migration 002: proteção do login e gestão de sessões
--   * Bloqueio progressivo por conta e por IP (força bruta).
--   * O e-mail nunca é gravado em texto: guardamos um HMAC calculado no servidor.
--   * "Minhas sessões": listar e encerrar sessões do próprio usuário.
-- =============================================================================

create table private.tentativas_login (
  id          bigint generated always as identity primary key,
  email_hash  text not null check (length(email_hash) = 64),
  ip          text,
  sucesso     boolean not null,
  criado_em   timestamptz not null default now()
);
create index tentativas_login_email_idx on private.tentativas_login (email_hash, criado_em desc);
create index tentativas_login_ip_idx    on private.tentativas_login (ip, criado_em desc);

-- Situação do login antes de tentar autenticar.
--   falhas da conta desde o último sucesso (janela de 15 min):
--     >= 3  -> exige captcha
--     >= 5  -> bloqueado por 15 min
--   falhas do IP na janela >= 20 -> bloqueado
create or replace function public.login_status(p_email_hash text, p_ip text)
returns table (bloqueado boolean, exige_captcha boolean, falhas integer)
language sql
stable
security definer
set search_path = ''
as $$
  with ultima_ok as (
    select max(criado_em) as em
      from private.tentativas_login
     where email_hash = p_email_hash and sucesso
  ),
  conta as (
    select count(*)::int as n
      from private.tentativas_login t, ultima_ok u
     where t.email_hash = p_email_hash
       and not t.sucesso
       and t.criado_em > greatest(now() - interval '15 minutes', coalesce(u.em, '-infinity'))
  ),
  por_ip as (
    select count(*)::int as n
      from private.tentativas_login
     where p_ip is not null and ip = p_ip and not sucesso
       and criado_em > now() - interval '15 minutes'
  )
  select (conta.n >= 5 or por_ip.n >= 20),
         (conta.n >= 3 or por_ip.n >= 10),
         conta.n
    from conta, por_ip;
$$;

create or replace function public.registrar_tentativa_login(p_email_hash text, p_ip text, p_sucesso boolean)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into private.tentativas_login (email_hash, ip, sucesso)
  values (p_email_hash, nullif(p_ip, ''), p_sucesso);
$$;

-- Só o servidor (service_role) consulta e registra tentativas.
revoke all on function public.login_status(text, text) from public, anon, authenticated;
revoke all on function public.registrar_tentativa_login(text, text, boolean) from public, anon, authenticated;
grant execute on function public.login_status(text, text) to service_role;
grant execute on function public.registrar_tentativa_login(text, text, boolean) to service_role;

-- -----------------------------------------------------------------------------
-- Minhas sessões
-- -----------------------------------------------------------------------------
create or replace function public.minhas_sessoes()
returns table (
  id             uuid,
  criado_em      timestamptz,
  ultimo_uso_em  timestamptz,
  user_agent     text,
  ip             text,
  aal            text,
  atual          boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id,
         s.created_at,
         coalesce(s.refreshed_at::timestamptz, s.updated_at, s.created_at),
         s.user_agent,
         host(s.ip),
         s.aal::text,
         s.id::text = (auth.jwt() ->> 'session_id')
    from auth.sessions s
   where s.user_id = auth.uid()
     and (s.not_after is null or s.not_after > now())
   order by 3 desc;
$$;

create or replace function public.encerrar_sessao(p_sessao uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_apagadas int;
begin
  delete from auth.sessions where id = p_sessao and user_id = auth.uid();
  get diagnostics v_apagadas = row_count;
  if v_apagadas > 0 then
    insert into public.auditoria (usuario_id, acao, entidade, entidade_id)
    values (auth.uid(), 'encerrar_sessao', 'auth.sessions', p_sessao::text);
  end if;
  return v_apagadas > 0;
end;
$$;

revoke all on function public.minhas_sessoes() from public, anon;
revoke all on function public.encerrar_sessao(uuid) from public, anon;
grant execute on function public.minhas_sessoes() to authenticated;
grant execute on function public.encerrar_sessao(uuid) to authenticated;
