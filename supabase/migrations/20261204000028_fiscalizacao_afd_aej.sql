-- Ponto.IA — Arquivos para a fiscalização (Portaria MTP 671/2021, art. 81 a 84 e anexos):
--   * AFD (Arquivo Fonte de Dados, leiaute 004): cada batida vira um registro do tipo "7", com o código hash
--     SHA-256 no formato exato do anexo (NSR, tipo, data/hora da marcação, CPF, data/hora da gravação,
--     coletor, online/offline e o hash do registro anterior). Esse hash é calculado UMA vez, no momento em
--     que a batida é gravada, e guardado à parte (a tabela de marcações continua intocada);
--   * AEJ (Arquivo Eletrônico de Jornada, leiaute 002): montado no servidor a partir das batidas, ajustes,
--     jornadas, faltas e banco de horas.
-- Quem exporta: dono, admin, RH e contador, com 2FA. O CPF só é aberto aqui, e cada exportação fica registrada.

-- -----------------------------------------------------------------------------
-- Data e hora no formato do AFD/AEJ: "AAAA-MM-ddThh:mm:00-0300" (24 caracteres, segundos sempre 00)
-- -----------------------------------------------------------------------------
create or replace function private.dh_portaria(p_quando timestamptz, p_fuso text)
returns text language sql stable set search_path = '' as $$
  with x as (
    select (p_quando at time zone p_fuso) as local,
           round(extract(epoch from ((p_quando at time zone p_fuso) - (p_quando at time zone 'UTC'))) / 60)::int as off
  )
  select to_char(local, 'YYYY-MM-DD"T"HH24:MI":00"')
         || case when off < 0 then '-' else '+' end
         || lpad((abs(off) / 60)::text, 2, '0') || lpad((abs(off) % 60)::text, 2, '0')
    from x;
$$;

-- Hash do registro tipo "7" (campos concatenados como aparecem no arquivo; o anterior entra só se existir).
create or replace function private.hash_afd_tipo7(
  p_nsr bigint, p_dh_marcacao text, p_cpf text, p_dh_gravacao text, p_coletor text, p_offline boolean, p_anterior text
)
returns text language sql immutable set search_path = '' as $$
  select private.sha256(
    lpad(p_nsr::text, 9, '0') || '7' || p_dh_marcacao || lpad(p_cpf, 12, '0') || p_dh_gravacao
    || p_coletor || case when p_offline then '1' else '0' end || coalesce(p_anterior, ''));
$$;

-- -----------------------------------------------------------------------------
-- Registro tipo 7 de cada batida (somente inserção, uma linha por marcação)
-- -----------------------------------------------------------------------------
alter table private.contadores_nsr add column ultimo_hash_afd text;

create table private.marcacoes_afd (
  marcacao_id   uuid primary key references public.marcacoes(id) on delete restrict,
  empresa_id    uuid not null references public.empresas(id) on delete restrict,
  nsr           bigint not null,
  dh_marcacao   text not null check (length(dh_marcacao) = 24),
  dh_gravacao   text not null check (length(dh_gravacao) = 24),
  coletor       text not null check (coletor in ('01', '02', '03', '04', '05')),
  offline       boolean not null,
  hash          text not null check (hash ~ '^[0-9a-f]{64}$'),
  unique (empresa_id, nsr)
);
comment on table private.marcacoes_afd is 'Registro tipo 7 do AFD de cada batida (hash SHA-256 do anexo da Portaria 671).';

create trigger marcacoes_afd_imutavel before update or delete on private.marcacoes_afd
  for each row execute function private.bloquear_alteracao();
create trigger marcacoes_afd_sem_truncate before truncate on private.marcacoes_afd
  for each statement execute function private.bloquear_alteracao();
-- Fica no schema private (a API não enxerga). RLS ligado sem política: ninguém lê direto.
alter table private.marcacoes_afd enable row level security;
revoke all on private.marcacoes_afd from public, anon, authenticated;

-- Calcula o tipo 7 de uma marcação e encadeia no contador da empresa.
create or replace function private.gravar_marcacao_afd(p_m public.marcacoes)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_anterior text;
  v_cpf text;
  v_dh text := private.dh_portaria(p_m.data_hora, p_m.fuso);
  v_dhg text := private.dh_portaria(p_m.criado_em, p_m.fuso);
