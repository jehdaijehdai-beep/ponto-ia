-- Ponto.IA — Etapa 3: horas sincronizadas.
-- 1) Forma de calcular o reflexo das horas extras no DSR (descanso semanal remunerado).
--  'portaria'   : 1/6 das extras (Portaria MTE 2.041/2026 art. 11 §7º) — padrão;
--  'dias_uteis' : extras ÷ dias úteis do mês × domingos e feriados (Súmula 172 TST, conta tradicional dos contadores).
-- Só muda a estimativa em R$ (não mexe no cálculo das horas nem no banco de horas, por isso não recalcula nada).
alter table public.regras_empresa
  add column calculo_dsr text not null default 'portaria'
  constraint regras_empresa_calculo_dsr_check check (calculo_dsr in ('portaria', 'dias_uteis'));

comment on column public.regras_empresa.calculo_dsr is
  'Reflexo das extras no DSR: portaria (1/6, Portaria MTE 2.041/2026) ou dias_uteis (extras ÷ dias úteis × domingos e feriados).';

-- 2) Meu ponto: a mesma conta do painel (extras em folga, horas devidas e folga do banco), para o funcionário
--    ver os mesmos números da tela Horas do mês. Igual à versão anterior, com três campos a mais na apuração.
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
               'extra_min', a.extra_min, 'extra_repouso_min', a.extra_repouso_min, 'atraso_min', a.atraso_min,
               'devido_min', a.devido_min, 'compensado_min', a.compensado_min, 'abonado_min', a.abonado_min, 'falta', a.falta,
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
