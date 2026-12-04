-- =============================================================================
-- Ponto.IA — Migration 020: Portal do funcionário (Fase 7 / Módulo H, Parte 1)
--
--   * Cada funcionário pode ter UMA conta própria no portal "Meu ponto" (uma conta
--     por vínculo com a empresa: o RH de uma empresa nunca mexe na senha usada em
--     outra). A conta é um usuário do Supabase Auth com e-mail interno (não existe
--     e-mail de verdade); o funcionário entra com CPF + senha.
--   * Primeiro acesso (e "esqueci a senha"): o RH gera um link de uso único, válido
--     por 72 horas. O funcionário abre o link, confirma o CPF e cria a senha.
--     O link guarda só o hash do token; 5 CPFs errados invalidam o link.
--   * O funcionário NÃO lê as tabelas: tudo chega pela função meu_ponto(), que só
--     devolve os dados do próprio funcionário (batidas, apuração, banco de horas,
--     jornada, folgas, feriados e atestados). Empresa suspensa, funcionário inativo
--     ou acesso bloqueado = nada.
-- =============================================================================

create table public.portal_acessos (
  funcionario_id     uuid primary key,
  empresa_id         uuid not null references public.empresas(id) on delete restrict,
  usuario_id         uuid unique references auth.users(id) on delete set null,
  ativo              boolean not null default true,
  senha_definida_em  timestamptz,
  ultimo_acesso_em   timestamptz,
  criado_em          timestamptz not null default now(),
  atualizado_em      timestamptz not null default now(),
  foreign key (empresa_id, funcionario_id) references public.funcionarios (empresa_id, id)
);
create index portal_acessos_empresa_idx on public.portal_acessos (empresa_id);

create trigger portal_acessos_atualizado_em before update on public.portal_acessos
  for each row execute function private.definir_atualizado_em();
create trigger portal_acessos_auditoria after insert or update or delete on public.portal_acessos
  for each row execute function private.auditar();

alter table public.portal_acessos enable row level security;
create policy portal_acessos_select on public.portal_acessos for select to authenticated
  using (private.pode_gerir_funcionario(funcionario_id));
revoke all on public.portal_acessos from anon, authenticated;
grant select (funcionario_id, empresa_id, ativo, senha_definida_em, ultimo_acesso_em, criado_em) on public.portal_acessos to authenticated;

-- Links de primeiro acesso (só o hash do token)
create table private.portal_convites (
  id              bigint generated always as identity primary key,
  empresa_id      uuid not null references public.empresas(id) on delete restrict,
  funcionario_id  uuid not null,
  token_hash      text not null unique,
  expira_em       timestamptz not null,
  usado_em        timestamptz,
  cancelado_em    timestamptz,
  tentativas      int not null default 0,
  criado_por      uuid,
  criado_em       timestamptz not null default now(),
  foreign key (empresa_id, funcionario_id) references public.funcionarios (empresa_id, id)
);
create index portal_convites_func_idx on private.portal_convites (funcionario_id, criado_em desc);
create trigger portal_convites_auditoria after insert on private.portal_convites
  for each row execute function private.auditar();
revoke all on private.portal_convites from public, anon, authenticated;

-- E-mail interno da conta (nunca recebe mensagem; o domínio .invalid é reservado).
create or replace function private.portal_email(p_funcionario uuid)
returns text language sql immutable set search_path = '' as $$
  select 'f-' || p_funcionario::text || '@funcionario.ponto-ia.invalid';
$$;

-- Funcionário dono da sessão atual (null se não for conta do portal ou se estiver bloqueado).
create or replace function private.meu_funcionario()
returns uuid language sql stable security definer set search_path = '' as $$
  select pa.funcionario_id
    from public.portal_acessos pa
    join public.funcionarios f on f.id = pa.funcionario_id and f.ativo
    join public.empresas e on e.id = f.empresa_id and e.status = 'ativa'
   where pa.usuario_id = auth.uid() and pa.ativo
   limit 1;
$$;
revoke all on function private.portal_email(uuid), private.meu_funcionario() from public, anon, authenticated;

-- Encerra as sessões abertas da conta (bloqueio ou troca de senha).
create or replace function private.encerrar_sessoes(p_usuario uuid)
returns void language sql volatile security definer set search_path = '' as $$
  delete from auth.sessions where user_id = p_usuario;
