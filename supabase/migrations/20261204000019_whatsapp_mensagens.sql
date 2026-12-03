-- =============================================================================
-- Ponto.IA — Migration 019: mensagens automáticas do WhatsApp (Fase 6 / Módulo G, Parte 2)
--
--   * Opções por empresa: cartão da batida para o funcionário, lembrete na véspera
--     da folga e aviso de batida em dia de folga (todas ligadas por padrão; só vão
--     para quem autorizou e quando o número da empresa está conectado).
--   * Cada pessoa do painel pode receber os alertas também no próprio WhatsApp
--     (número + opções nas preferências de notificação; vale o horário de silêncio).
--   * enfileirar_whatsapp: única porta de entrada da fila para o servidor
--     (service_role); confere se a empresa está conectada e evita duplicar.
--   * Lembrete da véspera: todo dia às 21:00 UTC (18:00 em Brasília), para quem
--     trabalha hoje e folga amanhã (folga fixa da jornada, folga da escala ou feriado).
-- =============================================================================

alter table public.whatsapp_config
  add column cartao_funcionario boolean not null default true,
  add column lembrete_folga boolean not null default true,
  add column aviso_folga boolean not null default true;

create or replace function public.salvar_opcoes_whatsapp(p_empresa uuid, p_cartao boolean, p_lembrete boolean, p_aviso boolean)
returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.tem_perfil(p_empresa, array['dono','admin']::public.perfil_usuario[]) then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  update public.whatsapp_config
     set cartao_funcionario = coalesce(p_cartao, true), lembrete_folga = coalesce(p_lembrete, true), aviso_folga = coalesce(p_aviso, true)
   where empresa_id = p_empresa;
end;
$$;
revoke all on function public.salvar_opcoes_whatsapp(uuid, boolean, boolean, boolean) from public, anon;
grant execute on function public.salvar_opcoes_whatsapp(uuid, boolean, boolean, boolean) to authenticated;

-- WhatsApp de quem usa o painel (o próprio usuário cadastra o próprio número)
alter table public.preferencias_notificacao
  add column whatsapp_numero text check (whatsapp_numero ~ '^55[1-9][0-9][0-9]{8,9}$'),
  add column whatsapp_alertas boolean not null default true,
  add column whatsapp_batidas boolean not null default false;

-- Porta de entrada da fila (servidor). Devolve o id ou null se não for enfileirada.
create or replace function public.enfileirar_whatsapp(
  p_empresa uuid, p_destino text, p_tipo text, p_texto text, p_referencia text,
  p_funcionario uuid default null, p_usuario uuid default null
)
returns bigint
language plpgsql volatile security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not exists (select 1 from public.whatsapp_config where empresa_id = p_empresa and ativo and status = 'conectado') then
    return null;
  end if;
  if p_destino !~ '^[0-9]{12,13}$' then return null; end if;
  insert into public.whatsapp_mensagens (empresa_id, funcionario_id, usuario_id, destino, tipo, texto, referencia)
  values (p_empresa, p_funcionario, p_usuario, p_destino, left(p_tipo, 40), left(p_texto, 4000), left(p_referencia, 100))
  on conflict (empresa_id, tipo, referencia) do nothing
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.enfileirar_whatsapp(uuid, text, text, text, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.enfileirar_whatsapp(uuid, text, text, text, text, uuid, uuid) to service_role;

-- -----------------------------------------------------------------------------
-- Lembrete na véspera da folga
-- -----------------------------------------------------------------------------
-- Folga no dia? (jornada sem horário, folga da escala ou feriado nacional/da empresa/da filial)
create or replace function private.eh_folga(p_func uuid, p_data date)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select (j.dias -> (extract(isodow from p_data)::int - 1)) is null
        or jsonb_typeof(j.dias -> (extract(isodow from p_data)::int - 1)) <> 'object'
        or exists (select 1 from public.escala_folgas ef where ef.funcionario_id = p_func and ef.data = p_data)
        or exists (select 1 from public.feriados fe join public.funcionarios fu on fu.id = p_func
                    where fe.data = p_data and fe.tipo = 'feriado'
                      and (fe.empresa_id is null or (fe.empresa_id = fu.empresa_id and (fe.filial_id is null or fe.filial_id = fu.filial_id))))
      from public.jornadas_funcionario j
     where j.funcionario_id = p_func and j.vigente_desde <= p_data
     order by j.vigente_desde desc, j.criado_em desc limit 1
  ), false);
$$;
revoke all on function private.eh_folga(uuid, date) from public, anon, authenticated;

create or replace function private.enfileirar_lembretes_folga(p_hoje date default null)
returns int
language plpgsql volatile security definer set search_path = '' as $$
declare
  f record; v_hoje date; v_amanha date; n int := 0;
  v_dias constant text[] := array['segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado', 'domingo'];
begin
  for f in
    select fu.id, fu.empresa_id, fu.nome, fu.whatsapp, fl.fuso
      from public.funcionarios fu
      join public.filiais fl on fl.id = fu.filial_id
      join public.whatsapp_config c on c.empresa_id = fu.empresa_id and c.ativo and c.status = 'conectado' and c.lembrete_folga
     where fu.ativo and fu.whatsapp is not null and fu.whatsapp_optin_em is not null
  loop
    v_hoje := coalesce(p_hoje, (now() at time zone f.fuso)::date);
    v_amanha := v_hoje + 1;
    continue when not exists (select 1 from public.jornadas_funcionario j where j.funcionario_id = f.id and j.vigente_desde <= v_amanha);
    continue when private.eh_folga(f.id, v_hoje) or not private.eh_folga(f.id, v_amanha);
    if public.enfileirar_whatsapp(
         f.empresa_id, f.whatsapp, 'folga_amanha',
         format(E'🏖️ *Amanhã é sua folga*, %s!\n%s, %s. Bom descanso 😊',
                split_part(f.nome, ' ', 1), initcap(v_dias[extract(isodow from v_amanha)::int]), to_char(v_amanha, 'DD/MM')),
         'folga-' || f.id::text || '-' || v_amanha::text, f.id, null) is not null then
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;
revoke all on function private.enfileirar_lembretes_folga(date) from public, anon, authenticated;
select cron.schedule('ponto-whatsapp-folga-amanha', '0 21 * * *', 'select private.enfileirar_lembretes_folga()');
