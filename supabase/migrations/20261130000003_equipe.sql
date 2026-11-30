-- =============================================================================
-- Ponto.IA — Migration 003: gestão da equipe (convites e permissões)
-- Regras (aplicadas no banco, não só na tela):
--   * Só dono/admin com 2FA gerenciam a equipe.
--   * Só o dono cria ou altera outro dono. Admin não mexe em dono.
--   * Ninguém altera o próprio acesso (evita se trancar fora ou se promover).
--   * A empresa sempre mantém pelo menos um dono ativo.
--   * Filiais permitidas precisam pertencer à empresa.
--   * Ninguém é apagado: o acesso é desativado (histórico preservado).
-- As chamadas rodam com a sessão de quem age, então a auditoria registra o autor.
-- =============================================================================

create or replace function private.validar_filiais(p_empresa uuid, p_filiais uuid[])
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_distintas uuid[];
begin
  if p_filiais is null or cardinality(p_filiais) = 0 then
    return null; -- todas as filiais
  end if;
  select array_agg(distinct f) into v_distintas from unnest(p_filiais) f;
  if (select count(*) from public.filiais where empresa_id = p_empresa and id = any (v_distintas))
     <> cardinality(v_distintas) then
    raise exception 'Filial inválida para esta empresa.' using errcode = 'P0001';
  end if;
  return v_distintas;
end;
$$;

-- Lista a equipe (com status do convite e último acesso).
create or replace function public.membros_empresa(p_empresa uuid)
returns table (
  usuario_id          uuid,
  nome                text,
  email               text,
  perfil              public.perfil_usuario,
  filiais_permitidas  uuid[],
  ativo               boolean,
  convite_pendente    boolean,
  ultimo_acesso_em    timestamptz,
  criado_em           timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.tem_perfil(p_empresa, array['dono','admin']::public.perfil_usuario[]) then
    raise exception 'Sem permissão para ver a equipe.' using errcode = '42501';
  end if;

  return query
    select ue.usuario_id,
           u.nome,
           u.email::text,
           ue.perfil,
           ue.filiais_permitidas,
           ue.ativo,
           au.last_sign_in_at is null,
           au.last_sign_in_at,
           ue.criado_em
      from public.usuarios_empresas ue
      join public.usuarios u on u.id = ue.usuario_id
      join auth.users au on au.id = ue.usuario_id
     where ue.empresa_id = p_empresa
     order by ue.ativo desc, u.nome, u.email;
end;
$$;

-- Adiciona alguém à equipe (a conta no Auth é criada antes pelo servidor).
create or replace function public.vincular_usuario(
  p_empresa uuid,
  p_usuario uuid,
  p_perfil  public.perfil_usuario,
  p_filiais uuid[] default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_meu public.perfil_usuario;
  v_filiais uuid[];
begin
  if not private.tem_perfil(p_empresa, array['dono','admin']::public.perfil_usuario[]) then
    raise exception 'Sem permissão para convidar pessoas.' using errcode = '42501';
  end if;
  v_meu := private.perfil_na_empresa(p_empresa);

  if p_usuario = auth.uid() then
    raise exception 'Você já faz parte desta empresa.' using errcode = 'P0001';
  end if;
  if p_perfil = 'dono' and v_meu <> 'dono' then
    raise exception 'Apenas o dono pode adicionar outro dono.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.usuarios_empresas where usuario_id = p_usuario and empresa_id = p_empresa) then
    raise exception 'Essa pessoa já faz parte da equipe.' using errcode = 'P0001';
  end if;

  v_filiais := case when p_perfil in ('dono', 'admin') then null else private.validar_filiais(p_empresa, p_filiais) end;

  insert into public.usuarios_empresas (usuario_id, empresa_id, perfil, filiais_permitidas)
  values (p_usuario, p_empresa, p_perfil, v_filiais);
end;
$$;

-- Altera perfil, filiais ou ativa/desativa o acesso.
create or replace function public.atualizar_vinculo(
  p_empresa uuid,
  p_usuario uuid,
  p_perfil  public.perfil_usuario,
  p_filiais uuid[],
  p_ativo   boolean
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_meu   public.perfil_usuario;
  v_alvo  public.perfil_usuario;
  v_filiais uuid[];
begin
  if not private.tem_perfil(p_empresa, array['dono','admin']::public.perfil_usuario[]) then
    raise exception 'Sem permissão para alterar a equipe.' using errcode = '42501';
  end if;
  v_meu := private.perfil_na_empresa(p_empresa);

  if p_usuario = auth.uid() then
    raise exception 'Você não pode alterar o próprio acesso. Peça a outro administrador.' using errcode = 'P0001';
  end if;

  select perfil into v_alvo
    from public.usuarios_empresas
   where usuario_id = p_usuario and empresa_id = p_empresa
   for update;
  if not found then
    raise exception 'Pessoa não encontrada na equipe.' using errcode = 'P0001';
  end if;

  if (v_alvo = 'dono' or p_perfil = 'dono') and v_meu <> 'dono' then
    raise exception 'Apenas o dono pode alterar o acesso de um dono.' using errcode = 'P0001';
  end if;

  if v_alvo = 'dono' and (p_perfil <> 'dono' or not p_ativo) and not exists (
    select 1 from public.usuarios_empresas
     where empresa_id = p_empresa and perfil = 'dono' and ativo and usuario_id <> p_usuario
  ) then
    raise exception 'A empresa precisa ter pelo menos um dono ativo.' using errcode = 'P0001';
  end if;

  v_filiais := case when p_perfil in ('dono', 'admin') then null else private.validar_filiais(p_empresa, p_filiais) end;

  update public.usuarios_empresas
     set perfil = p_perfil,
         filiais_permitidas = v_filiais,
         ativo = p_ativo
   where usuario_id = p_usuario and empresa_id = p_empresa;
end;
$$;

revoke all on function private.validar_filiais(uuid, uuid[]) from public, anon;
grant execute on function private.validar_filiais(uuid, uuid[]) to authenticated;
revoke all on function public.membros_empresa(uuid) from public, anon;
revoke all on function public.vincular_usuario(uuid, uuid, public.perfil_usuario, uuid[]) from public, anon;
revoke all on function public.atualizar_vinculo(uuid, uuid, public.perfil_usuario, uuid[], boolean) from public, anon;
grant execute on function public.membros_empresa(uuid) to authenticated;
grant execute on function public.vincular_usuario(uuid, uuid, public.perfil_usuario, uuid[]) to authenticated;
grant execute on function public.atualizar_vinculo(uuid, uuid, public.perfil_usuario, uuid[], boolean) to authenticated;
