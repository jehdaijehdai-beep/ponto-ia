-- =============================================================================
-- Ponto.IA — Migration 021: portal do funcionário, Parte 2 (Fase 7 / Módulo H)
--
--   * Assinatura eletrônica do espelho: depois que a empresa FECHA o mês, o
--     funcionário confere no portal e escolhe "concordo" ou "não concordo"
--     (com o motivo). Fica gravado, sem possibilidade de alteração: quando,
--     de onde e a impressão digital (SHA-256) do conteúdo assinado (apuração
--     do mês + hashes das batidas). Se o mês for reaberto e fechado de novo,
--     a assinatura antiga deixa de valer e o funcionário assina outra vez.
--   * O PDF do fechamento mostra a assinatura de cada espelho.
--   * Atestado pelo celular: o funcionário envia a foto; entra como PENDENTE
--     para o RH aprovar (só depois de aprovado entra no cálculo). O documento
--     é dado de saúde: o funcionário envia, mas só dono/admin/RH abrem.
-- =============================================================================

create table public.espelhos_assinaturas (
  id              bigint generated always as identity primary key,
  empresa_id      uuid not null references public.empresas(id) on delete restrict,
  funcionario_id  uuid not null,
  fechamento_id   uuid not null references public.fechamentos_mensais(id) on delete restrict,
  competencia     date not null,
  fechado_em      timestamptz not null,               -- qual fechamento foi assinado
  decisao         text not null check (decisao in ('concordo', 'discordo')),
  comentario      text check (length(comentario) <= 500),
  hash_conteudo   text not null check (hash_conteudo ~ '^[0-9a-f]{64}$'),
  ip              text check (length(ip) <= 64),
  user_agent      text check (length(user_agent) <= 300),
  usuario_id      uuid,
  assinado_em     timestamptz not null default now(),
  foreign key (empresa_id, funcionario_id) references public.funcionarios (empresa_id, id),
  unique (fechamento_id, funcionario_id, fechado_em),
  check (decisao = 'concordo' or length(trim(coalesce(comentario, ''))) >= 10)
);
create index espelhos_assinaturas_func_idx on public.espelhos_assinaturas (funcionario_id, competencia);

create trigger espelhos_assinaturas_imutavel before update or delete on public.espelhos_assinaturas
  for each row execute function private.bloquear_alteracao();
create trigger espelhos_assinaturas_sem_truncate before truncate on public.espelhos_assinaturas
  for each statement execute function private.bloquear_alteracao();
create trigger espelhos_assinaturas_auditoria after insert on public.espelhos_assinaturas
  for each row execute function private.auditar();

alter table public.espelhos_assinaturas enable row level security;
create policy espelhos_assinaturas_select on public.espelhos_assinaturas for select to authenticated
  using (exists (
    select 1 from public.funcionarios f
     where f.id = espelhos_assinaturas.funcionario_id
       and private.tem_perfil(f.empresa_id, array['dono','admin','rh','contador']::public.perfil_usuario[])
       and private.pode_acessar_filial(f.empresa_id, f.filial_id)
  ));
revoke all on public.espelhos_assinaturas from anon, authenticated;
grant select (id, empresa_id, funcionario_id, fechamento_id, competencia, fechado_em, decisao, comentario, hash_conteudo, assinado_em)
  on public.espelhos_assinaturas to authenticated;

-- Impressão digital do espelho de um mês (apuração + hashes das batidas, em ordem).
create or replace function private.hash_espelho(p_func uuid, p_competencia date)
returns text language sql stable security definer set search_path = '' as $$
  select private.sha256(
    coalesce((
      select string_agg(concat_ws('|', a.data, a.previsto_min, a.trabalhado_min, a.saldo_min, a.extra_min, a.extra_repouso_min,
                                  a.devido_min, a.noturno_min, a.atraso_min, a.falta, a.situacao), ';' order by a.data)
        from public.apuracao_diaria a
       where a.funcionario_id = p_func
         and a.data between p_competencia and (p_competencia + interval '1 month - 1 day')::date), '')
    || '#' ||
    coalesce((
      select string_agg(m.hash, ';' order by m.nsr)
        from public.marcacoes m
       where m.funcionario_id = p_func
         and m.data_hora >= (p_competencia::timestamp - interval '1 day') at time zone 'UTC'
         and m.data_hora < ((p_competencia + interval '1 month')::timestamp + interval '1 day') at time zone 'UTC'
         and (m.data_hora at time zone m.fuso)::date between p_competencia and (p_competencia + interval '1 month - 1 day')::date), ''));