$$;
revoke all on function private.encerrar_sessoes(uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Painel (dono/admin/RH com 2FA)
-- -----------------------------------------------------------------------------
-- Gera o link de primeiro acesso (cancela os anteriores). Devolve o token UMA vez.
create or replace function public.gerar_convite_portal(p_funcionario uuid)
returns table (token text, expira_em timestamptz, convite_id bigint)
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_f public.funcionarios;
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
  v_expira timestamptz := now() + interval '72 hours';
  v_id bigint;
begin
  if not private.pode_gerir_funcionario(p_funcionario) then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  select * into v_f from public.funcionarios where id = p_funcionario;
  if not v_f.ativo then
    raise exception 'Funcionário inativo não acessa o portal.' using errcode = 'P0001';
  end if;
  update private.portal_convites set cancelado_em = now()
   where funcionario_id = p_funcionario and usado_em is null and cancelado_em is null;
  insert into private.portal_convites (empresa_id, funcionario_id, token_hash, expira_em, criado_por)
  values (v_f.empresa_id, p_funcionario, private.sha256(v_token), v_expira, auth.uid())
  returning id into v_id;
  return query select v_token, v_expira, v_id;
end;
$$;
revoke all on function public.gerar_convite_portal(uuid) from public, anon;
grant execute on function public.gerar_convite_portal(uuid) to authenticated;

-- Situação do acesso (para o cartão no cadastro do funcionário).
create or replace function public.portal_situacao(p_funcionario uuid)
returns table (tem_conta boolean, ativo boolean, senha_definida_em timestamptz, ultimo_acesso_em timestamptz, convite_expira_em timestamptz)
language sql stable security definer set search_path = '' as $$
  select pa.usuario_id is not null and pa.senha_definida_em is not null,
         coalesce(pa.ativo, true),
         pa.senha_definida_em,
         pa.ultimo_acesso_em,
         (select c.expira_em from private.portal_convites c
           where c.funcionario_id = p_funcionario and c.usado_em is null and c.cancelado_em is null
             and c.expira_em > now() and c.tentativas < 5
           order by c.id desc limit 1)
    from (select 1) x
    left join public.portal_acessos pa on pa.funcionario_id = p_funcionario
   where private.pode_gerir_funcionario(p_funcionario);
$$;
revoke all on function public.portal_situacao(uuid) from public, anon;
grant execute on function public.portal_situacao(uuid) to authenticated;

-- Bloqueia (encerra as sessões e cancela links) ou libera o acesso.
create or replace function public.definir_acesso_portal(p_funcionario uuid, p_ativo boolean)
returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_usuario uuid; v_empresa uuid;
begin
  if not private.pode_gerir_funcionario(p_funcionario) then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  select empresa_id into v_empresa from public.funcionarios where id = p_funcionario;
  insert into public.portal_acessos (funcionario_id, empresa_id, ativo)
  values (p_funcionario, v_empresa, coalesce(p_ativo, false))
  on conflict (funcionario_id) do update set ativo = excluded.ativo
  returning usuario_id into v_usuario;
  if not coalesce(p_ativo, false) then
    update private.portal_convites set cancelado_em = now()
     where funcionario_id = p_funcionario and usado_em is null and cancelado_em is null;
    if v_usuario is not null then perform private.encerrar_sessoes(v_usuario); end if;
  end if;
end;
$$;
revoke all on function public.definir_acesso_portal(uuid, boolean) from public, anon;
grant execute on function public.definir_acesso_portal(uuid, boolean) to authenticated;

-- -----------------------------------------------------------------------------
-- Servidor (service_role): primeiro acesso e login por CPF
-- -----------------------------------------------------------------------------
-- Dados para a tela do link (só o primeiro nome e o nome da empresa).
create or replace function public.portal_convite_info(p_token text)
returns table (primeiro_nome text, empresa_nome text, slug text)
language sql stable security definer set search_path = '' as $$
  select split_part(f.nome, ' ', 1), coalesce(e.nome_fantasia, e.razao_social), b.slug::text
    from private.portal_convites c
    join public.funcionarios f on f.id = c.funcionario_id and f.ativo
    join public.empresas e on e.id = c.empresa_id and e.status = 'ativa'
    left join public.empresa_branding b on b.empresa_id = e.id
    left join public.portal_acessos pa on pa.funcionario_id = c.funcionario_id
   where c.token_hash = private.sha256(coalesce(p_token, ''))
     and c.usado_em is null and c.cancelado_em is null and c.expira_em > now() and c.tentativas < 5
     and coalesce(pa.ativo, true);
$$;

-- Confere o link + CPF e devolve a conta a criar/atualizar (não consome o link).
create or replace function public.portal_validar_convite(p_token text, p_cpf text)
returns table (funcionario_id uuid, empresa_id uuid, usuario_id uuid, email text)
language plpgsql volatile security definer set search_path = '' as $$
declare v_c private.portal_convites; v_f public.funcionarios; v_ativo boolean;
begin
  select * into v_c from private.portal_convites
   where token_hash = private.sha256(coalesce(p_token, ''))
     and usado_em is null and cancelado_em is null and expira_em > now() and tentativas < 5
   for update;
  if not found then
    raise exception 'Link inválido ou vencido.' using errcode = 'P0001';
  end if;
  select * into v_f from public.funcionarios where id = v_c.funcionario_id;
  select pa.ativo into v_ativo from public.portal_acessos pa where pa.funcionario_id = v_c.funcionario_id;
  if not v_f.ativo or not coalesce(v_ativo, true)
     or not exists (select 1 from public.empresas where id = v_f.empresa_id and status = 'ativa') then
    raise exception 'Link inválido ou vencido.' using errcode = 'P0001';
  end if;
  if private.hmac(regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g')) <> v_f.cpf_hash then
    update private.portal_convites set tentativas = tentativas + 1 where id = v_c.id;
    return; -- sem linhas = CPF não confere (a tentativa fica registrada)
  end if;
  return query
    select v_f.id, v_f.empresa_id,
           coalesce((select pa.usuario_id from public.portal_acessos pa where pa.funcionario_id = v_f.id),
                    (select u.id from auth.users u where u.email = private.portal_email(v_f.id))),
           private.portal_email(v_f.id);
end;
$$;

-- Consome o link depois que a senha foi gravada e liga a conta ao funcionário.
create or replace function public.portal_concluir_convite(p_token text, p_usuario uuid)
returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare v_c private.portal_convites;
begin
  select * into v_c from private.portal_convites
   where token_hash = private.sha256(coalesce(p_token, ''))
     and usado_em is null and cancelado_em is null and expira_em > now() and tentativas < 5
   for update;
  if not found then
    raise exception 'Link inválido ou vencido.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_usuario and u.email = private.portal_email(v_c.funcionario_id)) then
    raise exception 'Conta não confere.' using errcode = 'P0001';
  end if;
  update private.portal_convites set usado_em = now() where id = v_c.id;
  insert into public.portal_acessos (funcionario_id, empresa_id, usuario_id, ativo, senha_definida_em)
  values (v_c.funcionario_id, v_c.empresa_id, p_usuario, true, now())
  on conflict (funcionario_id) do update set usuario_id = excluded.usuario_id, senha_definida_em = now();
  -- Senha nova: derruba qualquer sessão antiga (ex.: celular perdido).
  perform private.encerrar_sessoes(p_usuario);
  return v_c.funcionario_id;
end;
$$;

-- Contas que podem entrar com este CPF (no máximo 3; filtra pela empresa do link/subdomínio).
create or replace function public.portal_contas_por_cpf(p_cpf text, p_slug text default null)
returns table (funcionario_id uuid, email text)
language sql stable security definer set search_path = '' as $$
  select f.id, private.portal_email(f.id)
    from public.funcionarios f
    join public.portal_acessos pa on pa.funcionario_id = f.id and pa.ativo and pa.usuario_id is not null
    join public.empresas e on e.id = f.empresa_id and e.status = 'ativa'
    left join public.empresa_branding b on b.empresa_id = e.id
   where f.ativo
     and f.cpf_hash = private.hmac(regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g'))
     and (p_slug is null or b.slug = p_slug::extensions.citext)
   order by pa.ultimo_acesso_em desc nulls last
   limit 3;
$$;

create or replace function public.portal_registrar_acesso(p_usuario uuid)
returns void language sql volatile security definer set search_path = '' as $$
  update public.portal_acessos set ultimo_acesso_em = now() where usuario_id = p_usuario;
$$;

revoke all on function public.portal_convite_info(text), public.portal_validar_convite(text, text),
  public.portal_concluir_convite(text, uuid), public.portal_contas_por_cpf(text, text),
  public.portal_registrar_acesso(uuid) from public, anon, authenticated;
grant execute on function public.portal_convite_info(text), public.portal_validar_convite(text, text),
  public.portal_concluir_convite(text, uuid), public.portal_contas_por_cpf(text, text),
  public.portal_registrar_acesso(uuid) to service_role;

-- -----------------------------------------------------------------------------
-- Funcionário logado: os próprios dados de um período (no máximo 62 dias)
-- -----------------------------------------------------------------------------
create or replace function public.meu_ponto(p_de date, p_ate date)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_func uuid := private.meu_funcionario();
  v_f public.funcionarios;
begin
  if v_func is null then
    raise exception 'Sem acesso.' using errcode = '42501';
  end if;
  if p_de is null or p_ate is null or p_ate < p_de or p_ate - p_de > 62 then
    raise exception 'Período inválido.' using errcode = 'P0001';
  end if;
  select * into v_f from public.funcionarios where id = v_func;
  return jsonb_build_object(
    'funcionario', (
      select jsonb_build_object(
        'id', v_f.id, 'nome', v_f.nome, 'cargo', v_f.cargo, 'cpf_mascarado', v_f.cpf_mascarado,
        'empresa', coalesce(e.nome_fantasia, e.razao_social), 'slug', b.slug::text,
        'filial', fl.nome, 'fuso', fl.fuso)
        from public.empresas e
        join public.filiais fl on fl.id = v_f.filial_id
        left join public.empresa_branding b on b.empresa_id = e.id
       where e.id = v_f.empresa_id),
    'marcacoes', coalesce((
      select jsonb_agg(jsonb_build_object('data_hora', m.data_hora, 'tipo', m.tipo, 'fuso', m.fuso, 'nsr', m.nsr, 'hash', m.hash) order by m.data_hora)
        from public.marcacoes m
       where m.funcionario_id = v_func
         and m.data_hora >= (p_de::timestamp - interval '1 day') at time zone 'UTC'
         and m.data_hora <  (p_ate::timestamp + interval '2 days') at time zone 'UTC'), '[]'::jsonb),
    'apuracao', coalesce((
      select jsonb_agg(jsonb_build_object(
               'data', a.data, 'previsto_min', a.previsto_min, 'trabalhado_min', a.trabalhado_min, 'saldo_min', a.saldo_min,
               'extra_min', a.extra_min, 'atraso_min', a.atraso_min, 'abonado_min', a.abonado_min, 'falta', a.falta,
               'situacao', a.situacao, 'feriado', a.feriado) order by a.data)
        from public.apuracao_diaria a
       where a.funcionario_id = v_func and a.data between p_de and p_ate), '[]'::jsonb),
    'jornadas', coalesce((
      select jsonb_agg(jsonb_build_object('id', j.id, 'funcionario_id', j.funcionario_id, 'vigente_desde', j.vigente_desde,
               'tipo', j.tipo, 'dias', j.dias, 'carga_semanal_min', j.carga_semanal_min, 'observacao', null, 'criado_em', j.criado_em)
               order by j.vigente_desde, j.criado_em)
        from public.jornadas_funcionario j
       where j.funcionario_id = v_func and j.vigente_desde <= p_ate), '[]'::jsonb),
    'folgas_escala', coalesce((
      select jsonb_agg(ef.data order by ef.data)
        from public.escala_folgas ef
       where ef.funcionario_id = v_func and ef.data between p_de and p_ate), '[]'::jsonb),
    'feriados', coalesce((
      select jsonb_agg(jsonb_build_object('data', fe.data, 'descricao', fe.descricao) order by fe.data)
        from public.feriados fe
       where fe.tipo = 'feriado' and fe.data between p_de and p_ate
         and (fe.empresa_id is null or (fe.empresa_id = v_f.empresa_id and (fe.filial_id is null or fe.filial_id = v_f.filial_id)))), '[]'::jsonb),
    'tratamentos', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'funcionario_id', t.funcionario_id, 'tipo', t.tipo, 'data_inicio', t.data_inicio,
               'data_fim', t.data_fim, 'dia_inteiro', t.dia_inteiro, 'minutos', t.minutos, 'status', t.status) order by t.data_inicio)
        from public.tratamentos_situacao t
       where t.funcionario_id = v_func and t.data_inicio <= p_ate and t.data_fim >= p_de), '[]'::jsonb),
    'banco', jsonb_build_object(
      'saldo_min', (select coalesce(sum(minutos), 0)::int from public.banco_horas_lancamentos where funcionario_id = v_func),
      'a_vencer_30d_min', (
        select coalesce(sum(greatest(0, x.pos - x.usados)), 0)::int
          from (select regime,
                       coalesce(sum(minutos) filter (where minutos > 0 and vence_em <= current_date + 30), 0) as pos,
                       coalesce(-sum(minutos) filter (where minutos < 0), 0) as usados
                  from private.banco_horas_movimentos
                 where funcionario_id = v_func
                 group by regime) x))
  );
end;
$$;
revoke all on function public.meu_ponto(date, date) from public, anon;
grant execute on function public.meu_ponto(date, date) to authenticated;
