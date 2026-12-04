-- =============================================================================
-- Ponto.IA — Painel Evolution, etapa D: cancelar e excluir clientes
--
-- Cancelar: o cliente fica 90 dias só para consulta (Fechamento, Fiscalização,
-- Sessões) para baixar os arquivos. Depois o acesso fecha, e os dados ficam
-- guardados por 5 anos (prazo legal de guarda dos registros de ponto).
-- Pode ser reativado enquanto os dados existirem.
--
-- Excluir de vez: só conta de teste (cadastrada pelo painel e nunca liberada)
-- sem nenhuma batida. Confirma digitando o CNPJ. Apaga tudo, inclusive as
-- tabelas somente-inserção, por uma liberação que só vale dentro da função.
-- =============================================================================

alter table public.empresas
  add column cancelada_em timestamptz,
  add column consulta_ate date,
  add column guardar_ate date;

alter table public.empresas_situacao_historico drop constraint empresas_situacao_historico_acao_check;
alter table public.empresas_situacao_historico add constraint empresas_situacao_historico_acao_check
  check (acao in ('cadastro', 'liberar', 'suspender', 'reativar', 'teste', 'plano', 'cancelar'));

-- -----------------------------------------------------------------------------
-- 1) Acesso de cliente cancelado: só durante os 90 dias de consulta
-- -----------------------------------------------------------------------------
create or replace function private.empresa_acessivel(p_empresa uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.empresas e
     where e.id = p_empresa
       and (e.status in ('ativa', 'suspensa')
            or (e.status = 'cancelada' and e.consulta_ate >= (now() at time zone 'America/Sao_Paulo')::date)));
$$;
revoke all on function private.empresa_acessivel(uuid) from public, anon, authenticated;

create or replace function private.perfil_na_empresa(p_empresa uuid)
returns public.perfil_usuario
language sql
stable
security definer
set search_path = ''
as $$
  select ue.perfil
    from public.usuarios_empresas ue
   where ue.usuario_id = auth.uid()
     and ue.empresa_id = p_empresa
     and ue.ativo
     and private.empresa_acessivel(p_empresa);
$$;

drop function public.minhas_empresas();
create function public.minhas_empresas()
returns table (
  empresa_id     uuid,
  nome_exibicao  text,
  slug           text,
  perfil         public.perfil_usuario,
  exige_2fa      boolean,
  status         public.status_empresa,
  consulta_ate   date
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
         ue.perfil in ('dono', 'admin', 'rh', 'contador'),
         e.status,
         e.consulta_ate
    from public.usuarios_empresas ue
    join public.empresas e on e.id = ue.empresa_id
    left join public.empresa_branding b on b.empresa_id = e.id
   where ue.usuario_id = auth.uid()
     and ue.ativo
     and private.empresa_acessivel(e.id)
   order by 2;
$$;
revoke all on function public.minhas_empresas() from public, anon;
grant execute on function public.minhas_empresas() to authenticated;

-- -----------------------------------------------------------------------------
-- 2) Situação: cancelar e reativar cancelado
-- -----------------------------------------------------------------------------
create or replace function public.evolution_mudar_situacao(p_empresa uuid, p_acao text, p_motivo text, p_teste_ate date default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_e public.empresas;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  perform private.exigir_evolution();
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Informe o motivo.' using errcode = 'P0001'; end if;
  select * into v_e from public.empresas where id = p_empresa for update;
  if v_e.id is null then raise exception 'Cliente não encontrado.' using errcode = 'P0001'; end if;
  if v_e.status = 'cancelada' and p_acao <> 'reativar' then
    raise exception 'Cliente cancelado: só é possível reativar.' using errcode = 'P0001';
  end if;

  if p_acao = 'liberar' then
    if v_e.status = 'ativa' and v_e.teste_ate is null then raise exception 'O cliente já está liberado.' using errcode = 'P0001'; end if;
    update public.empresas set status = 'ativa', teste_ate = null where id = p_empresa;
  elsif p_acao = 'suspender' then
    if v_e.status = 'suspensa' then raise exception 'O cliente já está suspenso.' using errcode = 'P0001'; end if;
    update public.empresas set status = 'suspensa' where id = p_empresa;
  elsif p_acao = 'reativar' then
    if v_e.status = 'ativa' then raise exception 'O cliente já está ativo.' using errcode = 'P0001'; end if;
    update public.empresas set status = 'ativa', cancelada_em = null, consulta_ate = null, guardar_ate = null where id = p_empresa;
  elsif p_acao = 'teste' then
    if p_teste_ate is null or p_teste_ate < v_hoje or p_teste_ate > v_hoje + 90 then
      raise exception 'Fim do teste: de hoje até 90 dias.' using errcode = 'P0001';
    end if;
    update public.empresas set teste_ate = p_teste_ate where id = p_empresa;
  elsif p_acao = 'cancelar' then
    update public.empresas
       set status = 'cancelada', cancelada_em = now(), consulta_ate = v_hoje + 90,
           guardar_ate = (v_hoje + interval '5 years')::date
     where id = p_empresa;
    -- Tablets param na hora; códigos de pareamento pendentes deixam de valer.
    delete from private.codigos_pareamento where empresa_id = p_empresa;
  else
    raise exception 'Ação inválida.' using errcode = 'P0001';
  end if;

  select * into v_e from public.empresas where id = p_empresa;
  insert into public.empresas_situacao_historico (empresa_id, acao, status, teste_ate, motivo, autor_id)
  values (p_empresa, p_acao, v_e.status, v_e.teste_ate, trim(p_motivo), auth.uid());
end;
$$;

-- -----------------------------------------------------------------------------
-- 3) Excluir de vez (só teste sem batida)
-- -----------------------------------------------------------------------------
-- Por que não pode excluir (null = pode).
create or replace function private.motivo_nao_excluir(p_empresa uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.marcacoes where empresa_id = p_empresa)
      then 'Tem batidas registradas: os dados precisam ser guardados por 5 anos.'
    when not exists (select 1 from public.empresas_situacao_historico where empresa_id = p_empresa and acao = 'cadastro')
      or exists (select 1 from public.empresas_situacao_historico where empresa_id = p_empresa and acao = 'liberar')
      then 'Só conta de teste (nunca liberada) pode ser excluída.'
    when exists (select 1 from public.fechamentos_mensais where empresa_id = p_empresa)
      then 'Tem fechamento mensal: os dados precisam ser guardados.'
    else null
  end;
