-- Ponto.IA — Painel Evolution (etapas A e B do docs/PLANO-PAINEL-EVOLUTION.md), decisões de 04/12/2026:
--   * a equipe Evolution (usuarios.super_admin, sempre com 2FA) cadastra, libera, suspende e reativa clientes;
--   * PRIVACIDADE: a equipe Evolution vê só números dos clientes. O acesso genérico do super admin aos dados
--     das empresas (batidas, funcionários, auditoria) é retirado; ela lê apenas pelas funções evolution_*;
--   * conta suspensa: o tablet para (as funções do quiosque já exigem empresa 'ativa') e o painel do cliente
--     só abre a tela de aviso, os fechamentos e os arquivos da fiscalização (obrigação legal da empresa).

-- -----------------------------------------------------------------------------
-- 1) Sem acesso genérico do super admin aos dados das empresas
-- -----------------------------------------------------------------------------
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
         end;
$$;

create or replace function private.pode_acessar_filial(p_empresa uuid, p_filial uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.pode_acessar_empresa(p_empresa)
     and exists (
       select 1 from public.usuarios_empresas ue
        where ue.usuario_id = auth.uid()
          and ue.empresa_id = p_empresa
          and ue.ativo
          and (ue.filiais_permitidas is null or p_filial = any (ue.filiais_permitidas))
     );
$$;

drop policy usuarios_select on public.usuarios;
create policy usuarios_select on public.usuarios for select to authenticated
  using (
    id = auth.uid()
    or exists (
      select 1 from public.usuarios_empresas ue
       where ue.usuario_id = usuarios.id
         and private.tem_perfil(ue.empresa_id, array['dono','admin']::public.perfil_usuario[])
    )
  );

drop policy usuarios_empresas_select on public.usuarios_empresas;
create policy usuarios_empresas_select on public.usuarios_empresas for select to authenticated
  using (
    usuario_id = auth.uid()
    or private.tem_perfil(empresa_id, array['dono','admin']::public.perfil_usuario[])
  );

drop policy auditoria_select on public.auditoria;
create policy auditoria_select on public.auditoria for select to authenticated
  using (empresa_id is not null and private.tem_perfil(empresa_id, array['dono','admin']::public.perfil_usuario[]));

drop policy log_acesso_select on public.log_acesso_dados;
create policy log_acesso_select on public.log_acesso_dados for select to authenticated
  using (private.tem_perfil(empresa_id, array['dono','admin']::public.perfil_usuario[]));

-- -----------------------------------------------------------------------------
-- 2) Período de teste e histórico da situação do cliente (somente inserção)
-- -----------------------------------------------------------------------------
alter table public.empresas add column teste_ate date;
comment on column public.empresas.teste_ate is 'Fim do período de teste (null = cliente liberado).';

create table public.empresas_situacao_historico (
  id          bigint generated always as identity primary key,
  empresa_id  uuid not null references public.empresas(id) on delete restrict,
  acao        text not null check (acao in ('cadastro', 'liberar', 'suspender', 'reativar', 'teste')),
  status      public.status_empresa not null,
  teste_ate   date,
  motivo      text not null check (length(trim(motivo)) between 3 and 300),
  autor_id    uuid,
  criado_em   timestamptz not null default now()
);
create index empresas_situacao_historico_idx on public.empresas_situacao_historico (empresa_id, criado_em desc);

create trigger empresas_situacao_historico_imutavel before update or delete on public.empresas_situacao_historico
  for each row execute function private.bloquear_alteracao();
create trigger empresas_situacao_historico_sem_truncate before truncate on public.empresas_situacao_historico
  for each statement execute function private.bloquear_alteracao();

alter table public.empresas_situacao_historico enable row level security;
-- O dono e o admin da empresa veem o histórico da própria conta.
create policy empresas_situacao_historico_select on public.empresas_situacao_historico for select to authenticated
  using (private.tem_perfil(empresa_id, array['dono','admin']::public.perfil_usuario[]));
revoke all on public.empresas_situacao_historico from anon, authenticated;
grant select on public.empresas_situacao_historico to authenticated;

