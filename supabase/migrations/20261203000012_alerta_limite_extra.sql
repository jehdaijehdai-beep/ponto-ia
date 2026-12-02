-- =============================================================================
-- Ponto.IA — Migration 012: aviso 30 min antes do limite de 2h extras
-- (Fase 2 / Módulo D, Parte 3)
--
--   * pg_cron a cada 5 min: procura quem está trabalhando AGORA (batida aberta)
--     em dia de trabalho e já passou de (previsto + 2h − 30 min). Grava um alerta
--     por funcionário por dia (nunca repete).
--   * Se houver alerta novo, o banco chama o painel (pg_net) em
--     /api/cron/alertas com um token guardado só no Vault. O painel confere o
--     token, pega os alertas pendentes (função só do service_role) e envia o push
--     pelos mesmos aparelhos e preferências das batidas.
--   * Endereço do painel no Vault ('ponto_app_url'): produção por padrão; o
--     seed local troca para o servidor de desenvolvimento.
-- =============================================================================

create extension if not exists pg_net;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'ponto_cron_token') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'ponto_cron_token', 'Ponto.IA: token das chamadas do agendador para o painel');
  end if;
  if not exists (select 1 from vault.secrets where name = 'ponto_app_url') then
    perform vault.create_secret('https://ponto-ia-eight.vercel.app', 'ponto_app_url', 'Ponto.IA: endereço do painel (sem barra no fim)');
  end if;
end $$;

-- Preferência: receber ou não os avisos de limite de hora extra
alter table public.preferencias_notificacao add column alertas_extra boolean not null default true;

create table public.alertas_jornada (
  id              bigint generated always as identity primary key,
  empresa_id      uuid not null references public.empresas(id) on delete cascade,
  funcionario_id  uuid not null,
  data            date not null,
  tipo            text not null check (tipo in ('limite_extra')),
  trabalhado_min  integer not null,
  limite_min      integer not null,
  limite_em       timestamptz not null,
  criado_em       timestamptz not null default now(),
  enviado_em      timestamptz,
  unique (funcionario_id, data, tipo),
  foreign key (empresa_id, funcionario_id) references public.funcionarios (empresa_id, id)
);
create index alertas_jornada_pendentes_idx on public.alertas_jornada (criado_em) where enviado_em is null;

alter table public.alertas_jornada enable row level security;
create policy alertas_jornada_select on public.alertas_jornada for select to authenticated
  using (exists (
    select 1 from public.funcionarios f
     where f.id = alertas_jornada.funcionario_id
       and private.pode_acessar_filial(f.empresa_id, f.filial_id)
  ));
revoke all on public.alertas_jornada from anon, authenticated;
grant select on public.alertas_jornada to authenticated;

-- -----------------------------------------------------------------------------
-- Detecção (a cada 5 min)
-- -----------------------------------------------------------------------------
create or replace function private.detectar_alertas_extra()
returns int
language plpgsql volatile security definer set search_path = '' as $$
declare
  f record; v_dia jsonb; v_prev int; v_marc int[]; v_agora int; v_trab int; i int; n int := 0; v_limite int; v_ok int;
begin
  for f in
    select fu.id, fu.empresa_id, fl.fuso,
           (now() at time zone fl.fuso)::date as hoje,
           (select j.dias from public.jornadas_funcionario j
             where j.funcionario_id = fu.id and j.vigente_desde <= (now() at time zone fl.fuso)::date
             order by j.vigente_desde desc, j.criado_em desc limit 1) as dias
      from public.funcionarios fu
      join public.filiais fl on fl.id = fu.filial_id
      join public.empresas e on e.id = fu.empresa_id and e.status = 'ativa'
     where fu.ativo
       and exists (select 1 from public.marcacoes m where m.funcionario_id = fu.id and m.data_hora > now() - interval '20 hours')
       and not exists (select 1 from public.alertas_jornada a where a.funcionario_id = fu.id and a.data = (now() at time zone fl.fuso)::date and a.tipo = 'limite_extra')
  loop
    continue when f.dias is null;
    v_dia := f.dias -> (extract(isodow from f.hoje)::int - 1);
    continue when v_dia is null or jsonb_typeof(v_dia) <> 'object';            -- folga: fora deste aviso
    continue when exists (select 1 from public.feriados fe where fe.data = f.hoje and fe.tipo = 'feriado'
                           and (fe.empresa_id is null or fe.empresa_id = f.empresa_id));
    v_prev := private.minutos_previstos(v_dia);
    continue when v_prev = 0;

    select coalesce(array_agg(extract(hour from (m.data_hora at time zone m.fuso))::int * 60 + extract(minute from (m.data_hora at time zone m.fuso))::int
                              order by m.data_hora), '{}')
      into v_marc
      from public.marcacoes m
     where m.funcionario_id = f.id and m.data_hora > now() - interval '20 hours'
       and (m.data_hora at time zone m.fuso)::date = f.hoje;
    continue when coalesce(array_length(v_marc, 1), 0) % 2 = 0;               -- só quem está trabalhando agora

    v_agora := extract(hour from (now() at time zone f.fuso))::int * 60 + extract(minute from (now() at time zone f.fuso))::int;
    v_marc := private.linha_do_tempo(v_marc || v_agora);
    v_trab := 0; i := 1;
    while i + 1 <= array_length(v_marc, 1) loop
      v_trab := v_trab + v_marc[i + 1] - v_marc[i];
      i := i + 2;
    end loop;

    v_limite := v_prev + 120;
    if v_trab >= v_limite - 30 and v_trab < v_limite + 60 then
      insert into public.alertas_jornada (empresa_id, funcionario_id, data, tipo, trabalhado_min, limite_min, limite_em)
      values (f.empresa_id, f.id, f.hoje, 'limite_extra', v_trab, v_limite, now() + make_interval(mins => v_limite - v_trab))
      on conflict do nothing;
      get diagnostics v_ok = row_count;
      n := n + v_ok;
    end if;
  end loop;
  return n;
