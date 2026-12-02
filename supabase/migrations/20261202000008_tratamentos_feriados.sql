-- =============================================================================
-- Ponto.IA — Migration 008: tratamentos (atestados/abonos), feriados e horário
-- de funcionamento da filial (Fase 1 / Módulo A, Parte 3)
--
--   * Feriados: base NACIONAL carregada pelo sistema (empresa_id nulo, só leitura)
--     + feriados locais da empresa (estaduais/municipais), para a empresa toda ou
--     para uma filial. Carnaval e Corpus Christi entram como ponto facultativo:
--     a empresa "adota" se for feriado na cidade dela.
--   * Tratamentos: atestado, declaração de comparecimento, abono e licença legal.
--     Somente inserção. A situação (pendente/aprovado/recusado/cancelado) vem do
--     último registro em tratamentos_decisoes (também somente inserção).
--     Lançado por dono/admin/RH = aprovado na hora; lançado por gestor = pendente.
--     A marcação original NUNCA muda (Portaria 671).
--   * Anexo (foto/PDF do atestado) é dado de SAÚDE (LGPD art. 11): bucket privado,
--     leitura só dono/admin/RH com 2FA; o painel registra cada acesso.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Feriados
-- -----------------------------------------------------------------------------
create table public.feriados (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid references public.empresas(id) on delete cascade, -- nulo = nacional (sistema)
  filial_id   uuid,                                                   -- nulo = empresa toda
  data        date not null,
  descricao   text not null check (length(trim(descricao)) between 2 and 80),
  tipo        text not null default 'feriado' check (tipo in ('feriado', 'facultativo')),
  criado_por  uuid,
  criado_em   timestamptz not null default now(),
  check (filial_id is null or empresa_id is not null),
  foreign key (empresa_id, filial_id) references public.filiais (empresa_id, id) on delete cascade,
  unique nulls not distinct (empresa_id, filial_id, data)
);
create index feriados_empresa_data_idx on public.feriados (empresa_id, data);

-- Audita só os feriados das empresas (a base nacional é carregada pelo sistema).
create trigger feriados_auditoria_ins after insert on public.feriados
  for each row when (new.empresa_id is not null) execute function private.auditar();
create trigger feriados_auditoria_del after delete on public.feriados
  for each row when (old.empresa_id is not null) execute function private.auditar();

alter table public.feriados enable row level security;
create policy feriados_select on public.feriados for select to authenticated
  using (
    empresa_id is null
    or (filial_id is null and private.pode_acessar_empresa(empresa_id))
    or (filial_id is not null and private.pode_acessar_filial(empresa_id, filial_id))
  );
create policy feriados_insert on public.feriados for insert to authenticated
  with check (
    empresa_id is not null
    and tipo = 'feriado'
    and private.tem_perfil(empresa_id, array['dono','admin','rh']::public.perfil_usuario[])
    and (filial_id is null or private.pode_acessar_filial(empresa_id, filial_id))
  );
create policy feriados_delete on public.feriados for delete to authenticated
  using (
    empresa_id is not null
    and private.tem_perfil(empresa_id, array['dono','admin','rh']::public.perfil_usuario[])
    and (filial_id is null or private.pode_acessar_filial(empresa_id, filial_id))
  );
revoke all on public.feriados from anon, authenticated;
grant select, insert, delete on public.feriados to authenticated;

-- Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário gregoriano).
create or replace function private.pascoa(p_ano int)
returns date language plpgsql immutable set search_path = '' as $$
declare a int; b int; c int; d int; e int; f int; g int; h int; i int; k int; l int; m int; mes int; dia int;
begin
  a := p_ano % 19; b := p_ano / 100; c := p_ano % 100; d := b / 4; e := b % 4;
  f := (b + 8) / 25; g := (b - f + 1) / 3; h := (19 * a + b - d - g + 15) % 30;
  i := c / 4; k := c % 4; l := (32 + 2 * e + 2 * i - h - k) % 7;
  m := (a + 11 * h + 22 * l) / 451;
  mes := (h + l - 7 * m + 114) / 31; dia := ((h + l - 7 * m + 114) % 31) + 1;
  return make_date(p_ano, mes, dia);
end;
$$;
revoke all on function private.pascoa(int) from public, anon, authenticated;

