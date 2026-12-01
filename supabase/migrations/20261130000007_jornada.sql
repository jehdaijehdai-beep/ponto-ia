-- =============================================================================
-- Ponto.IA — Migration 007: jornada contratual e regras da empresa (Fase 1 / Módulo A)
--
--   * Jornada do funcionário com DATA DE VIGÊNCIA e histórico somente inserção:
--     mudar a jornada = nova linha a partir de uma data (meses fechados não mudam).
--   * Regras da empresa (tolerâncias, destino do saldo, norma coletiva).
--     Padrão do saldo positivo: BANCO DE HORAS (decisão do produto, 30/11/2026).
--   * As regras legais (44h → 42h → 40h, EC 141/2026) ficam no motor de cálculo,
--     aplicadas pela data de cada dia trabalhado.
-- =============================================================================

create table public.jornadas_funcionario (
  id                uuid primary key default gen_random_uuid(),
  empresa_id        uuid not null references public.empresas(id) on delete restrict,
  funcionario_id    uuid not null,
  vigente_desde     date not null,
  tipo              text not null check (tipo in ('5x2', 'compensatoria_cct', '12x36', 'turno_revezamento', 'parcial', 'sem_controle', 'personalizada')),
  -- 7 posições (seg..dom); cada uma null (folga) ou {"entrada","saida_intervalo","volta_intervalo","saida"} em "HH:MM"
  dias              jsonb not null check (jsonb_typeof(dias) = 'array' and jsonb_array_length(dias) = 7),
  carga_semanal_min integer not null check (carga_semanal_min between 0 and 4200),
  observacao        text check (length(observacao) <= 300),
  criado_por        uuid,
  criado_em         timestamptz not null default now(),
  foreign key (empresa_id, funcionario_id) references public.funcionarios (empresa_id, id)
);
create index jornadas_funcionario_idx on public.jornadas_funcionario (funcionario_id, vigente_desde desc, criado_em desc);

create trigger jornadas_imutavel before update or delete on public.jornadas_funcionario
  for each row execute function private.bloquear_alteracao();
create trigger jornadas_sem_truncate before truncate on public.jornadas_funcionario
  for each statement execute function private.bloquear_alteracao();
create trigger jornadas_auditoria after insert on public.jornadas_funcionario
  for each row execute function private.auditar();

alter table public.jornadas_funcionario enable row level security;
create policy jornadas_select on public.jornadas_funcionario for select to authenticated
  using (exists (
    select 1 from public.funcionarios f
     where f.id = jornadas_funcionario.funcionario_id
       and private.pode_acessar_filial(f.empresa_id, f.filial_id)
  ));
revoke all on public.jornadas_funcionario from authenticated, anon;
grant select on public.jornadas_funcionario to authenticated;

-- Valida o formato de cada dia ("HH:MM", saída depois da entrada, intervalo dentro do período).
create or replace function private.jornada_dias_validos(p_dias jsonb)
returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  d jsonb;
  e int; si int; vi int; s int;
  hhmm constant text := '^([01]\d|2[0-3]):[0-5]\d$';
begin
  for d in select value from jsonb_array_elements(p_dias) loop
    continue when d = 'null'::jsonb;
    if jsonb_typeof(d) <> 'object' or not (d ? 'entrada') or not (d ? 'saida') then return false; end if;
    if (d->>'entrada') !~ hhmm or (d->>'saida') !~ hhmm then return false; end if;
    e := split_part(d->>'entrada', ':', 1)::int * 60 + split_part(d->>'entrada', ':', 2)::int;
    s := split_part(d->>'saida', ':', 1)::int * 60 + split_part(d->>'saida', ':', 2)::int;
    if s <= e then s := s + 1440; end if; -- jornada que atravessa a meia-noite
    if coalesce(d->>'saida_intervalo', '') <> '' or coalesce(d->>'volta_intervalo', '') <> '' then
      if (d->>'saida_intervalo') !~ hhmm or (d->>'volta_intervalo') !~ hhmm then return false; end if;
      si := split_part(d->>'saida_intervalo', ':', 1)::int * 60 + split_part(d->>'saida_intervalo', ':', 2)::int;
      vi := split_part(d->>'volta_intervalo', ':', 1)::int * 60 + split_part(d->>'volta_intervalo', ':', 2)::int;
      if si < e then si := si + 1440; end if;
      if vi < si then vi := vi + 1440; end if;
      if not (e < si and si < vi and vi < s) then return false; end if;
    end if;
  end loop;
  return true;
