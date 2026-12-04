-- Ponto.IA — Etapa 2 do plano de melhorias: tratamento de batidas (Portaria MTE 671/2021).
-- A batida original nunca muda (cadeia de hash/NSR). O ajuste é um registro à parte, somente-inserção:
--   * incluir: a batida que o funcionário esqueceu (fica marcada como "incluída" no espelho);
--   * desconsiderar: uma batida errada (continua no registro original, mas não conta no cálculo).
-- Sempre com motivo. Dono/admin/RH lançam já aprovado; gestor e o próprio funcionário (Meu ponto) pedem,
-- e dono/admin/RH aprovam ou recusam. Aprovar/cancelar recalcula o dia na hora. Mês fechado não muda.

-- -----------------------------------------------------------------------------
-- Tabelas (somente inserção)
-- -----------------------------------------------------------------------------
create table public.marcacoes_ajustes (
  id              uuid primary key default gen_random_uuid(),
  empresa_id      uuid not null references public.empresas(id) on delete restrict,
  funcionario_id  uuid not null,
  tipo            text not null check (tipo in ('incluir', 'desconsiderar')),
  dia             date not null,
  -- incluir
  data_hora       timestamptz,
  fuso            text,
  tipo_marcacao   public.tipo_marcacao,
  -- desconsiderar
  marcacao_id     uuid references public.marcacoes(id) on delete restrict,
  motivo          text not null check (length(motivo) between 10 and 300),
  origem          text not null check (origem in ('painel', 'funcionario')),
  criado_por      uuid,
  criado_em       timestamptz not null default now(),
  foreign key (empresa_id, funcionario_id) references public.funcionarios (empresa_id, id),
  check (
    (tipo = 'incluir' and data_hora is not null and fuso is not null and tipo_marcacao is not null and marcacao_id is null)
    or (tipo = 'desconsiderar' and marcacao_id is not null and data_hora is null)
  )
);
create index marcacoes_ajustes_func_dia_idx on public.marcacoes_ajustes (funcionario_id, dia);
create index marcacoes_ajustes_marcacao_idx on public.marcacoes_ajustes (marcacao_id) where marcacao_id is not null;
create index marcacoes_ajustes_empresa_idx on public.marcacoes_ajustes (empresa_id, criado_em desc);

create trigger marcacoes_ajustes_imutavel before update or delete on public.marcacoes_ajustes
  for each row execute function private.bloquear_alteracao();
create trigger marcacoes_ajustes_sem_truncate before truncate on public.marcacoes_ajustes
  for each statement execute function private.bloquear_alteracao();
create trigger marcacoes_ajustes_auditoria after insert on public.marcacoes_ajustes
  for each row execute function private.auditar();

alter table public.marcacoes_ajustes enable row level security;
create policy marcacoes_ajustes_select on public.marcacoes_ajustes for select to authenticated
  using (exists (
    select 1 from public.funcionarios f
     where f.id = marcacoes_ajustes.funcionario_id
       and private.pode_acessar_filial(f.empresa_id, f.filial_id)
  ));
revoke all on public.marcacoes_ajustes from anon, authenticated;
grant select on public.marcacoes_ajustes to authenticated;

create table public.marcacoes_ajustes_decisoes (
  id            bigint generated always as identity primary key,
  empresa_id    uuid not null references public.empresas(id) on delete restrict,
  ajuste_id     uuid not null references public.marcacoes_ajustes(id) on delete restrict,
  status        text not null check (status in ('aprovado', 'recusado', 'cancelado')),
  comentario    text check (length(comentario) <= 300),
  decidido_por  uuid,
  decidido_em   timestamptz not null default now()
);
create index marcacoes_ajustes_decisoes_idx on public.marcacoes_ajustes_decisoes (ajuste_id, id desc);

create trigger marcacoes_ajustes_decisoes_imutavel before update or delete on public.marcacoes_ajustes_decisoes
  for each row execute function private.bloquear_alteracao();
create trigger marcacoes_ajustes_decisoes_sem_truncate before truncate on public.marcacoes_ajustes_decisoes
  for each statement execute function private.bloquear_alteracao();
create trigger marcacoes_ajustes_decisoes_auditoria after insert on public.marcacoes_ajustes_decisoes
  for each row execute function private.auditar();

alter table public.marcacoes_ajustes_decisoes enable row level security;
create policy marcacoes_ajustes_decisoes_select on public.marcacoes_ajustes_decisoes for select to authenticated
  using (exists (
    select 1 from public.marcacoes_ajustes a
      join public.funcionarios f on f.id = a.funcionario_id
     where a.id = marcacoes_ajustes_decisoes.ajuste_id
       and private.pode_acessar_filial(f.empresa_id, f.filial_id)
  ));
