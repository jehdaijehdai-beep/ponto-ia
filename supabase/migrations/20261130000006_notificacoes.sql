-- =============================================================================
-- Ponto.IA — Migration 006: notificações push (Web Push) a cada batida
--
--   * Cada usuário inscreve os próprios aparelhos (celular/computador).
--   * Preferências por usuário e empresa: ligar/desligar, ocultar nome e
--     horário de silêncio (no fuso da filial da batida).
--   * Só recebe quem tem acesso à filial da batida (respeita filiais_permitidas).
--   * Destinatários e log só são acessados pelo servidor (service_role).
-- =============================================================================

create table public.inscricoes_push (
  id               uuid primary key default gen_random_uuid(),
  usuario_id       uuid not null references public.usuarios(id) on delete cascade,
  empresa_id       uuid not null references public.empresas(id) on delete cascade,
  endpoint         text not null check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  p256dh           text not null check (length(p256dh) between 40 and 200),
  auth             text not null check (length(auth) between 10 and 100),
  descricao        text check (length(descricao) <= 120),
  criado_em        timestamptz not null default now(),
  ultimo_envio_em  timestamptz,
  unique (empresa_id, endpoint)
);
create index inscricoes_push_usuario_idx on public.inscricoes_push (usuario_id, empresa_id);

alter table public.inscricoes_push enable row level security;
create policy inscricoes_select on public.inscricoes_push for select to authenticated
  using (usuario_id = auth.uid());
create policy inscricoes_insert on public.inscricoes_push for insert to authenticated
  with check (usuario_id = auth.uid() and private.pode_acessar_empresa(empresa_id));
create policy inscricoes_delete on public.inscricoes_push for delete to authenticated
  using (usuario_id = auth.uid());
revoke all on public.inscricoes_push from anon;
revoke update, truncate on public.inscricoes_push from authenticated;

create table public.preferencias_notificacao (
  usuario_id       uuid not null references public.usuarios(id) on delete cascade,
  empresa_id       uuid not null references public.empresas(id) on delete cascade,
  batidas          boolean not null default true,
  ocultar_nome     boolean not null default false,
  silencio_inicio  time,
  silencio_fim     time,
  atualizado_em    timestamptz not null default now(),
  primary key (usuario_id, empresa_id),
  check ((silencio_inicio is null) = (silencio_fim is null))
);
create trigger preferencias_atualizado_em before update on public.preferencias_notificacao
  for each row execute function private.definir_atualizado_em();

alter table public.preferencias_notificacao enable row level security;
create policy preferencias_select on public.preferencias_notificacao for select to authenticated
  using (usuario_id = auth.uid());
create policy preferencias_insert on public.preferencias_notificacao for insert to authenticated
  with check (usuario_id = auth.uid() and private.pode_acessar_empresa(empresa_id));
create policy preferencias_update on public.preferencias_notificacao for update to authenticated
  using (usuario_id = auth.uid())
  with check (usuario_id = auth.uid() and private.pode_acessar_empresa(empresa_id));
revoke all on public.preferencias_notificacao from anon;
revoke delete, truncate on public.preferencias_notificacao from authenticated;

-- Log dos envios (somente inserção; só o servidor escreve e lê).
create table public.notificacoes_log (
  id           bigint generated always as identity primary key,
  empresa_id   uuid not null references public.empresas(id) on delete cascade,
  usuario_id   uuid,
  marcacao_id  uuid references public.marcacoes(id) on delete restrict,
  tipo         text not null,
  status       text not null check (status in ('enviado', 'falhou', 'expirado')),
  enviado_em   timestamptz not null default now()
);
create index notificacoes_log_empresa_idx on public.notificacoes_log (empresa_id, enviado_em desc);
create trigger notificacoes_log_imutavel before update or delete on public.notificacoes_log
  for each row execute function private.bloquear_alteracao();
alter table public.notificacoes_log enable row level security;
revoke all on public.notificacoes_log from anon, authenticated;

-- Aparelhos que devem receber a notificação de uma batida.
create or replace function public.destinatarios_batida(p_marcacao uuid)
returns table (
  inscricao_id  uuid,
  usuario_id    uuid,
  endpoint      text,
  p256dh        text,
  auth          text,
  ocultar_nome  boolean
)
language sql stable security definer set search_path = '' as $$
  with m as (
    select mc.empresa_id, mc.filial_id, (mc.data_hora at time zone mc.fuso)::time as hora_local
      from public.marcacoes mc where mc.id = p_marcacao
  )
  select i.id, i.usuario_id, i.endpoint, i.p256dh, i.auth, coalesce(p.ocultar_nome, false)
    from m
    join public.usuarios_empresas ue on ue.empresa_id = m.empresa_id and ue.ativo
    join public.empresas e on e.id = m.empresa_id and e.status = 'ativa'
    join public.inscricoes_push i on i.usuario_id = ue.usuario_id and i.empresa_id = m.empresa_id
    left join public.preferencias_notificacao p on p.usuario_id = ue.usuario_id and p.empresa_id = m.empresa_id
   where (ue.filiais_permitidas is null or m.filial_id = any (ue.filiais_permitidas))
     and coalesce(p.batidas, true)
     and not coalesce(
       case
         when p.silencio_inicio is null then false
         when p.silencio_inicio <= p.silencio_fim then m.hora_local >= p.silencio_inicio and m.hora_local < p.silencio_fim
         else m.hora_local >= p.silencio_inicio or m.hora_local < p.silencio_fim  -- atravessa a meia-noite
       end, false);
$$;

revoke all on function public.destinatarios_batida(uuid) from public, anon, authenticated;
grant execute on function public.destinatarios_batida(uuid) to service_role;
grant select, insert on public.notificacoes_log to service_role;
grant select, update, delete on public.inscricoes_push to service_role;
