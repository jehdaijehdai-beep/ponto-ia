-- =============================================================================
-- Ponto.IA — Migration 013: fechamento mensal (Fase 3 / Módulo F, Parte 1)
--
--   * Fechar o mês: recalcula todos os dias e TRAVA a competência. Depois disso
--     nada muda nela: apuração, banco de horas, atestados, feriados e jornada.
--     Correções entram como ajuste no mês seguinte (ou o dono reabre, com motivo).
--   * Cada PDF gerado vira uma versão com um código de verificação aleatório
--     (impresso e no QR Code) e a impressão digital SHA-256 do arquivo; a página
--     pública /fechamento/<código> confirma se o documento é autêntico e atual.
--   * PDF e planilha em armazenamento privado (só dono/admin/RH).
--   * Sem envio por e-mail (decisão de 02/12/2026): gerar, guardar e baixar.
-- =============================================================================

create table public.fechamentos_mensais (
  id                 uuid primary key default gen_random_uuid(),
  empresa_id         uuid not null references public.empresas(id) on delete restrict,
  competencia        date not null check (extract(day from competencia) = 1),
  status             text not null check (status in ('fechado', 'reaberto')),
  fechado_em         timestamptz not null default now(),
  fechado_por        uuid,
  reaberto_em        timestamptz,
  reaberto_por       uuid,
  motivo_reabertura  text check (length(motivo_reabertura) <= 300),
  unique (empresa_id, competencia)
);
create trigger fechamentos_auditoria after insert or update on public.fechamentos_mensais
  for each row execute function private.auditar();

alter table public.fechamentos_mensais enable row level security;
create policy fechamentos_select on public.fechamentos_mensais for select to authenticated
  using (private.tem_perfil(empresa_id, array['dono','admin','rh']::public.perfil_usuario[]));
revoke all on public.fechamentos_mensais from anon, authenticated;
grant select on public.fechamentos_mensais to authenticated;

create table public.fechamentos_documentos (
  id             uuid primary key default gen_random_uuid(),
  empresa_id     uuid not null references public.empresas(id) on delete restrict,
  fechamento_id  uuid not null references public.fechamentos_mensais(id) on delete restrict,
  versao         integer not null check (versao >= 1),
  codigo         text not null unique check (codigo ~ '^[0-9a-f]{32}$'),   -- código de verificação impresso (aleatório)
  sha256_pdf     text not null check (sha256_pdf ~ '^[0-9a-f]{64}$'),     -- impressão digital do arquivo
  pdf_path       text not null check (length(pdf_path) <= 200),
  csv_path       text check (length(csv_path) <= 200),
  gerado_em      timestamptz not null default now(),
  gerado_por     uuid,
  unique (fechamento_id, versao)
);
create trigger fechamentos_documentos_imutavel before update or delete on public.fechamentos_documentos
  for each row execute function private.bloquear_alteracao();
create trigger fechamentos_documentos_sem_truncate before truncate on public.fechamentos_documentos
  for each statement execute function private.bloquear_alteracao();
create trigger fechamentos_documentos_auditoria after insert on public.fechamentos_documentos
  for each row execute function private.auditar();

alter table public.fechamentos_documentos enable row level security;
create policy fechamentos_documentos_select on public.fechamentos_documentos for select to authenticated
  using (private.tem_perfil(empresa_id, array['dono','admin','rh']::public.perfil_usuario[]));
revoke all on public.fechamentos_documentos from anon, authenticated;
grant select on public.fechamentos_documentos to authenticated;

create or replace function private.mes_fechado(p_empresa uuid, p_data date)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.fechamentos_mensais
     where empresa_id = p_empresa and competencia = date_trunc('month', p_data)::date and status = 'fechado'
  );
$$;
revoke all on function private.mes_fechado(uuid, date) from public, anon;
grant execute on function private.mes_fechado(uuid, date) to authenticated;

-- Algum mês fechado entre duas datas?
create or replace function private.periodo_tem_mes_fechado(p_empresa uuid, p_de date, p_ate date)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.fechamentos_mensais
     where empresa_id = p_empresa and status = 'fechado'
       and competencia between date_trunc('month', p_de)::date and date_trunc('month', p_ate)::date
  );
$$;
revoke all on function private.periodo_tem_mes_fechado(uuid, date, date) from public, anon;
grant execute on function private.periodo_tem_mes_fechado(uuid, date, date) to authenticated;