$$;
revoke all on function private.motivo_nao_excluir(uuid) from public, anon, authenticated;

-- Tabelas somente-inserção aceitam apagar só a empresa liberada pela exclusão
-- (marcador local da transação, gravado apenas por evolution_excluir_cliente).
create or replace function private.bloquear_alteracao()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE'
     and current_setting('ponto.excluir_empresa', true) is not null
     and current_setting('ponto.excluir_empresa', true) <> ''
     and to_jsonb(old) ->> 'empresa_id' = current_setting('ponto.excluir_empresa', true) then
    return old;
  end if;
  raise exception 'Tabela % é somente inserção: % não é permitido.', tg_table_name, tg_op
    using errcode = 'insufficient_privilege';
end;
$$;

-- Durante a exclusão aprovada, a auditoria linha a linha é dispensada: a
-- empresa inteira some e fica um único registro permanente da exclusão.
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

  if tg_op = 'DELETE' and v_empresa is not null
     and coalesce(current_setting('ponto.excluir_empresa', true), '') = v_empresa::text then
    return old;
  end if;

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

-- Apaga a empresa e tudo dela. Devolve os usuários que ficaram sem nenhuma
-- empresa (o site apaga o login deles) e os caminhos de arquivos a remover.
create or replace function public.evolution_excluir_cliente(p_empresa uuid, p_cnpj text, p_motivo text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_e public.empresas;
  v_motivo text;
  v_usuarios uuid[];
  v_orfaos uuid[];
begin
  perform private.exigir_evolution();
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Informe o motivo.' using errcode = 'P0001'; end if;
  select * into v_e from public.empresas where id = p_empresa for update;
  if v_e.id is null then raise exception 'Cliente não encontrado.' using errcode = 'P0001'; end if;
  if regexp_replace(coalesce(p_cnpj, ''), '\D', '', 'g') <> v_e.cnpj then
    raise exception 'O CNPJ digitado não confere.' using errcode = 'P0001';
  end if;
  v_motivo := private.motivo_nao_excluir(p_empresa);
  if v_motivo is not null then raise exception '%', v_motivo using errcode = 'P0001'; end if;

  select coalesce(array_agg(usuario_id), '{}') into v_usuarios from public.usuarios_empresas where empresa_id = p_empresa;

  perform set_config('ponto.excluir_empresa', p_empresa::text, true);
  -- Ordem: tabelas que apontam para outras da mesma empresa primeiro.
  delete from public.marcacoes_ajustes_decisoes where empresa_id = p_empresa;
  delete from public.marcacoes_ajustes where empresa_id = p_empresa;
  delete from public.tratamentos_decisoes where empresa_id = p_empresa;
  delete from public.tratamentos where empresa_id = p_empresa;
  delete from public.espelhos_assinaturas where empresa_id = p_empresa;
  delete from public.fechamentos_documentos where empresa_id = p_empresa;
  delete from public.fechamentos_mensais where empresa_id = p_empresa;
  delete from public.banco_horas_lancamentos where empresa_id = p_empresa;
  delete from public.apuracao_diaria where empresa_id = p_empresa;
  delete from public.escala_folgas where empresa_id = p_empresa;
  delete from public.jornadas_funcionario where empresa_id = p_empresa;
  delete from public.funcionarios_remuneracao where empresa_id = p_empresa;
  delete from public.conferencias_foto where empresa_id = p_empresa;
  delete from public.consentimentos where empresa_id = p_empresa;
  delete from public.portal_acessos where empresa_id = p_empresa;
  delete from private.portal_convites where empresa_id = p_empresa;
  delete from public.quiosque_offline_recusas where empresa_id = p_empresa;
  delete from public.exportacoes_fiscais where empresa_id = p_empresa;
  delete from public.empresas_situacao_historico where empresa_id = p_empresa;
  delete from private.contadores_nsr where empresa_id = p_empresa;
  delete from public.dispositivos where empresa_id = p_empresa;
  delete from public.funcionarios where empresa_id = p_empresa;
  delete from public.filiais where empresa_id = p_empresa;
  delete from public.log_acesso_dados where empresa_id = p_empresa;
  delete from public.auditoria where empresa_id = p_empresa;
  delete from public.empresas where id = p_empresa;  -- o resto vai em cascata
  perform set_config('ponto.excluir_empresa', '', true);

  -- Registro permanente da exclusão (sem empresa: ela não existe mais).
  insert into public.auditoria (empresa_id, usuario_id, acao, entidade, entidade_id, antes)
  values (null, auth.uid(), 'excluir_cliente', 'empresa', p_empresa::text,
          jsonb_build_object('razao_social', v_e.razao_social, 'cnpj', v_e.cnpj, 'motivo', trim(p_motivo)));

  select coalesce(array_agg(u), '{}') into v_orfaos
    from unnest(v_usuarios) u
   where not exists (select 1 from public.usuarios_empresas ue where ue.usuario_id = u)
     and not exists (select 1 from public.usuarios s where s.id = u and s.super_admin);

  return jsonb_build_object('usuarios_sem_empresa', to_jsonb(v_orfaos));
end;
$$;
revoke all on function public.evolution_excluir_cliente(uuid, text, text) from public, anon;
grant execute on function public.evolution_excluir_cliente(uuid, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 4) Ficha e lista com as datas do cancelamento
-- -----------------------------------------------------------------------------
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
    'cancelada_em', v_e.cancelada_em, 'consulta_ate', v_e.consulta_ate, 'guardar_ate', v_e.guardar_ate,
    'exclusao', private.motivo_nao_excluir(v_e.id),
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

create or replace function public.evolution_clientes()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.exigir_evolution();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', e.id, 'razao_social', e.razao_social, 'nome_fantasia', e.nome_fantasia, 'cnpj', e.cnpj,
             'slug', b.slug::text, 'status', e.status, 'teste_ate', e.teste_ate, 'consulta_ate', e.consulta_ate, 'plano', e.plano,
             'nome_plano', (select nome from public.planos where id = e.plano), 'criado_em', e.criado_em,
             'uso', private.uso_empresa(e.id),
             'dono', (select u.email::text from public.usuarios_empresas ue join public.usuarios u on u.id = ue.usuario_id
                       where ue.empresa_id = e.id and ue.perfil = 'dono' and ue.ativo order by ue.criado_em limit 1))
           order by coalesce(e.nome_fantasia, e.razao_social))
      from public.empresas e
      left join public.empresa_branding b on b.empresa_id = e.id), '[]'::jsonb);
end;
$$;