-- -----------------------------------------------------------------------------
-- 3) Lista de empresas do usuário: inclui a suspensa (com a situação), para mostrar o aviso
-- -----------------------------------------------------------------------------
drop function public.minhas_empresas();
create function public.minhas_empresas()
returns table (
  empresa_id     uuid,
  nome_exibicao  text,
  slug           text,
  perfil         public.perfil_usuario,
  exige_2fa      boolean,
  status         public.status_empresa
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
         e.status
    from public.usuarios_empresas ue
    join public.empresas e on e.id = ue.empresa_id
    left join public.empresa_branding b on b.empresa_id = e.id
   where ue.usuario_id = auth.uid()
     and ue.ativo
     and e.status in ('ativa', 'suspensa')
   order by 2;
$$;
revoke all on function public.minhas_empresas() from public, anon;
grant execute on function public.minhas_empresas() to authenticated;

-- -----------------------------------------------------------------------------
-- 4) Funções do painel Evolution (todas exigem super admin com 2FA)
-- -----------------------------------------------------------------------------
create or replace function private.exigir_evolution()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.eh_super_admin() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
end;
$$;
revoke all on function private.exigir_evolution() from public, anon;

-- É da equipe Evolution? (sem exigir 2FA: serve para mandar a pessoa cadastrar/confirmar o 2FA)
create or replace function public.sou_equipe_evolution()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.usuarios where id = auth.uid() and super_admin);
$$;
revoke all on function public.sou_equipe_evolution() from public, anon;
grant execute on function public.sou_equipe_evolution() to authenticated;

-- Números de uso de cada cliente (nada de dado pessoal).
create or replace function private.uso_empresa(p_empresa uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'funcionarios', (select count(*) from public.funcionarios where empresa_id = p_empresa and ativo),
    'filiais',      (select count(*) from public.filiais where empresa_id = p_empresa and ativo),
    'tablets',      (select count(*) from public.dispositivos where empresa_id = p_empresa and revogado_em is null),
    'batidas_30d',  (select count(*) from public.marcacoes where empresa_id = p_empresa and data_hora > now() - interval '30 days'),
    'ultima_batida',(select max(data_hora) from public.marcacoes where empresa_id = p_empresa),
    'usuarios',     (select count(*) from public.usuarios_empresas where empresa_id = p_empresa and ativo)
  );
$$;
revoke all on function private.uso_empresa(uuid) from public, anon, authenticated;