-- Feriados nacionais (Lei 662/49, 6.802/80, 9.093/95, 14.759/23) e pontos facultativos.
insert into public.feriados (empresa_id, data, descricao, tipo)
select null, x.data, x.descricao, x.tipo
  from generate_series(2026, 2035) as ano
  cross join lateral (values
    (make_date(ano, 1, 1),            'Confraternização Universal',               'feriado'),
    (private.pascoa(ano) - 48,        'Carnaval (segunda-feira)',                 'facultativo'),
    (private.pascoa(ano) - 47,        'Carnaval (terça-feira)',                   'facultativo'),
    (private.pascoa(ano) - 2,         'Sexta-feira Santa',                        'feriado'),
    (make_date(ano, 4, 21),           'Tiradentes',                               'feriado'),
    (make_date(ano, 5, 1),            'Dia do Trabalho',                          'feriado'),
    (private.pascoa(ano) + 60,        'Corpus Christi',                           'facultativo'),
    (make_date(ano, 9, 7),            'Independência do Brasil',                  'feriado'),
    (make_date(ano, 10, 12),          'Nossa Senhora Aparecida',                  'feriado'),
    (make_date(ano, 11, 2),           'Finados',                                  'feriado'),
    (make_date(ano, 11, 15),          'Proclamação da República',                 'feriado'),
    (make_date(ano, 11, 20),          'Dia Nacional de Zumbi e da Consciência Negra', 'feriado'),
    (make_date(ano, 12, 25),          'Natal',                                    'feriado')
  ) as x(data, descricao, tipo);

-- -----------------------------------------------------------------------------
-- Horário de funcionamento da filial: 7 posições (seg..dom), null = fechada,
-- ou {"abre":"HH:MM","fecha":"HH:MM"} (fecha antes de abre = atravessa a meia-noite).
-- -----------------------------------------------------------------------------
create or replace function private.horario_funcionamento_valido(p jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  d jsonb;
  hhmm constant text := '^([01]\d|2[0-3]):[0-5]\d$';
begin
  if p is null then return true; end if;
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) <> 7 then return false; end if;
  for d in select value from jsonb_array_elements(p) loop
    continue when d = 'null'::jsonb;
    if jsonb_typeof(d) <> 'object' or (d->>'abre') !~ hhmm or (d->>'fecha') !~ hhmm or d->>'abre' = d->>'fecha' then
      return false;
    end if;
  end loop;
  return true;
end;
$$;
revoke all on function private.horario_funcionamento_valido(jsonb) from public, anon;
grant execute on function private.horario_funcionamento_valido(jsonb) to authenticated;

alter table public.filiais
  add column horario_funcionamento jsonb check (private.horario_funcionamento_valido(horario_funcionamento));
grant update (horario_funcionamento) on public.filiais to authenticated; -- a política filiais_update (dono/admin) continua valendo

-- -----------------------------------------------------------------------------
-- Tratamentos (somente inserção)
-- -----------------------------------------------------------------------------
create table public.tratamentos (
  id              uuid primary key default gen_random_uuid(),
  empresa_id      uuid not null references public.empresas(id) on delete restrict,
  funcionario_id  uuid not null,
  tipo            text not null check (tipo in ('atestado', 'declaracao', 'abono', 'licenca')),
  data_inicio     date not null,
  data_fim        date not null,
  dia_inteiro     boolean not null,
  minutos         integer,
  motivo          text check (length(motivo) <= 300),
  anexo_path      text check (length(anexo_path) <= 200),
  criado_por      uuid,
  criado_em       timestamptz not null default now(),
  foreign key (empresa_id, funcionario_id) references public.funcionarios (empresa_id, id),
  check (data_fim >= data_inicio and data_fim - data_inicio <= 365),
  check (
    (dia_inteiro and minutos is null)
    or (not dia_inteiro and minutos between 1 and 1440 and data_fim = data_inicio)
  )
);
create index tratamentos_func_data_idx on public.tratamentos (funcionario_id, data_inicio, data_fim);
create index tratamentos_empresa_idx on public.tratamentos (empresa_id, criado_em desc);

create trigger tratamentos_imutavel before update or delete on public.tratamentos
  for each row execute function private.bloquear_alteracao();