revoke all on public.marcacoes_ajustes_decisoes from anon, authenticated;
grant select on public.marcacoes_ajustes_decisoes to authenticated;

-- Situação atual de cada ajuste (respeita o RLS de quem consulta).
create view public.marcacoes_ajustes_situacao with (security_invoker = true) as
select a.*,
       coalesce(d.status, 'pendente') as status,
       d.comentario as comentario_decisao,
       d.decidido_por,
       d.decidido_em,
       m.data_hora as marcacao_data_hora,
       m.fuso as marcacao_fuso,
       m.tipo as marcacao_tipo,
       m.nsr as marcacao_nsr
  from public.marcacoes_ajustes a
  left join public.marcacoes m on m.id = a.marcacao_id
  left join lateral (
    select status, comentario, decidido_por, decidido_em
      from public.marcacoes_ajustes_decisoes x
     where x.ajuste_id = a.id
     order by x.id desc
     limit 1
  ) d on true;
revoke all on public.marcacoes_ajustes_situacao from anon, authenticated;
grant select on public.marcacoes_ajustes_situacao to authenticated;

create or replace function private.status_ajuste(p_ajuste uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select status from public.marcacoes_ajustes_decisoes where ajuste_id = p_ajuste order by id desc limit 1), 'pendente');
$$;

-- -----------------------------------------------------------------------------
-- Batidas que valem no dia (minutos desde 00:00, em ordem)
-- -----------------------------------------------------------------------------
create or replace function private.marcacoes_efetivas(p_func uuid, p_data date)
returns int[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(x.minuto order by x.quando), '{}')
    from (
      select m.data_hora as quando,
             extract(hour from (m.data_hora at time zone m.fuso))::int * 60 + extract(minute from (m.data_hora at time zone m.fuso))::int as minuto
        from public.marcacoes m
       where m.funcionario_id = p_func
         and m.data_hora >= (p_data - 1)::timestamp at time zone 'UTC'
         and m.data_hora <  (p_data + 2)::timestamp at time zone 'UTC'
         and (m.data_hora at time zone m.fuso)::date = p_data
         and not exists (
           select 1 from public.marcacoes_ajustes a
            where a.marcacao_id = m.id and a.tipo = 'desconsiderar' and private.status_ajuste(a.id) = 'aprovado'
         )
      union all
      select a.data_hora,
             extract(hour from (a.data_hora at time zone a.fuso))::int * 60 + extract(minute from (a.data_hora at time zone a.fuso))::int
        from public.marcacoes_ajustes a
       where a.funcionario_id = p_func and a.tipo = 'incluir' and a.dia = p_data
         and private.status_ajuste(a.id) = 'aprovado'
    ) x;