create or replace function public.evolution_resumo()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  perform private.exigir_evolution();
  return jsonb_build_object(
    'ativos',     (select count(*) from public.empresas where status = 'ativa' and teste_ate is null),
    'em_teste',   (select count(*) from public.empresas where status = 'ativa' and teste_ate is not null),
    'suspensos',  (select count(*) from public.empresas where status = 'suspensa'),
    'cancelados', (select count(*) from public.empresas where status = 'cancelada'),
    'funcionarios', (select count(*) from public.funcionarios f join public.empresas e on e.id = f.empresa_id
                      where f.ativo and e.status = 'ativa'),
    'batidas_hoje', (select count(*) from public.marcacoes
                      where data_hora >= v_hoje::timestamp at time zone 'America/Sao_Paulo'),
    'alertas', coalesce((
      select jsonb_agg(a order by a ->> 'ordem', a ->> 'nome') from (
        select jsonb_build_object('ordem', 1, 'tipo', 'teste_vencido', 'empresa_id', e.id,
                                  'nome', coalesce(e.nome_fantasia, e.razao_social), 'data', e.teste_ate) as a
          from public.empresas e where e.status = 'ativa' and e.teste_ate < v_hoje
        union all
        select jsonb_build_object('ordem', 2, 'tipo', 'teste_vencendo', 'empresa_id', e.id,
                                  'nome', coalesce(e.nome_fantasia, e.razao_social), 'data', e.teste_ate)
          from public.empresas e where e.status = 'ativa' and e.teste_ate between v_hoje and v_hoje + 3
        union all
        select jsonb_build_object('ordem', 3, 'tipo', 'sem_batidas', 'empresa_id', e.id,
                                  'nome', coalesce(e.nome_fantasia, e.razao_social),
                                  'data', (select max(m.data_hora) from public.marcacoes m where m.empresa_id = e.id))
          from public.empresas e
         where e.status = 'ativa'
           and exists (select 1 from public.funcionarios f where f.empresa_id = e.id and f.ativo)
           and not exists (select 1 from public.marcacoes m where m.empresa_id = e.id and m.data_hora > now() - interval '7 days')
        union all
        select jsonb_build_object('ordem', 4, 'tipo', 'tablet_sem_sinal', 'empresa_id', e.id,
                                  'nome', coalesce(e.nome_fantasia, e.razao_social), 'quantidade', count(*))
          from public.dispositivos d join public.empresas e on e.id = d.empresa_id
         where e.status = 'ativa' and d.revogado_em is null
           and coalesce(d.ultimo_heartbeat, d.criado_em) < now() - interval '24 hours'
         group by e.id
        union all
        select jsonb_build_object('ordem', 5, 'tipo', 'sem_dono', 'empresa_id', e.id,
                                  'nome', coalesce(e.nome_fantasia, e.razao_social))
          from public.empresas e
         where e.status <> 'cancelada'
           and not exists (select 1 from public.usuarios_empresas ue where ue.empresa_id = e.id and ue.perfil = 'dono' and ue.ativo)
      ) x), '[]'::jsonb)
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
             'slug', b.slug::text, 'status', e.status, 'teste_ate', e.teste_ate, 'plano', e.plano, 'criado_em', e.criado_em,
             'uso', private.uso_empresa(e.id),
             'dono', (select u.email::text from public.usuarios_empresas ue join public.usuarios u on u.id = ue.usuario_id
                       where ue.empresa_id = e.id and ue.perfil = 'dono' and ue.ativo order by ue.criado_em limit 1))
           order by coalesce(e.nome_fantasia, e.razao_social))
      from public.empresas e
      left join public.empresa_branding b on b.empresa_id = e.id), '[]'::jsonb);
end;
$$;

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
    -- Quem acessa o painel do cliente (contas, não funcionários).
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

-- Cadastra um cliente: empresa, matriz e endereço do login. O dono é convidado em seguida pelo servidor.
create or replace function public.evolution_criar_cliente(
  p_razao_social  text,
  p_nome_fantasia text,
  p_cnpj          text,
  p_slug          text,
  p_dias_teste    integer,
  p_filial        text default 'Matriz'
)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  v_cnpj text := regexp_replace(coalesce(p_cnpj, ''), '\D', '', 'g');
  v_slug text := lower(trim(coalesce(p_slug, '')));
  v_teste date;
  v_id uuid;
begin
  perform private.exigir_evolution();
  if not private.cnpj_valido(v_cnpj) then raise exception 'CNPJ inválido.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.empresas where cnpj = v_cnpj) then
    raise exception 'Já existe um cliente com este CNPJ.' using errcode = 'P0001';
  end if;
  if v_slug !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'
     or v_slug in ('admin','app','www','api','auth','login','static','suporte','status','mail','evolution','painel','meu-ponto','quiosque') then
    raise exception 'Endereço do login inválido: use de 3 a 40 letras minúsculas, números e hífen.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.empresa_branding where slug = v_slug) then
    raise exception 'Este endereço do login já está em uso.' using errcode = 'P0001';
  end if;
  if p_dias_teste is not null and (p_dias_teste < 0 or p_dias_teste > 90) then
    raise exception 'Período de teste: de 0 a 90 dias.' using errcode = 'P0001';
  end if;
  v_teste := case when coalesce(p_dias_teste, 0) > 0 then (now() at time zone 'America/Sao_Paulo')::date + p_dias_teste end;

  insert into public.empresas (razao_social, nome_fantasia, cnpj, status, teste_ate)
  values (trim(p_razao_social), nullif(trim(coalesce(p_nome_fantasia, '')), ''), v_cnpj, 'ativa', v_teste)
  returning id into v_id;
  insert into public.filiais (empresa_id, nome, cnpj) values (v_id, coalesce(nullif(trim(p_filial), ''), 'Matriz'), v_cnpj);
  insert into public.empresa_branding (empresa_id, slug) values (v_id, v_slug);
  insert into public.empresas_situacao_historico (empresa_id, acao, status, teste_ate, motivo, autor_id)
  values (v_id, 'cadastro', 'ativa', v_teste,
          case when v_teste is null then 'Cliente cadastrado e liberado' else 'Cliente cadastrado em teste' end, auth.uid());
  return v_id;