-- -----------------------------------------------------------------------------
-- Travas do mês fechado
-- -----------------------------------------------------------------------------
create or replace function private.apurar_funcionario_dia(p_func uuid, p_data date)
returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  f record; j record; r record;
  v_marc int[]; v_feriado boolean; v_inteiro boolean; v_min int; v_compensa boolean;
  v_res jsonb; v_desejado int := 0; v_lancado int; v_ja_lancou boolean; v_diff int;
  v_regime text := case when p_data < date '2026-12-16' then 'ate_15_12_2026' else 'novo' end;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_func::text || p_data::text, 0));

  select fu.id, fu.empresa_id, fu.filial_id, fl.fuso into f
    from public.funcionarios fu join public.filiais fl on fl.id = fu.filial_id
   where fu.id = p_func;
  if f.id is null or p_data >= (now() at time zone f.fuso)::date then return false; end if;
  -- Mês fechado: nada muda (correções entram como ajuste no mês seguinte).
  if private.mes_fechado(f.empresa_id, p_data) then return false; end if;

  select re.tolerancia_marcacao_min tm, re.tolerancia_dia_min td, re.destino_saldo destino, re.prazo_banco prazo into r
    from public.regras_empresa re where re.empresa_id = f.empresa_id;

  select id, dias into j from public.jornadas_funcionario
   where funcionario_id = p_func and vigente_desde <= p_data
   order by vigente_desde desc, criado_em desc limit 1;

  if j.id is null then
    delete from public.apuracao_diaria where funcionario_id = p_func and data = p_data;
  else
    select coalesce(array_agg(
             extract(hour from (m.data_hora at time zone m.fuso))::int * 60 + extract(minute from (m.data_hora at time zone m.fuso))::int
             order by m.data_hora), '{}')
      into v_marc
      from public.marcacoes m
     where m.funcionario_id = p_func
       and m.data_hora >= (p_data - 1)::timestamp at time zone 'UTC'
       and m.data_hora <  (p_data + 2)::timestamp at time zone 'UTC'
       and (m.data_hora at time zone m.fuso)::date = p_data;

    select exists (
      select 1 from public.feriados fe
       where fe.data = p_data and fe.tipo = 'feriado'
         and (fe.empresa_id is null or (fe.empresa_id = f.empresa_id and (fe.filial_id is null or fe.filial_id = f.filial_id)))
    ) into v_feriado;

    select bool_or(t.dia_inteiro), sum(t.minutos) filter (where not t.dia_inteiro), bool_and(t.tipo = 'folga_banco')
      into v_inteiro, v_min, v_compensa
      from public.tratamentos t
     where t.funcionario_id = p_func and p_data between t.data_inicio and t.data_fim
       and (select d.status from public.tratamentos_decisoes d where d.tratamento_id = t.id order by d.id desc limit 1) = 'aprovado';

    v_res := private.apurar_calculo(j.dias -> (extract(isodow from p_data)::int - 1), v_marc, v_feriado,
                                    coalesce(v_inteiro, false), v_min, coalesce(r.tm, 5), coalesce(r.td, 10), 'passado',
                                    coalesce(v_compensa, false));

    insert into public.apuracao_diaria as a (
      empresa_id, funcionario_id, data, jornada_id, previsto_min, trabalhado_min, saldo_min, extra_min, extra_repouso_min,
      atraso_min, devido_min, abonado_min, compensado_min, noturno_min, intervalo_min, falta, situacao, tolerancia_aplicada,
      feriado, alertas, regime, calculado_em)
    values (
      f.empresa_id, p_func, p_data, j.id, (v_res->>'previsto')::int, (v_res->>'trabalhado')::int, (v_res->>'saldo')::int,
      (v_res->>'extra')::int, (v_res->>'extra_repouso')::int, (v_res->>'atraso')::int, (v_res->>'devido')::int,
      (v_res->>'abonado')::int, (v_res->>'compensado')::int, (v_res->>'noturno')::int, (v_res->>'intervalo')::int,
      v_res->>'falta', v_res->>'situacao', (v_res->>'tolerancia')::boolean, v_feriado,
      array(select jsonb_array_elements_text(v_res->'alertas')), v_regime, now())
    on conflict (funcionario_id, data) do update set
      jornada_id = excluded.jornada_id, previsto_min = excluded.previsto_min, trabalhado_min = excluded.trabalhado_min,
      saldo_min = excluded.saldo_min, extra_min = excluded.extra_min, extra_repouso_min = excluded.extra_repouso_min,
      atraso_min = excluded.atraso_min, devido_min = excluded.devido_min, abonado_min = excluded.abonado_min,
      compensado_min = excluded.compensado_min, noturno_min = excluded.noturno_min, intervalo_min = excluded.intervalo_min,
      falta = excluded.falta, situacao = excluded.situacao, tolerancia_aplicada = excluded.tolerancia_aplicada,
      feriado = excluded.feriado, alertas = excluded.alertas, regime = excluded.regime, calculado_em = excluded.calculado_em;

    if coalesce(r.destino, 'banco') in ('banco', 'misto') and v_res->>'situacao' in ('normal', 'repouso', 'falta') then
      v_desejado := (v_res->>'saldo')::int;
    end if;
  end if;

  select coalesce(sum(minutos), 0), count(*) > 0 into v_lancado, v_ja_lancou
    from public.banco_horas_lancamentos
   where funcionario_id = p_func and data = p_data and origem = 'apuracao';
  v_diff := v_desejado - v_lancado;
  if v_diff <> 0 then
    insert into public.banco_horas_lancamentos (empresa_id, funcionario_id, data, minutos, tipo, origem, regime, vence_em, motivo)
    values (
      f.empresa_id, p_func, p_data, v_diff,
      case when v_ja_lancou then 'recalculo'
           when v_diff < 0 and coalesce((v_res->>'compensado')::int, 0) > 0 then 'compensacao'
           when v_diff > 0 then 'credito' else 'debito' end,
      'apuracao', v_regime,
      case coalesce(r.prazo, '6m')
        when 'mes' then (date_trunc('month', p_data) + interval '1 month - 1 day')::date
        when '12m' then (p_data + interval '12 months')::date
        else (p_data + interval '6 months')::date
      end,
      case when v_ja_lancou then 'Recálculo do dia (batida, atestado, feriado, jornada ou regra alterados)'
           when v_diff < 0 and coalesce((v_res->>'compensado')::int, 0) > 0 then 'Folga do banco de horas'
           else 'Saldo do dia' end
    );
  end if;
  return true;