$$;
revoke all on function private.hash_espelho(uuid, date) from public, anon, authenticated;

-- Assinatura válida = feita sobre o fechamento atual (mesmo fechado_em) de um mês fechado.
create or replace function private.assinatura_valida(p_func uuid, p_competencia date)
returns public.espelhos_assinaturas language sql stable security definer set search_path = '' as $$
  select s.*
    from public.espelhos_assinaturas s
    join public.fechamentos_mensais fm on fm.id = s.fechamento_id and fm.status = 'fechado' and fm.fechado_em = s.fechado_em
   where s.funcionario_id = p_func and s.competencia = p_competencia
   order by s.id desc limit 1;
$$;
revoke all on function private.assinatura_valida(uuid, date) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Funcionário
-- -----------------------------------------------------------------------------
-- Meses fechados (últimos 12) em que ele tem espelho, com a assinatura válida.
create or replace function public.meus_espelhos()
returns table (competencia date, fechado_em timestamptz, decisao text, comentario text, assinado_em timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_func uuid := private.meu_funcionario(); v_empresa uuid;
begin
  if v_func is null then raise exception 'Sem acesso.' using errcode = '42501'; end if;
  select empresa_id into v_empresa from public.funcionarios where id = v_func;
  return query
    select fm.competencia, fm.fechado_em, s.decisao, s.comentario, s.assinado_em
      from public.fechamentos_mensais fm
      left join lateral (select * from private.assinatura_valida(v_func, fm.competencia)) s on s.id is not null
     where fm.empresa_id = v_empresa and fm.status = 'fechado'
       and fm.competencia >= (date_trunc('month', current_date) - interval '12 months')::date
       and exists (select 1 from public.apuracao_diaria a
                    where a.funcionario_id = v_func
                      and a.data between fm.competencia and (fm.competencia + interval '1 month - 1 day')::date)
     order by fm.competencia desc;
end;
$$;
revoke all on function public.meus_espelhos() from public, anon;
grant execute on function public.meus_espelhos() to authenticated;

create or replace function public.assinar_espelho(p_competencia date, p_decisao text, p_comentario text default null, p_ip text default null, p_user_agent text default null)
returns timestamptz
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_func uuid := private.meu_funcionario();
  v_f public.funcionarios;
  v_fm public.fechamentos_mensais;
  v_comp date := date_trunc('month', p_competencia)::date;
  v_em timestamptz;
begin
  if v_func is null then raise exception 'Sem acesso.' using errcode = '42501'; end if;
  if p_decisao not in ('concordo', 'discordo') then raise exception 'Escolha concordo ou não concordo.' using errcode = 'P0001'; end if;
  if p_decisao = 'discordo' and length(trim(coalesce(p_comentario, ''))) < 10 then
    raise exception 'Conte o que está errado (mínimo 10 letras).' using errcode = 'P0001';
  end if;
  select * into v_f from public.funcionarios where id = v_func;
  select * into v_fm from public.fechamentos_mensais where empresa_id = v_f.empresa_id and competencia = v_comp for update;
  if v_fm.id is null or v_fm.status <> 'fechado' then
    raise exception 'Este mês ainda não foi fechado pela empresa.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.apuracao_diaria a where a.funcionario_id = v_func
                  and a.data between v_comp and (v_comp + interval '1 month - 1 day')::date) then
    raise exception 'Não há espelho seu neste mês.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.espelhos_assinaturas s where s.fechamento_id = v_fm.id and s.funcionario_id = v_func and s.fechado_em = v_fm.fechado_em) then
    raise exception 'Você já respondeu este espelho.' using errcode = 'P0001';
  end if;
  insert into public.espelhos_assinaturas (empresa_id, funcionario_id, fechamento_id, competencia, fechado_em, decisao, comentario, hash_conteudo, ip, user_agent, usuario_id)
  values (v_f.empresa_id, v_func, v_fm.id, v_comp, v_fm.fechado_em, p_decisao, nullif(left(trim(coalesce(p_comentario, '')), 500), ''),
          private.hash_espelho(v_func, v_comp), left(nullif(p_ip, ''), 64), left(nullif(p_user_agent, ''), 300), auth.uid())
  returning assinado_em into v_em;
  return v_em;