begin
  select ultimo_hash_afd into v_anterior from private.contadores_nsr where empresa_id = p_m.empresa_id for update;
  select private.decifrar(cpf_cifrado) into v_cpf from public.funcionarios where id = p_m.funcionario_id;
  v_cpf := regexp_replace(coalesce(v_cpf, ''), '\D', '', 'g');
  insert into private.marcacoes_afd (marcacao_id, empresa_id, nsr, dh_marcacao, dh_gravacao, coletor, offline, hash)
  values (p_m.id, p_m.empresa_id, p_m.nsr, v_dh, v_dhg, '02', p_m.offline,
          private.hash_afd_tipo7(p_m.nsr, v_dh, v_cpf, v_dhg, '02', p_m.offline, v_anterior))
  returning hash into v_anterior;
  update private.contadores_nsr set ultimo_hash_afd = v_anterior where empresa_id = p_m.empresa_id;
end;
$$;
revoke all on function private.gravar_marcacao_afd(public.marcacoes) from public, anon, authenticated;

-- Toda batida nova ganha o tipo 7 na mesma transação (o contador já está travado por registrar_marcacao).
create or replace function private.marcacao_afd_trigger()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.gravar_marcacao_afd(new);
  return new;
end;
$$;
revoke all on function private.marcacao_afd_trigger() from public, anon, authenticated;
create trigger marcacoes_afd_gerar after insert on public.marcacoes
  for each row execute function private.marcacao_afd_trigger();

-- Batidas que já existiam: calcula a cadeia na ordem do NSR.
do $$
declare r public.marcacoes;
begin
  insert into private.contadores_nsr (empresa_id)
    select distinct empresa_id from public.marcacoes on conflict do nothing;
  for r in select * from public.marcacoes order by empresa_id, nsr loop
    perform private.gravar_marcacao_afd(r);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- Histórico das exportações (somente inserção)
-- -----------------------------------------------------------------------------
create table public.exportacoes_fiscais (
  id            uuid primary key default gen_random_uuid(),
  empresa_id    uuid not null references public.empresas(id) on delete restrict,
  usuario_id    uuid not null,
  data_inicio   date not null,
  data_fim      date not null,
  marcacoes     integer not null,
  criado_em     timestamptz not null default now(),
  check (data_fim >= data_inicio)
);
create index exportacoes_fiscais_empresa_idx on public.exportacoes_fiscais (empresa_id, criado_em desc);

create trigger exportacoes_fiscais_imutavel before update or delete on public.exportacoes_fiscais
  for each row execute function private.bloquear_alteracao();
create trigger exportacoes_fiscais_sem_truncate before truncate on public.exportacoes_fiscais
  for each statement execute function private.bloquear_alteracao();

alter table public.exportacoes_fiscais enable row level security;
create policy exportacoes_fiscais_select on public.exportacoes_fiscais for select to authenticated
  using (private.tem_perfil(empresa_id, array['dono', 'admin', 'rh', 'contador']::public.perfil_usuario[]));
revoke all on public.exportacoes_fiscais from anon, authenticated;
grant select on public.exportacoes_fiscais to authenticated;

-- -----------------------------------------------------------------------------
-- Dados para montar o AFD e o AEJ de um período (com CPF aberto — por isso o registro de acesso)
-- -----------------------------------------------------------------------------
create or replace function public.dados_fiscalizacao(p_empresa uuid, p_inicio date, p_fim date)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_e public.empresas;
  v_fuso text;
  v_ini timestamptz;
  v_fim timestamptz;
  v_marc jsonb;
  v_qtd int;
  v_func uuid[];