end;
$$;

create or replace function private.travar_mes_fechado()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_empresa uuid; v_de date; v_ate date; v_t record;
  v_msg constant text := 'Este mês já foi fechado. Faça a correção como ajuste no mês seguinte ou peça ao dono para reabrir o mês.';
begin
  if tg_table_name = 'banco_horas_lancamentos' then
    if new.origem = 'sistema' then return new; end if;
    v_empresa := new.empresa_id; v_de := new.data; v_ate := new.data;
  elsif tg_table_name = 'tratamentos' then
    v_empresa := new.empresa_id; v_de := new.data_inicio; v_ate := new.data_fim;
  elsif tg_table_name = 'tratamentos_decisoes' then
    select empresa_id, data_inicio, data_fim into v_t from public.tratamentos where id = new.tratamento_id;
    v_empresa := v_t.empresa_id; v_de := v_t.data_inicio; v_ate := v_t.data_fim;
  elsif tg_table_name = 'feriados' then
    if tg_op = 'DELETE' then v_empresa := old.empresa_id; v_de := old.data;
    else v_empresa := new.empresa_id; v_de := new.data; end if;
    v_ate := v_de;
    if v_empresa is null then
      if tg_op = 'DELETE' then return old; end if;
      return new;
    end if;
  elsif tg_table_name = 'jornadas_funcionario' then
    v_empresa := new.empresa_id; v_de := new.vigente_desde; v_ate := new.vigente_desde;
  end if;
  if private.periodo_tem_mes_fechado(v_empresa, v_de, v_ate) then
    raise exception '%', v_msg using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function private.travar_mes_fechado() from public, anon, authenticated;

create trigger banco_horas_mes_fechado before insert on public.banco_horas_lancamentos
  for each row execute function private.travar_mes_fechado();
create trigger tratamentos_mes_fechado before insert on public.tratamentos
  for each row execute function private.travar_mes_fechado();
create trigger tratamentos_decisoes_mes_fechado before insert on public.tratamentos_decisoes
  for each row execute function private.travar_mes_fechado();
create trigger feriados_mes_fechado before insert or delete on public.feriados
  for each row execute function private.travar_mes_fechado();
create trigger jornadas_mes_fechado before insert on public.jornadas_funcionario
  for each row execute function private.travar_mes_fechado();

-- -----------------------------------------------------------------------------
-- Fechar, reabrir e registrar documentos
-- -----------------------------------------------------------------------------
create or replace function public.fechar_mes(p_empresa uuid, p_competencia date)
returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_comp date := date_trunc('month', p_competencia)::date;
  v_fim date := (date_trunc('month', p_competencia) + interval '1 month - 1 day')::date;
  v_id uuid; v_status text; f record;