create trigger tratamentos_sem_truncate before truncate on public.tratamentos
  for each statement execute function private.bloquear_alteracao();
create trigger tratamentos_auditoria after insert on public.tratamentos
  for each row execute function private.auditar();

alter table public.tratamentos enable row level security;
create policy tratamentos_select on public.tratamentos for select to authenticated
  using (exists (
    select 1 from public.funcionarios f
     where f.id = tratamentos.funcionario_id
       and private.pode_acessar_filial(f.empresa_id, f.filial_id)
  ));
revoke all on public.tratamentos from anon, authenticated;
grant select on public.tratamentos to authenticated;

create table public.tratamentos_decisoes (
  id              bigint generated always as identity primary key,
  empresa_id      uuid not null references public.empresas(id) on delete restrict,
  tratamento_id   uuid not null references public.tratamentos(id) on delete restrict,
  status          text not null check (status in ('aprovado', 'recusado', 'cancelado')),
  comentario      text check (length(comentario) <= 300),
  decidido_por    uuid,
  decidido_em     timestamptz not null default now()
);
create index tratamentos_decisoes_idx on public.tratamentos_decisoes (tratamento_id, id desc);

create trigger tratamentos_decisoes_imutavel before update or delete on public.tratamentos_decisoes
  for each row execute function private.bloquear_alteracao();
create trigger tratamentos_decisoes_sem_truncate before truncate on public.tratamentos_decisoes
  for each statement execute function private.bloquear_alteracao();
create trigger tratamentos_decisoes_auditoria after insert on public.tratamentos_decisoes
  for each row execute function private.auditar();

alter table public.tratamentos_decisoes enable row level security;
create policy tratamentos_decisoes_select on public.tratamentos_decisoes for select to authenticated
  using (exists (
    select 1 from public.tratamentos t
      join public.funcionarios f on f.id = t.funcionario_id
     where t.id = tratamentos_decisoes.tratamento_id
       and private.pode_acessar_filial(f.empresa_id, f.filial_id)
  ));
revoke all on public.tratamentos_decisoes from anon, authenticated;
grant select on public.tratamentos_decisoes to authenticated;

-- Situação atual de cada tratamento (respeita o RLS de quem consulta).
create view public.tratamentos_situacao with (security_invoker = true) as
select t.*,
       coalesce(d.status, 'pendente') as status,
       d.comentario as comentario_decisao,
       d.decidido_por,
       d.decidido_em
  from public.tratamentos t
  left join lateral (
    select status, comentario, decidido_por, decidido_em
      from public.tratamentos_decisoes x
     where x.tratamento_id = t.id
     order by x.id desc
     limit 1
  ) d on true;
revoke all on public.tratamentos_situacao from anon, authenticated;
grant select on public.tratamentos_situacao to authenticated;

-- Quem pode LANÇAR: dono/admin/RH (aprovam) e gestor da filial (fica pendente).
create or replace function private.pode_lancar_tratamento(p_funcionario uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select private.pode_acessar_filial(f.empresa_id, f.filial_id)
       and private.perfil_na_empresa(f.empresa_id) in ('dono', 'admin', 'rh', 'gestor')
       and (private.perfil_na_empresa(f.empresa_id) = 'gestor' or private.sessao_aal2())
      from public.funcionarios f where f.id = p_funcionario
  ), false);
$$;
revoke all on function private.pode_lancar_tratamento(uuid) from public, anon;
grant execute on function private.pode_lancar_tratamento(uuid) to authenticated;

create or replace function public.registrar_tratamento(
  p_funcionario  uuid,
  p_tipo         text,
  p_inicio       date,
  p_fim          date,
  p_dia_inteiro  boolean,
  p_minutos      integer default null,
  p_motivo       text default null,
  p_anexo_path   text default null
)
returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_f public.funcionarios;
  v_id uuid;
