-- =============================================================================
-- Ponto.IA — Migration 015: regras de acesso do perfil "contador"
--
--   * Contador = escritório de contabilidade: SOMENTE LEITURA, com 2FA obrigatório.
--     Vê o necessário para a folha: funcionários (CPF mascarado), batidas, apuração,
--     banco de horas, atestados (sem o documento), feriados, salários e os
--     fechamentos (PDF e planilha).
--   * NÃO vê (minimização, LGPD art. 6º III): selfies, fotos de cadastro, termos de
--     consentimento de imagem, conferências de foto, documentos de atestado,
--     equipe, auditoria. Não recebe notificações de batida.
--   * NÃO escreve nada: todas as funções de escrita já exigem perfis específicos
--     (dono/admin/RH/gestor), que não incluem o contador.
-- =============================================================================

create or replace function private.eh_contador(p_empresa uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.perfil_na_empresa(p_empresa) = 'contador', false);
$$;
revoke all on function private.eh_contador(uuid) from public, anon;
grant execute on function private.eh_contador(uuid) to authenticated;

-- 2FA obrigatório e leitura da empresa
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
         ue.perfil in ('dono', 'admin', 'rh', 'contador')
    from public.usuarios_empresas ue
    join public.empresas e on e.id = ue.empresa_id
    left join public.empresa_branding b on b.empresa_id = e.id
   where ue.usuario_id = auth.uid()
     and ue.ativo
     and e.status = 'ativa'
   order by 2;
$$;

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
           when 'contador' then private.sessao_aal2()
           else false
         end
      or private.eh_super_admin();
$$;

-- Fotos e dados de imagem: fora do alcance do contador
drop policy selfies_leitura on storage.objects;
create policy selfies_leitura on storage.objects for select to authenticated
  using (
    bucket_id = 'selfies'
    and private.pode_acessar_filial(
      ((storage.foldername(name))[1])::uuid,
      ((storage.foldername(name))[2])::uuid
    )
    and not private.eh_contador(((storage.foldername(name))[1])::uuid)
  );

drop policy fotos_cadastro_leitura on storage.objects;
create policy fotos_cadastro_leitura on storage.objects for select to authenticated
  using (
    bucket_id = 'fotos-cadastro'
    and exists (
      select 1 from public.funcionarios f
       where f.id = ((storage.foldername(name))[2])::uuid
         and f.empresa_id = ((storage.foldername(name))[1])::uuid
         and private.pode_acessar_filial(f.empresa_id, f.filial_id)
    )
    and not private.eh_contador(((storage.foldername(name))[1])::uuid)
  );

drop policy consentimentos_select on public.consentimentos;
create policy consentimentos_select on public.consentimentos for select to authenticated
  using (exists (
    select 1 from public.funcionarios f
     where f.id = consentimentos.funcionario_id
       and private.pode_acessar_filial(f.empresa_id, f.filial_id)
  )
    and not private.eh_contador((select f.empresa_id from public.funcionarios f where f.id = consentimentos.funcionario_id))
  );

drop policy conferencias_select on public.conferencias_foto;
create policy conferencias_select on public.conferencias_foto for select to authenticated
  using (private.pode_acessar_filial(empresa_id, filial_id)
    and not private.eh_contador(empresa_id)
  );

-- Salário: dono/admin/RH (como antes) + contador da empresa
drop policy remuneracao_select on public.funcionarios_remuneracao;
create policy remuneracao_select on public.funcionarios_remuneracao for select to authenticated
  using (
    private.pode_gerir_funcionario(funcionario_id)
    or exists (
      select 1 from public.funcionarios f
       where f.id = funcionarios_remuneracao.funcionario_id
         and private.tem_perfil(f.empresa_id, array['contador']::public.perfil_usuario[])
         and private.pode_acessar_filial(f.empresa_id, f.filial_id)
    )
  );

-- Fechamentos: contador lê e baixa (fechar, reabrir e gerar continuam com dono/admin/RH)
drop policy fechamentos_select on public.fechamentos_mensais;
create policy fechamentos_select on public.fechamentos_mensais for select to authenticated
  using (private.tem_perfil(empresa_id, array['dono','admin','rh','contador']::public.perfil_usuario[]));
drop policy fechamentos_documentos_select on public.fechamentos_documentos;
create policy fechamentos_documentos_select on public.fechamentos_documentos for select to authenticated
  using (private.tem_perfil(empresa_id, array['dono','admin','rh','contador']::public.perfil_usuario[]));
drop policy fechamentos_leitura on storage.objects;
create policy fechamentos_leitura on storage.objects for select to authenticated
  using (bucket_id = 'fechamentos'
         and private.tem_perfil(((storage.foldername(name))[1])::uuid, array['dono','admin','rh','contador']::public.perfil_usuario[]));

-- Conferência de foto da batida: só quem vê as fotos (o contador não vê, logo não confere)
create or replace function public.conferir_batida(p_marcacao uuid, p_status public.status_conferencia, p_comentario text default null)
returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_m public.marcacoes;
begin
  select * into v_m from public.marcacoes where id = p_marcacao;
  if not found or not private.pode_acessar_filial(v_m.empresa_id, v_m.filial_id) or private.eh_contador(v_m.empresa_id) then
    raise exception 'Sem permissão para esta batida.' using errcode = '42501';
  end if;
  insert into public.conferencias_foto (marcacao_id, empresa_id, filial_id, status, comentario, conferido_por, conferido_em)
  values (v_m.id, v_m.empresa_id, v_m.filial_id, p_status, nullif(trim(p_comentario), ''), auth.uid(), now())
  on conflict (marcacao_id) do update
    set status = excluded.status, comentario = excluded.comentario,
        conferido_por = excluded.conferido_por, conferido_em = excluded.conferido_em;
end;
$$;

-- Notificações: contador nunca recebe avisos de batida nem de hora extra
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
    join public.usuarios_empresas ue on ue.empresa_id = m.empresa_id and ue.ativo and ue.perfil <> 'contador'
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
    join public.usuarios_empresas ue on ue.empresa_id = mk.empresa_id and ue.ativo and ue.perfil <> 'contador'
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