begin
  if not private.tem_perfil(p_empresa, array['dono','admin','rh']::public.perfil_usuario[]) then
    raise exception 'Sem permissão para fechar o mês.' using errcode = '42501';
  end if;
  if v_fim >= (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'Só é possível fechar um mês que já terminou.' using errcode = 'P0001';
  end if;
  select id, status into v_id, v_status from public.fechamentos_mensais where empresa_id = p_empresa and competencia = v_comp;
  if v_status = 'fechado' then raise exception 'Este mês já está fechado.' using errcode = 'P0001'; end if;

  -- Recalcula tudo antes de travar (pega atestados, feriados e batidas de última hora).
  for f in select id from public.funcionarios where empresa_id = p_empresa loop
    perform private.apurar_periodo(f.id, v_comp, v_fim);
  end loop;

  if v_id is null then
    insert into public.fechamentos_mensais (empresa_id, competencia, status, fechado_por)
    values (p_empresa, v_comp, 'fechado', auth.uid()) returning id into v_id;
  else
    update public.fechamentos_mensais
       set status = 'fechado', fechado_em = now(), fechado_por = auth.uid()
     where id = v_id;
  end if;
  return v_id;
end;
$$;

create or replace function public.reabrir_mes(p_empresa uuid, p_competencia date, p_motivo text)
returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.tem_perfil(p_empresa, array['dono']::public.perfil_usuario[]) then
    raise exception 'Só o dono da empresa pode reabrir um mês fechado.' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 10 then
    raise exception 'Explique o motivo da reabertura (mínimo 10 letras).' using errcode = 'P0001';
  end if;
  update public.fechamentos_mensais
     set status = 'reaberto', reaberto_em = now(), reaberto_por = auth.uid(), motivo_reabertura = trim(p_motivo)
   where empresa_id = p_empresa and competencia = date_trunc('month', p_competencia)::date and status = 'fechado';
  if not found then raise exception 'Este mês não está fechado.' using errcode = 'P0001'; end if;
end;
$$;

create or replace function public.registrar_documento_fechamento(p_fechamento uuid, p_codigo text, p_sha256 text, p_pdf_path text, p_csv_path text)
returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare v_f public.fechamentos_mensais; v_versao int;
begin
  select * into v_f from public.fechamentos_mensais where id = p_fechamento;
  if v_f.id is null or not private.tem_perfil(v_f.empresa_id, array['dono','admin','rh']::public.perfil_usuario[]) then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  if v_f.status <> 'fechado' then raise exception 'O mês precisa estar fechado para gerar o documento.' using errcode = 'P0001'; end if;
  if p_pdf_path not like v_f.empresa_id::text || '/%' or (p_csv_path is not null and p_csv_path not like v_f.empresa_id::text || '/%') then
    raise exception 'Arquivo inválido.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_fechamento::text, 0));
  select coalesce(max(versao), 0) + 1 into v_versao from public.fechamentos_documentos where fechamento_id = p_fechamento;
  insert into public.fechamentos_documentos (empresa_id, fechamento_id, versao, codigo, sha256_pdf, pdf_path, csv_path, gerado_por)
  values (v_f.empresa_id, v_f.id, v_versao, p_codigo, p_sha256, p_pdf_path, p_csv_path, auth.uid());
  return v_versao;
end;
$$;

-- Validação pública pelo código do PDF (mostra só o mínimo).
create or replace function public.fechamento_por_codigo(p_codigo text)
returns table (razao_social text, cnpj text, competencia date, versao integer, gerado_em timestamptz, sha256_pdf text, situacao text)
language sql stable security definer set search_path = '' as $$
  select e.razao_social, e.cnpj, fm.competencia, d.versao, d.gerado_em, d.sha256_pdf,
         case
           when fm.status <> 'fechado' then 'reaberto'
           when d.versao < (select max(x.versao) from public.fechamentos_documentos x where x.fechamento_id = d.fechamento_id) then 'substituido'
           else 'valido'
         end
    from public.fechamentos_documentos d
    join public.fechamentos_mensais fm on fm.id = d.fechamento_id
    join public.empresas e on e.id = d.empresa_id
   where p_codigo ~ '^[0-9a-f]{32}$' and d.codigo = p_codigo;
$$;

revoke all on function public.fechar_mes(uuid, date), public.reabrir_mes(uuid, date, text),
  public.registrar_documento_fechamento(uuid, text, text, text, text), public.fechamento_por_codigo(text) from public, anon;
grant execute on function public.fechar_mes(uuid, date), public.reabrir_mes(uuid, date, text),
  public.registrar_documento_fechamento(uuid, text, text, text, text) to authenticated;
grant execute on function public.fechamento_por_codigo(text) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- Storage: PDF e planilha do fechamento (PRIVADO). Caminho: <empresa>/<AAAA-MM>/<arquivo>
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fechamentos', 'fechamentos', false, 20971520, array['application/pdf', 'text/csv'])
on conflict (id) do nothing;

create policy fechamentos_leitura on storage.objects for select to authenticated
  using (bucket_id = 'fechamentos'
         and private.tem_perfil(((storage.foldername(name))[1])::uuid, array['dono','admin','rh']::public.perfil_usuario[]));
create policy fechamentos_envio on storage.objects for insert to authenticated
  with check (bucket_id = 'fechamentos'
              and private.tem_perfil(((storage.foldername(name))[1])::uuid, array['dono','admin','rh']::public.perfil_usuario[]));