begin
  if not private.pode_lancar_tratamento(p_funcionario) then
    raise exception 'Sem permissão para lançar atestado ou abono para este funcionário.' using errcode = '42501';
  end if;
  select * into v_f from public.funcionarios where id = p_funcionario;
  if p_inicio is null or p_fim is null or p_inicio < current_date - 730 or p_fim > current_date + 400 then
    raise exception 'Período inválido.' using errcode = 'P0001';
  end if;
  if p_anexo_path is not null and p_anexo_path not like v_f.empresa_id::text || '/' || v_f.id::text || '/%' then
    raise exception 'Anexo inválido.' using errcode = 'P0001';
  end if;
  insert into public.tratamentos (empresa_id, funcionario_id, tipo, data_inicio, data_fim, dia_inteiro, minutos, motivo, anexo_path, criado_por)
  values (v_f.empresa_id, v_f.id, p_tipo, p_inicio, p_fim, p_dia_inteiro,
          case when p_dia_inteiro then null else p_minutos end,
          nullif(trim(p_motivo), ''), p_anexo_path, auth.uid())
  returning id into v_id;
  -- Dono/admin/RH lançando: já fica aprovado.
  if private.pode_gerir_funcionario(p_funcionario) then
    insert into public.tratamentos_decisoes (empresa_id, tratamento_id, status, decidido_por)
    values (v_f.empresa_id, v_id, 'aprovado', auth.uid());
  end if;
  return v_id;
end;
$$;
revoke all on function public.registrar_tratamento(uuid, text, date, date, boolean, integer, text, text) from public, anon;
grant execute on function public.registrar_tratamento(uuid, text, date, date, boolean, integer, text, text) to authenticated;

-- Aprovar, recusar ou cancelar (só dono/admin/RH com 2FA).
create or replace function public.decidir_tratamento(p_tratamento uuid, p_status text, p_comentario text default null)
returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_t public.tratamentos;
  v_atual text;
begin
  select * into v_t from public.tratamentos where id = p_tratamento;
  if v_t.id is null or not private.pode_gerir_funcionario(v_t.funcionario_id) then
    raise exception 'Sem permissão para decidir este lançamento.' using errcode = '42501';
  end if;
  select status into v_atual from public.tratamentos_decisoes where tratamento_id = v_t.id order by id desc limit 1;
  if v_atual = 'cancelado' then
    raise exception 'Este lançamento já foi cancelado.' using errcode = 'P0001';
  end if;
  if p_status = 'cancelado' and v_atual is distinct from 'aprovado' then
    raise exception 'Só um lançamento aprovado pode ser cancelado.' using errcode = 'P0001';
  end if;
  if p_status in ('aprovado', 'recusado') and v_atual is not null then
    raise exception 'Este lançamento já foi decidido.' using errcode = 'P0001';
  end if;
  insert into public.tratamentos_decisoes (empresa_id, tratamento_id, status, comentario, decidido_por)
  values (v_t.empresa_id, v_t.id, p_status, nullif(trim(p_comentario), ''), auth.uid());
end;
$$;
revoke all on function public.decidir_tratamento(uuid, text, text) from public, anon;
grant execute on function public.decidir_tratamento(uuid, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Storage: anexos de tratamentos (PRIVADO). Caminho: <empresa>/<funcionario>/<arquivo>
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('anexos-tratamentos', 'anexos-tratamentos', false, 2097152, array['image/jpeg', 'image/webp', 'image/png', 'application/pdf'])
on conflict (id) do nothing;

-- Leitura: só dono/admin/RH (dado de saúde).
create policy anexos_tratamentos_leitura on storage.objects for select to authenticated
  using (
    bucket_id = 'anexos-tratamentos'
    and exists (
      select 1 from public.funcionarios f
       where f.id = ((storage.foldername(name))[2])::uuid
         and f.empresa_id = ((storage.foldername(name))[1])::uuid
         and private.pode_gerir_funcionario(f.id)
    )
  );
create policy anexos_tratamentos_envio on storage.objects for insert to authenticated
  with check (
    bucket_id = 'anexos-tratamentos'
    and exists (
      select 1 from public.funcionarios f
       where f.id = ((storage.foldername(name))[2])::uuid
         and f.empresa_id = ((storage.foldername(name))[1])::uuid
         and private.pode_lancar_tratamento(f.id)
    )
  );
-- Remoção só do próprio envio que não chegou a virar lançamento (falha no meio do caminho).
create policy anexos_tratamentos_remocao on storage.objects for delete to authenticated
  using (
    bucket_id = 'anexos-tratamentos'
    and owner_id = auth.uid()::text
    and not exists (select 1 from public.tratamentos t where t.anexo_path = storage.objects.name)
  );