end;
$$;

-- Liga o dono convidado à empresa (a conta no Auth é criada pelo servidor com a chave secreta).
create or replace function public.evolution_vincular_dono(p_empresa uuid, p_usuario uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.exigir_evolution();
  if not exists (select 1 from public.empresas where id = p_empresa and status <> 'cancelada') then
    raise exception 'Cliente não encontrado.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.usuarios_empresas where empresa_id = p_empresa and usuario_id = p_usuario) then
    raise exception 'Esta pessoa já tem acesso a este cliente.' using errcode = 'P0001';
  end if;
  insert into public.usuarios_empresas (usuario_id, empresa_id, perfil) values (p_usuario, p_empresa, 'dono');
end;
$$;

-- Liberar (sai do teste), suspender, reativar e mudar o fim do teste. Sempre com motivo.
create or replace function public.evolution_mudar_situacao(p_empresa uuid, p_acao text, p_motivo text, p_teste_ate date default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_e public.empresas;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  perform private.exigir_evolution();
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Informe o motivo.' using errcode = 'P0001'; end if;
  select * into v_e from public.empresas where id = p_empresa for update;
  if v_e.id is null or v_e.status = 'cancelada' then raise exception 'Cliente não encontrado.' using errcode = 'P0001'; end if;

  if p_acao = 'liberar' then
    if v_e.status = 'ativa' and v_e.teste_ate is null then raise exception 'O cliente já está liberado.' using errcode = 'P0001'; end if;
    update public.empresas set status = 'ativa', teste_ate = null where id = p_empresa;
  elsif p_acao = 'suspender' then
    if v_e.status = 'suspensa' then raise exception 'O cliente já está suspenso.' using errcode = 'P0001'; end if;
    update public.empresas set status = 'suspensa' where id = p_empresa;
  elsif p_acao = 'reativar' then
    if v_e.status <> 'suspensa' then raise exception 'Só um cliente suspenso pode ser reativado.' using errcode = 'P0001'; end if;
    update public.empresas set status = 'ativa' where id = p_empresa;
  elsif p_acao = 'teste' then
    if p_teste_ate is null or p_teste_ate < v_hoje or p_teste_ate > v_hoje + 90 then
      raise exception 'Fim do teste: de hoje até 90 dias.' using errcode = 'P0001';
    end if;
    update public.empresas set teste_ate = p_teste_ate where id = p_empresa;
  else
    raise exception 'Ação inválida.' using errcode = 'P0001';
  end if;

  select * into v_e from public.empresas where id = p_empresa;
  insert into public.empresas_situacao_historico (empresa_id, acao, status, teste_ate, motivo, autor_id)
  values (p_empresa, p_acao, v_e.status, v_e.teste_ate, trim(p_motivo), auth.uid());
end;
$$;

revoke all on function public.evolution_resumo() from public, anon;
revoke all on function public.evolution_clientes() from public, anon;
revoke all on function public.evolution_cliente(uuid) from public, anon;
revoke all on function public.evolution_criar_cliente(text, text, text, text, integer, text) from public, anon;
revoke all on function public.evolution_vincular_dono(uuid, uuid) from public, anon;
revoke all on function public.evolution_mudar_situacao(uuid, text, text, date) from public, anon;
grant execute on function public.evolution_resumo() to authenticated;
grant execute on function public.evolution_clientes() to authenticated;
grant execute on function public.evolution_cliente(uuid) to authenticated;
grant execute on function public.evolution_criar_cliente(text, text, text, text, integer, text) to authenticated;
grant execute on function public.evolution_vincular_dono(uuid, uuid) to authenticated;
grant execute on function public.evolution_mudar_situacao(uuid, text, text, date) to authenticated;