end;
$$;
revoke all on function public.assinar_espelho(date, text, text, text, text) from public, anon;
grant execute on function public.assinar_espelho(date, text, text, text, text) to authenticated;

-- Marca o que veio do Meu ponto (o RH vê "enviado pelo funcionário").
alter table public.tratamentos add column enviado_pelo_funcionario boolean not null default false;
create or replace view public.tratamentos_situacao with (security_invoker = true) as
select t.id, t.empresa_id, t.funcionario_id, t.tipo, t.data_inicio, t.data_fim, t.dia_inteiro, t.minutos, t.motivo, t.anexo_path,
       t.criado_por, t.criado_em,
       coalesce(d.status, 'pendente') as status,
       d.comentario as comentario_decisao,
       d.decidido_por,
       d.decidido_em,
       t.enviado_pelo_funcionario
  from public.tratamentos t
  left join lateral (
    select status, comentario, decidido_por, decidido_em
      from public.tratamentos_decisoes x
     where x.tratamento_id = t.id
     order by x.id desc
     limit 1
  ) d on true;

-- Atestado/declaração enviado pelo funcionário (fica pendente para o RH aprovar).
create or replace function public.enviar_atestado(p_tipo text, p_inicio date, p_fim date, p_minutos integer, p_motivo text, p_anexo_path text)
returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare v_func uuid := private.meu_funcionario(); v_f public.funcionarios; v_id uuid;
begin
  if v_func is null then raise exception 'Sem acesso.' using errcode = '42501'; end if;
  if p_tipo not in ('atestado', 'declaracao') then raise exception 'Tipo inválido.' using errcode = 'P0001'; end if;
  if p_inicio is null or p_fim is null or p_fim < p_inicio or p_fim - p_inicio > 60
     or p_inicio < current_date - 60 or p_fim > current_date + 60 then
    raise exception 'Confira as datas (até 60 dias para trás).' using errcode = 'P0001';
  end if;
  select * into v_f from public.funcionarios where id = v_func;
  if p_anexo_path is null or p_anexo_path not like v_f.empresa_id::text || '/' || v_f.id::text || '/%'
     or not exists (select 1 from storage.objects o where o.bucket_id = 'anexos-tratamentos' and o.name = p_anexo_path) then
    raise exception 'Envie a foto do documento.' using errcode = 'P0001';
  end if;
  if private.periodo_tem_mes_fechado(v_f.empresa_id, p_inicio, p_fim) then
    raise exception 'Esse período já foi fechado pela empresa. Entregue o documento ao RH.' using errcode = 'P0001';
  end if;
  insert into public.tratamentos (empresa_id, funcionario_id, tipo, data_inicio, data_fim, dia_inteiro, minutos, motivo, anexo_path, criado_por, enviado_pelo_funcionario)
  values (v_f.empresa_id, v_f.id, p_tipo, p_inicio, p_fim, p_minutos is null,
          case when p_minutos is null then null else p_minutos end,
          nullif(left(trim(coalesce(p_motivo, '')), 300), ''), p_anexo_path, auth.uid(), true)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.enviar_atestado(text, date, date, integer, text, text) from public, anon;
grant execute on function public.enviar_atestado(text, date, date, integer, text, text) to authenticated;