$$;
revoke all on function private.status_ajuste(uuid), private.marcacoes_efetivas(uuid, date) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Apuração do dia: passa a usar as batidas efetivas
-- -----------------------------------------------------------------------------
create or replace function private.apurar_funcionario_dia(p_func uuid, p_data date)
returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  f record; j record; r record;
  v_marc int[]; v_feriado boolean; v_inteiro boolean; v_min int; v_compensa boolean;
  v_dia jsonb; v_comp date; v_fora boolean := false;
  v_res jsonb; v_desejado int := 0; v_lancado int; v_ja_lancou boolean; v_diff int;
  v_regime text := case when p_data < date '2026-12-16' then 'ate_15_12_2026' else 'novo' end;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_func::text || p_data::text, 0));

  select fu.id, fu.empresa_id, fu.filial_id, fu.data_admissao, fl.fuso into f
    from public.funcionarios fu join public.filiais fl on fl.id = fu.filial_id
   where fu.id = p_func;
  if f.id is null or p_data >= (now() at time zone f.fuso)::date then return false; end if;
  -- Mês fechado: nada muda (correções entram como ajuste no mês seguinte).
  if private.mes_fechado(f.empresa_id, p_data) then return false; end if;

  select re.tolerancia_marcacao_min tm, re.tolerancia_dia_min td, re.destino_saldo destino, re.prazo_banco prazo,
         re.inicio_apuracao inicio into r
    from public.regras_empresa re where re.empresa_id = f.empresa_id;

  select id, dias into j from public.jornadas_funcionario
   where funcionario_id = p_func and vigente_desde <= p_data
   order by vigente_desde desc, criado_em desc limit 1;

  -- Antes de a empresa começar a usar o ponto (ou antes da admissão) não há o que apurar:
  -- sem isso, todos os dias anteriores viravam falta e o banco de horas ficava negativo.
  if r.inicio is null or p_data < r.inicio or (f.data_admissao is not null and p_data < f.data_admissao) then
    v_fora := true;
  end if;

  if j.id is null or v_fora then
    delete from public.apuracao_diaria where funcionario_id = p_func and data = p_data;
  else
    -- Batidas que valem no dia: as originais (menos as desconsideradas) + as incluídas, com aprovação.
    v_marc := private.marcacoes_efetivas(p_func, p_data);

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

    -- Folga marcada na escala vale como dia de repouso (sem previsto; trabalho nela é extra em folga).
    v_dia := case when exists (select 1 from public.escala_folgas ef where ef.funcionario_id = p_func and ef.data = p_data)
                  then null else j.dias -> (extract(isodow from p_data)::int - 1) end;
    -- Repouso (ou feriado) trabalhado com folga compensatória na mesma semana: vale como dia normal,
    -- com o horário do dia que virou folga — sem pagamento em dobro (Portaria MTE 2.041/2026 art. 5º §6º).
    if v_dia is null or jsonb_typeof(v_dia) <> 'object' or v_feriado then
      select ef.data into v_comp from public.escala_folgas ef where ef.funcionario_id = p_func and ef.compensa_data = p_data;
      if v_comp is not null then
        v_dia := j.dias -> (extract(isodow from v_comp)::int - 1);
        v_feriado := false;
      end if;
    end if;
    v_res := private.apurar_calculo(v_dia, v_marc, v_feriado,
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

    if coalesce(r.destino, 'banco') = 'banco' and v_res->>'situacao' in ('normal', 'repouso', 'falta') then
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
-- -----------------------------------------------------------------------------
-- Validação comum do ajuste; devolve o dia afetado
-- -----------------------------------------------------------------------------
create or replace function private.validar_ajuste(
  p_func uuid, p_tipo text, p_marcacao uuid, p_data_hora timestamptz, p_tipo_marcacao public.tipo_marcacao, p_motivo text, p_dias_atras int
)
returns date
language plpgsql stable security definer set search_path = '' as $$
declare v_f record; v_m public.marcacoes; v_dia date;
begin
  select fu.id, fu.empresa_id, fl.fuso into v_f from public.funcionarios fu join public.filiais fl on fl.id = fu.filial_id where fu.id = p_func;
  if p_tipo not in ('incluir', 'desconsiderar') then raise exception 'Tipo de correção inválido.' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 10 then raise exception 'Explique o motivo (mínimo de 10 letras).' using errcode = 'P0001'; end if;
  if length(trim(p_motivo)) > 300 then raise exception 'Motivo muito longo (máximo de 300 letras).' using errcode = 'P0001'; end if;

  if p_tipo = 'incluir' then
    if p_data_hora is null or p_tipo_marcacao is null then raise exception 'Informe o horário e o tipo da batida.' using errcode = 'P0001'; end if;
    if p_data_hora > now() then raise exception 'Não dá para incluir batida no futuro.' using errcode = 'P0001'; end if;
    v_dia := (p_data_hora at time zone v_f.fuso)::date;
    if v_dia < (now() at time zone v_f.fuso)::date - p_dias_atras then
      raise exception 'Só dá para corrigir os últimos % dias.', p_dias_atras using errcode = 'P0001';
    end if;
    if exists (select 1 from public.marcacoes m where m.funcionario_id = p_func and date_trunc('minute', m.data_hora) = date_trunc('minute', p_data_hora))
       or exists (select 1 from public.marcacoes_ajustes a where a.funcionario_id = p_func and a.tipo = 'incluir'
                    and date_trunc('minute', a.data_hora) = date_trunc('minute', p_data_hora) and private.status_ajuste(a.id) in ('pendente', 'aprovado')) then
      raise exception 'Já existe uma batida nesse horário.' using errcode = 'P0001';
    end if;
  else
    select * into v_m from public.marcacoes where id = p_marcacao and funcionario_id = p_func;
    if v_m.id is null then raise exception 'Batida não encontrada.' using errcode = 'P0001'; end if;
    v_dia := (v_m.data_hora at time zone v_m.fuso)::date;
    if v_dia < (now() at time zone v_f.fuso)::date - p_dias_atras then
      raise exception 'Só dá para corrigir os últimos % dias.', p_dias_atras using errcode = 'P0001';
    end if;
    if exists (select 1 from public.marcacoes_ajustes a where a.marcacao_id = p_marcacao and private.status_ajuste(a.id) in ('pendente', 'aprovado')) then
      raise exception 'Essa batida já tem uma correção pedida ou aprovada.' using errcode = 'P0001';
    end if;
  end if;
  if private.mes_fechado(v_f.empresa_id, v_dia) then
    raise exception 'Esse mês já foi fechado. Para corrigir, o dono precisa reabrir o fechamento.' using errcode = 'P0001';
  end if;
  return v_dia;
end;
$$;
revoke all on function private.validar_ajuste(uuid, text, uuid, timestamptz, public.tipo_marcacao, text, int) from public, anon, authenticated;

-- Painel: dono/admin/RH (já aprovado) e gestor da filial (fica pendente).
create or replace function public.ajustar_marcacao(
  p_funcionario uuid, p_tipo text, p_marcacao uuid, p_data_hora timestamptz, p_tipo_marcacao public.tipo_marcacao, p_motivo text
)
returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare v_f record; v_dia date; v_id uuid;
begin
  if not private.pode_lancar_tratamento(p_funcionario) then
    raise exception 'Sem permissão para corrigir as batidas deste funcionário.' using errcode = '42501';
  end if;
  v_dia := private.validar_ajuste(p_funcionario, p_tipo, p_marcacao, p_data_hora, p_tipo_marcacao, p_motivo, 400);
  select fu.empresa_id, fl.fuso into v_f from public.funcionarios fu join public.filiais fl on fl.id = fu.filial_id where fu.id = p_funcionario;
  insert into public.marcacoes_ajustes (empresa_id, funcionario_id, tipo, dia, data_hora, fuso, tipo_marcacao, marcacao_id, motivo, origem, criado_por)
  values (v_f.empresa_id, p_funcionario, p_tipo, v_dia,
          case when p_tipo = 'incluir' then p_data_hora end, case when p_tipo = 'incluir' then v_f.fuso end,
          case when p_tipo = 'incluir' then p_tipo_marcacao end, case when p_tipo = 'desconsiderar' then p_marcacao end,
          trim(p_motivo), 'painel', auth.uid())
  returning id into v_id;
  if private.pode_gerir_funcionario(p_funcionario) then
    insert into public.marcacoes_ajustes_decisoes (empresa_id, ajuste_id, status, decidido_por) values (v_f.empresa_id, v_id, 'aprovado', auth.uid());
  end if;
  return v_id;
end;
$$;
revoke all on function public.ajustar_marcacao(uuid, text, uuid, timestamptz, public.tipo_marcacao, text) from public, anon;
grant execute on function public.ajustar_marcacao(uuid, text, uuid, timestamptz, public.tipo_marcacao, text) to authenticated;

-- Aprovar, recusar ou cancelar (só dono/admin/RH com 2FA).
create or replace function public.decidir_ajuste(p_ajuste uuid, p_status text, p_comentario text default null)
returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_a public.marcacoes_ajustes; v_atual text;
begin
  select * into v_a from public.marcacoes_ajustes where id = p_ajuste;
  if v_a.id is null or not private.pode_gerir_funcionario(v_a.funcionario_id) then
    raise exception 'Sem permissão para decidir esta correção.' using errcode = '42501';
  end if;
  if p_status not in ('aprovado', 'recusado', 'cancelado') then raise exception 'Decisão inválida.' using errcode = 'P0001'; end if;
  v_atual := private.status_ajuste(v_a.id);
  if v_atual = 'cancelado' then raise exception 'Esta correção já foi cancelada.' using errcode = 'P0001'; end if;
  if p_status = 'cancelado' and v_atual <> 'aprovado' then raise exception 'Só uma correção aprovada pode ser cancelada.' using errcode = 'P0001'; end if;
  if p_status in ('aprovado', 'recusado') and v_atual <> 'pendente' then raise exception 'Esta correção já foi decidida.' using errcode = 'P0001'; end if;
  if p_status = 'recusado' and length(trim(coalesce(p_comentario, ''))) < 5 then
    raise exception 'Explique ao funcionário por que recusou (mínimo de 5 letras).' using errcode = 'P0001';
  end if;
  if private.mes_fechado(v_a.empresa_id, v_a.dia) then
    raise exception 'Esse mês já foi fechado. Para corrigir, o dono precisa reabrir o fechamento.' using errcode = 'P0001';
  end if;
  insert into public.marcacoes_ajustes_decisoes (empresa_id, ajuste_id, status, comentario, decidido_por)
  values (v_a.empresa_id, v_a.id, p_status, nullif(left(trim(coalesce(p_comentario, '')), 300), ''), auth.uid());
end;
$$;
revoke all on function public.decidir_ajuste(uuid, text, text) from public, anon;
grant execute on function public.decidir_ajuste(uuid, text, text) to authenticated;

-- Decisão gravada: recalcula o dia (aprovar inclui/tira a batida; cancelar desfaz).
create or replace function private.reapurar_por_ajuste()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_a public.marcacoes_ajustes;
begin
  select * into v_a from public.marcacoes_ajustes where id = new.ajuste_id;
  perform private.apurar_funcionario_dia(v_a.funcionario_id, v_a.dia);
  return null;
end;
$$;
create trigger marcacoes_ajustes_decisoes_reapurar after insert on public.marcacoes_ajustes_decisoes
  for each row execute function private.reapurar_por_ajuste();
revoke all on function private.reapurar_por_ajuste() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Meu ponto: o funcionário pede a correção (até 30 dias para trás; no máximo 10 pedidos abertos)
-- -----------------------------------------------------------------------------
-- O portal identifica a batida pelo NSR (o número que aparece no comprovante), nunca pelo id interno.
create or replace function public.solicitar_ajuste(
  p_tipo text, p_nsr bigint, p_data_hora timestamptz, p_tipo_marcacao public.tipo_marcacao, p_motivo text
)
returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare v_func uuid := private.meu_funcionario(); v_f record; v_dia date; v_id uuid; p_marcacao uuid;
begin
  if v_func is null then raise exception 'Sem acesso.' using errcode = '42501'; end if;
  if p_tipo = 'desconsiderar' then
    select m.id into p_marcacao from public.marcacoes m where m.funcionario_id = v_func and m.nsr = p_nsr;
    if p_marcacao is null then raise exception 'Batida não encontrada.' using errcode = 'P0001'; end if;
  end if;
  if (select count(*) from public.marcacoes_ajustes a where a.funcionario_id = v_func and private.status_ajuste(a.id) = 'pendente') >= 10 then
    raise exception 'Você já tem 10 pedidos esperando o RH. Aguarde a resposta.' using errcode = 'P0001';
  end if;
  v_dia := private.validar_ajuste(v_func, p_tipo, p_marcacao, p_data_hora, p_tipo_marcacao, p_motivo, 30);
  select fu.empresa_id, fl.fuso into v_f from public.funcionarios fu join public.filiais fl on fl.id = fu.filial_id where fu.id = v_func;
  insert into public.marcacoes_ajustes (empresa_id, funcionario_id, tipo, dia, data_hora, fuso, tipo_marcacao, marcacao_id, motivo, origem, criado_por)
  values (v_f.empresa_id, v_func, p_tipo, v_dia,
          case when p_tipo = 'incluir' then p_data_hora end, case when p_tipo = 'incluir' then v_f.fuso end,
          case when p_tipo = 'incluir' then p_tipo_marcacao end, case when p_tipo = 'desconsiderar' then p_marcacao end,
          trim(p_motivo), 'funcionario', auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.solicitar_ajuste(text, bigint, timestamptz, public.tipo_marcacao, text) from public, anon;
grant execute on function public.solicitar_ajuste(text, bigint, timestamptz, public.tipo_marcacao, text) to authenticated;

-- As correções do próprio funcionário (pedidas por ele ou lançadas pelo RH) de um período.
create or replace function public.meus_ajustes(p_de date, p_ate date)
returns table (id uuid, tipo text, dia date, data_hora timestamptz, fuso text, tipo_marcacao public.tipo_marcacao, marcacao_nsr bigint,
               marcacao_data_hora timestamptz, motivo text, origem text, status text, comentario_decisao text, criado_em timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_func uuid := private.meu_funcionario();
begin
  if v_func is null then raise exception 'Sem acesso.' using errcode = '42501'; end if;
  if p_de is null or p_ate is null or p_ate < p_de or p_ate - p_de > 62 then raise exception 'Período inválido.' using errcode = 'P0001'; end if;
  return query
    select a.id, a.tipo, a.dia, a.data_hora, a.fuso, a.tipo_marcacao, m.nsr, m.data_hora, a.motivo, a.origem,
           private.status_ajuste(a.id), (select d.comentario from public.marcacoes_ajustes_decisoes d where d.ajuste_id = a.id order by d.id desc limit 1), a.criado_em
      from public.marcacoes_ajustes a
      left join public.marcacoes m on m.id = a.marcacao_id
     where a.funcionario_id = v_func and a.dia between p_de and p_ate
     order by a.criado_em desc;
end;
$$;
revoke all on function public.meus_ajustes(date, date) from public, anon;
grant execute on function public.meus_ajustes(date, date) to authenticated;