end;
$$;

-- Chama o painel para enviar (só quando há alerta pendente).
create or replace function private.disparar_alertas()
returns int
language plpgsql volatile security definer set search_path = '' as $$
declare v_novos int; v_url text; v_token text;
begin
  v_novos := private.detectar_alertas_extra();
  if exists (select 1 from public.alertas_jornada where enviado_em is null) then
    select decrypted_secret into v_url from vault.decrypted_secrets where name = 'ponto_app_url';
    select decrypted_secret into v_token from vault.decrypted_secrets where name = 'ponto_cron_token';
    perform net.http_post(
      url := v_url || '/api/cron/alertas',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-ponto-cron', v_token),
      body := '{}'::jsonb,
      timeout_milliseconds := 10000
    );
  end if;
  return v_novos;
end;
$$;

revoke all on function private.detectar_alertas_extra(), private.disparar_alertas() from public, anon, authenticated;

select cron.schedule('ponto-alertas-extra', '*/5 * * * *', 'select private.disparar_alertas()');

-- -----------------------------------------------------------------------------
-- Funções usadas pelo painel (somente service_role)
-- -----------------------------------------------------------------------------
create or replace function public.cron_token_valido(p_token text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(length(p_token) = 64 and p_token = (select decrypted_secret from vault.decrypted_secrets where name = 'ponto_cron_token'), false);
$$;

-- Marca os alertas pendentes como enviados e devolve um destino (aparelho) por linha.
-- Alertas com mais de 2h sem envio são descartados (o aviso perdeu o sentido).
create or replace function public.alertas_para_enviar()
returns table (
  alerta_id bigint, empresa_id uuid, funcionario_id uuid, nome text, filial text, fuso text,
  limite_em timestamptz, usuario_id uuid, inscricao_id uuid, endpoint text, p256dh text, auth text, ocultar_nome boolean
)
language plpgsql volatile security definer set search_path = '' as $$
begin
  return query
  with marcados as (
    update public.alertas_jornada a set enviado_em = now()
     where a.enviado_em is null
    returning a.id, a.empresa_id, a.funcionario_id, a.limite_em, a.criado_em
  )
  select mk.id, mk.empresa_id, mk.funcionario_id, fu.nome, fl.nome, fl.fuso, mk.limite_em,
         ue.usuario_id, i.id, i.endpoint, i.p256dh, i.auth, coalesce(p.ocultar_nome, false)
    from marcados mk
    join public.funcionarios fu on fu.id = mk.funcionario_id
    join public.filiais fl on fl.id = fu.filial_id
    join public.usuarios_empresas ue on ue.empresa_id = mk.empresa_id and ue.ativo
    join public.inscricoes_push i on i.usuario_id = ue.usuario_id and i.empresa_id = mk.empresa_id
    left join public.preferencias_notificacao p on p.usuario_id = ue.usuario_id and p.empresa_id = mk.empresa_id
   where mk.criado_em > now() - interval '2 hours'
     and (ue.filiais_permitidas is null or fu.filial_id = any (ue.filiais_permitidas))
     and coalesce(p.alertas_extra, true)
     and not coalesce(
       case
         when p.silencio_inicio is null then false
         when p.silencio_inicio <= p.silencio_fim then (now() at time zone fl.fuso)::time >= p.silencio_inicio and (now() at time zone fl.fuso)::time < p.silencio_fim
         else (now() at time zone fl.fuso)::time >= p.silencio_inicio or (now() at time zone fl.fuso)::time < p.silencio_fim
       end, false);
end;
$$;

revoke all on function public.cron_token_valido(text), public.alertas_para_enviar() from public, anon, authenticated;
grant execute on function public.cron_token_valido(text), public.alertas_para_enviar() to service_role;