end;
$$;

create or replace function public.definir_jornada(
  p_funcionario   uuid,
  p_vigente_desde date,
  p_tipo          text,
  p_dias          jsonb,
  p_carga_min     integer,
  p_observacao    text default null
)
returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_f public.funcionarios;
  v_id uuid;
begin
  if not private.pode_gerir_funcionario(p_funcionario) then
    raise exception 'Sem permissão para alterar a jornada deste funcionário.' using errcode = '42501';
  end if;
  select * into v_f from public.funcionarios where id = p_funcionario;
  if p_vigente_desde is null or p_vigente_desde < date '2020-01-01' or p_vigente_desde > current_date + 400 then
    raise exception 'Data de início da jornada inválida.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_dias) <> 'array' or jsonb_array_length(p_dias) <> 7 or not private.jornada_dias_validos(p_dias) then
    raise exception 'Horários da jornada inválidos. Confira entrada, intervalo e saída de cada dia.' using errcode = 'P0001';
  end if;
  insert into public.jornadas_funcionario (empresa_id, funcionario_id, vigente_desde, tipo, dias, carga_semanal_min, observacao, criado_por)
  values (v_f.empresa_id, v_f.id, p_vigente_desde, p_tipo, p_dias, p_carga_min, nullif(trim(p_observacao), ''), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function private.jornada_dias_validos(jsonb) from public, anon;
grant execute on function private.jornada_dias_validos(jsonb) to authenticated;
revoke all on function public.definir_jornada(uuid, date, text, jsonb, integer, text) from public, anon;
grant execute on function public.definir_jornada(uuid, date, text, jsonb, integer, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Regras da empresa
-- -----------------------------------------------------------------------------
create table public.regras_empresa (
  empresa_id                uuid primary key references public.empresas(id) on delete cascade,
  atividade                 text not null default 'comercio' check (atividade in ('comercio', 'outras')),
  tolerancia_marcacao_min   integer not null default 5 check (tolerancia_marcacao_min between 0 and 5),
  tolerancia_dia_min        integer not null default 10 check (tolerancia_dia_min between 0 and 10),
  destino_saldo             text not null default 'banco' check (destino_saldo in ('banco', 'pagar', 'misto')),
  prazo_banco               text not null default '6m' check (prazo_banco in ('mes', '6m', '12m')),
  perc_extra_util           integer not null default 50 check (perc_extra_util between 50 and 200),
  perc_extra_repouso        integer not null default 100 check (perc_extra_repouso between 100 and 300),
  norma_coletiva_8h24       boolean not null default false,
  regime_compensatorio_cct  boolean not null default false,
  regra_8h24_stf            boolean not null default false,
  divisor_convencao         integer check (divisor_convencao between 100 and 220),
  atualizado_em             timestamptz not null default now()
);
create trigger regras_empresa_atualizado_em before update on public.regras_empresa
  for each row execute function private.definir_atualizado_em();
create trigger regras_empresa_auditoria after insert or update on public.regras_empresa
  for each row execute function private.auditar();

alter table public.regras_empresa enable row level security;
create policy regras_select on public.regras_empresa for select to authenticated
  using (private.pode_acessar_empresa(empresa_id));
create policy regras_insert on public.regras_empresa for insert to authenticated
  with check (private.tem_perfil(empresa_id, array['dono','admin']::public.perfil_usuario[]));
create policy regras_update on public.regras_empresa for update to authenticated
  using (private.tem_perfil(empresa_id, array['dono','admin']::public.perfil_usuario[]))
  with check (private.tem_perfil(empresa_id, array['dono','admin']::public.perfil_usuario[]));
revoke all on public.regras_empresa from anon;
revoke delete, truncate on public.regras_empresa from authenticated;