-- Os últimos atestados/abonos do funcionário (sem o documento).
create or replace function public.meus_atestados()
returns table (id uuid, tipo text, data_inicio date, data_fim date, dia_inteiro boolean, minutos integer, status text, comentario_decisao text, criado_em timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_func uuid := private.meu_funcionario();
begin
  if v_func is null then raise exception 'Sem acesso.' using errcode = '42501'; end if;
  return query
    select t.id, t.tipo, t.data_inicio, t.data_fim, t.dia_inteiro, t.minutos, t.status, t.comentario_decisao, t.criado_em
      from public.tratamentos_situacao t
     where t.funcionario_id = v_func and t.tipo in ('atestado', 'declaracao', 'abono', 'licenca')
     order by t.criado_em desc limit 20;
end;
$$;
revoke all on function public.meus_atestados() from public, anon;
grant execute on function public.meus_atestados() to authenticated;

-- O funcionário envia (não lê) o documento: só na própria pasta <empresa>/<funcionario>/.
create or replace function private.minha_pasta_anexos()
returns text language sql stable security definer set search_path = '' as $$
  select f.empresa_id::text || '/' || f.id::text from public.funcionarios f where f.id = private.meu_funcionario();
$$;
revoke all on function private.minha_pasta_anexos() from public, anon;
-- (a política roda com o usuário logado; a função só devolve a pasta dele mesmo)
grant execute on function private.minha_pasta_anexos() to authenticated;
create policy anexos_tratamentos_envio_funcionario on storage.objects for insert to authenticated
  with check (
    bucket_id = 'anexos-tratamentos'
    and private.minha_pasta_anexos() is not null
    and name like private.minha_pasta_anexos() || '/%'
    and array_length(storage.foldername(name), 1) = 2
  );

-- -----------------------------------------------------------------------------
-- Painel
-- -----------------------------------------------------------------------------
-- Situação das assinaturas de um fechamento: um registro por funcionário com espelho no mês.
create or replace function public.assinaturas_fechamento(p_fechamento uuid)
returns table (funcionario_id uuid, nome text, decisao text, comentario text, assinado_em timestamptz, hash_conteudo text)
language plpgsql stable security definer set search_path = '' as $$
declare v_fm public.fechamentos_mensais;
begin
  select * into v_fm from public.fechamentos_mensais where id = p_fechamento;
  if v_fm.id is null or not private.tem_perfil(v_fm.empresa_id, array['dono','admin','rh','contador']::public.perfil_usuario[]) then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  return query
    select f.id, f.nome, s.decisao, s.comentario, s.assinado_em, s.hash_conteudo
      from public.funcionarios f
      left join lateral (select * from private.assinatura_valida(f.id, v_fm.competencia)) s on s.id is not null
     where f.empresa_id = v_fm.empresa_id
       and private.pode_acessar_filial(f.empresa_id, f.filial_id)
       and exists (select 1 from public.apuracao_diaria a where a.funcionario_id = f.id
                    and a.data between v_fm.competencia and (v_fm.competencia + interval '1 month - 1 day')::date)
     order by f.nome;
end;
$$;
revoke all on function public.assinaturas_fechamento(uuid) from public, anon;
grant execute on function public.assinaturas_fechamento(uuid) to authenticated;

-- Aparelhos de dono/admin/RH que veem o funcionário (aviso de atestado enviado / espelho contestado).
create or replace function public.destinatarios_rh(p_funcionario uuid)
returns table (usuario_id uuid, inscricao_id uuid, endpoint text, p256dh text, auth text, ocultar_nome boolean)
language sql stable security definer set search_path = '' as $$
  select ue.usuario_id, i.id, i.endpoint, i.p256dh, i.auth, coalesce(p.ocultar_nome, false)
    from public.funcionarios fu
    join public.filiais fl on fl.id = fu.filial_id
    join public.usuarios_empresas ue on ue.empresa_id = fu.empresa_id and ue.ativo and ue.perfil in ('dono', 'admin', 'rh')
    join public.inscricoes_push i on i.usuario_id = ue.usuario_id and i.empresa_id = fu.empresa_id
    left join public.preferencias_notificacao p on p.usuario_id = ue.usuario_id and p.empresa_id = fu.empresa_id
   where fu.id = p_funcionario
     and (ue.filiais_permitidas is null or fu.filial_id = any (ue.filiais_permitidas))
     and not coalesce(
       case
         when p.silencio_inicio is null then false
         when p.silencio_inicio <= p.silencio_fim then (now() at time zone fl.fuso)::time >= p.silencio_inicio and (now() at time zone fl.fuso)::time < p.silencio_fim
         else (now() at time zone fl.fuso)::time >= p.silencio_inicio or (now() at time zone fl.fuso)::time < p.silencio_fim
       end, false);
$$;
revoke all on function public.destinatarios_rh(uuid) from public, anon, authenticated;
grant execute on function public.destinatarios_rh(uuid) to service_role;