begin
  if not private.tem_perfil(p_empresa, array['dono', 'admin', 'rh', 'contador']::public.perfil_usuario[]) then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  if p_inicio is null or p_fim is null or p_fim < p_inicio or p_fim - p_inicio > 366 then
    raise exception 'Período inválido (até 1 ano).' using errcode = 'P0001';
  end if;

  select * into v_e from public.empresas where id = p_empresa;
  -- Os limites do período seguem o fuso da matriz (primeira filial cadastrada).
  select fuso into v_fuso from public.filiais where empresa_id = p_empresa order by criado_em limit 1;
  v_fuso := coalesce(v_fuso, 'America/Sao_Paulo');
  v_ini := p_inicio::timestamp at time zone v_fuso;
  v_fim := (p_fim + 1)::timestamp at time zone v_fuso;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', m.id, 'nsr', m.nsr, 'funcionario_id', m.funcionario_id, 'tipo', m.tipo,
           'dia', (m.data_hora at time zone m.fuso)::date,
           'dh', a.dh_marcacao, 'dh_gravacao', a.dh_gravacao, 'coletor', a.coletor, 'offline', a.offline, 'hash', a.hash,
           'desconsiderada', (
             select x.motivo from public.marcacoes_ajustes x
              where x.marcacao_id = m.id and x.tipo = 'desconsiderar' and private.status_ajuste(x.id) = 'aprovado'
              order by x.criado_em desc limit 1)
         ) order by m.nsr), '[]'::jsonb),
         count(*)::int,
         array_agg(distinct m.funcionario_id)
    into v_marc, v_qtd, v_func
    from public.marcacoes m
    join private.marcacoes_afd a on a.marcacao_id = m.id
   where m.empresa_id = p_empresa and m.data_hora >= v_ini and m.data_hora < v_fim;

  -- Quem aparece no AEJ: quem bateu ponto, teve batida incluída, falta ou banco de horas no período.
  select array_agg(distinct id) into v_func from (
    select unnest(coalesce(v_func, '{}')) as id
    union select funcionario_id from public.marcacoes_ajustes
     where empresa_id = p_empresa and tipo = 'incluir' and dia between p_inicio and p_fim
    union select funcionario_id from public.apuracao_diaria
     where empresa_id = p_empresa and data between p_inicio and p_fim and (falta = 'injustificada' or situacao = 'repouso')
    union select funcionario_id from public.banco_horas_lancamentos
     where empresa_id = p_empresa and data between p_inicio and p_fim
  ) u;

  insert into public.exportacoes_fiscais (empresa_id, usuario_id, data_inicio, data_fim, marcacoes)
  values (p_empresa, auth.uid(), p_inicio, p_fim, v_qtd);
  insert into public.log_acesso_dados (empresa_id, usuario_id, entidade, entidade_id, campo, motivo)
  values (p_empresa, auth.uid(), 'fiscalizacao', p_inicio || '/' || p_fim, 'cpf', 'Exportação AFD/AEJ para a fiscalização');

  return jsonb_build_object(
    'empresa', jsonb_build_object('razao_social', v_e.razao_social, 'cnpj', v_e.cnpj),
    'gerado_em', private.dh_portaria(now(), v_fuso),
    'marcacoes', v_marc,
    'funcionarios', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', f.id, 'nome', f.nome,
               'cpf', regexp_replace(coalesce(private.decifrar(f.cpf_cifrado), ''), '\D', '', 'g')) order by f.nome)
        from public.funcionarios f where f.empresa_id = p_empresa and f.id = any (coalesce(v_func, '{}'))), '[]'::jsonb),
    'jornadas', coalesce((
      select jsonb_agg(jsonb_build_object('id', j.id, 'funcionario_id', j.funcionario_id, 'vigente_desde', j.vigente_desde,
                                          'dias', j.dias, 'criado_em', j.criado_em) order by j.vigente_desde, j.criado_em)
        from public.jornadas_funcionario j
       where j.empresa_id = p_empresa and j.funcionario_id = any (coalesce(v_func, '{}')) and j.vigente_desde <= p_fim), '[]'::jsonb),
    'incluidas', coalesce((
      select jsonb_agg(jsonb_build_object('funcionario_id', x.funcionario_id, 'dia', x.dia,
                                          'dh', private.dh_portaria(x.data_hora, x.fuso), 'tipo', x.tipo_marcacao, 'motivo', x.motivo)
                       order by x.data_hora)
        from public.marcacoes_ajustes x
       where x.empresa_id = p_empresa and x.tipo = 'incluir' and x.dia between p_inicio and p_fim
         and private.status_ajuste(x.id) = 'aprovado'), '[]'::jsonb),
    'ausencias', coalesce((
      select jsonb_agg(jsonb_build_object('funcionario_id', a.funcionario_id, 'data', a.data,
                                          'tipo', case when a.falta = 'injustificada' then 2 else 1 end) order by a.data)
        from public.apuracao_diaria a
       where a.empresa_id = p_empresa and a.data between p_inicio and p_fim
         and (a.falta = 'injustificada' or (a.situacao = 'repouso' and not a.feriado))), '[]'::jsonb),
    'banco', coalesce((
      select jsonb_agg(jsonb_build_object('funcionario_id', b.funcionario_id, 'data', b.data, 'minutos', b.minutos) order by b.data, b.id)
        from public.banco_horas_lancamentos b
       where b.empresa_id = p_empresa and b.data between p_inicio and p_fim
         and b.tipo in ('credito', 'debito', 'recalculo', 'ajuste', 'compensacao')), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.dados_fiscalizacao(uuid, date, date) from public, anon;
grant execute on function public.dados_fiscalizacao(uuid, date, date) to authenticated;
