-- Ponto.IA — Batida pelo celular, Fase 3: batidas suspeitas (docs/PLANO-BATIDA-CELULAR.md).
--   * Grava a região aproximada da internet no momento da batida (a Vercel informa cidade e coordenadas
--     aproximadas do IP). Serve só para comparar com o GPS; não é rastreio (LGPD: mesmo momento da batida).
--   * Relatório para o RH conferir: fora da área, sem localização, precisão ruim ou irreal, mesmo ponto exato em
--     dias diferentes (sinal de GPS falso), deslocamento impossível e internet de outra região.
--   * O relatório só aponta para conferência: a batida nunca é bloqueada nem alterada (Portaria 671).

alter table public.marcacoes_celular add column ip_cidade text check (length(ip_cidade) <= 80);
alter table public.marcacoes_celular add column ip_latitude numeric(7, 4) check (ip_latitude between -90 and 90);
alter table public.marcacoes_celular add column ip_longitude numeric(7, 4) check (ip_longitude between -180 and 180);
comment on column public.marcacoes_celular.ip_cidade is 'Cidade aproximada da internet no momento da batida (informada pela hospedagem). Só para conferir com o GPS.';

drop function public.portal_registrar_batida(public.tipo_marcacao, uuid, text, numeric, numeric, integer, text, text, boolean);
create function public.portal_registrar_batida(
  p_tipo         public.tipo_marcacao,
  p_confirmacao  uuid,
  p_foto_path    text default null,
  p_latitude     numeric default null,
  p_longitude    numeric default null,
  p_precisao_m   integer default null,
  p_ip           text default null,
  p_aparelho     text default null,
  p_confirmar    boolean default false,
  p_ip_cidade    text default null,
  p_ip_latitude  numeric default null,
  p_ip_longitude numeric default null
)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_func uuid := private.meu_funcionario();
  v_f public.funcionarios;
  v_fl public.filiais;
  v_e public.empresas;
  v_metodo text;
  v_ultima timestamptz;
  v_m public.marcacoes;
  v_tem_local boolean := p_latitude is not null and p_longitude is not null;
  v_raio integer;
  v_dist integer;
  v_situacao text;
begin
  if v_func is null then raise exception 'O seu acesso está bloqueado. Fale com o RH.' using errcode = '42501'; end if;
  select * into v_f from public.funcionarios where id = v_func;
  if not v_f.batida_celular then
    raise exception 'A batida pelo celular não está liberada para você. Fale com o RH.' using errcode = 'P0001';
  end if;
  select * into v_e from public.empresas where id = v_f.empresa_id;
  select * into v_fl from public.filiais where id = v_f.filial_id;

  -- Confirmação de uso único, emitida pelo servidor para esta pessoa (senha ou digital).
  select metodo into v_metodo from private.confirmacoes_batida
   where token = p_confirmacao and funcionario_id = v_f.id and expira_em > now()
   for update;
  if v_metodo is null then
    raise exception 'A confirmação venceu. Confirme de novo.' using errcode = 'P0001';
  end if;

  -- Com senha a selfie é obrigatória; com a digital não há foto.
  if v_metodo = 'senha' then
    if p_foto_path is null or p_foto_path !~ ('^' || v_e.id::text || '/' || v_fl.id::text || '/\d{4}-\d{2}-\d{2}/c' || v_f.id::text || '-[0-9a-f-]{36}\.(jpg|webp)$') then
      raise exception 'Foto inválida.' using errcode = 'P0001';
    end if;
  elsif p_foto_path is not null then
    raise exception 'Foto inválida.' using errcode = 'P0001';
  end if;
  if v_tem_local and (p_latitude not between -90 and 90 or p_longitude not between -180 and 180) then
    raise exception 'Localização inválida.' using errcode = 'P0001';
  end if;

  -- Batida logo em seguida: pede confirmação e guarda a confirmação para o "registrar mesmo assim".
  select max(data_hora) into v_ultima from public.marcacoes where funcionario_id = v_f.id;
  if not coalesce(p_confirmar, false) and v_ultima is not null and v_ultima > clock_timestamp() - interval '60 seconds' then
    return jsonb_build_object('status', 'recente', 'segundos', extract(epoch from clock_timestamp() - v_ultima)::int);
  end if;
  delete from private.confirmacoes_batida where token = p_confirmacao;

  v_raio := coalesce(v_fl.raio_m, 200);
  if not v_tem_local then
    v_situacao := 'sem_localizacao';
  elsif private.modo_batida_celular(v_f.id) = 'externo' then
    v_situacao := 'externo';  -- trabalho externo: só registra o local, sem conferir área
  elsif v_fl.geo_lat is null or v_fl.geo_lng is null then
    v_situacao := 'sem_area';
  else
    v_dist := private.distancia_m(v_fl.geo_lat, v_fl.geo_lng, p_latitude, p_longitude);
    v_situacao := case when v_dist <= v_raio then 'dentro' else 'fora' end;
  end if;

  v_m := private.registrar_marcacao(v_e.id, v_fl.id, v_f.id, null, p_tipo, 'celular', p_foto_path, v_fl.fuso);
  insert into public.marcacoes_celular (marcacao_id, empresa_id, filial_id, situacao, latitude, longitude, precisao_m, distancia_m, raio_m, ip, aparelho, confirmacao,
                                        ip_cidade, ip_latitude, ip_longitude)
  values (v_m.id, v_e.id, v_fl.id, v_situacao,
          case when v_tem_local then round(p_latitude, 6) end, case when v_tem_local then round(p_longitude, 6) end,
          case when v_tem_local then least(greatest(p_precisao_m, 0), 100000) end,
          v_dist, case when v_situacao in ('dentro', 'fora') then v_raio end,
          left(p_ip, 64), left(p_aparelho, 300), v_metodo,
          left(p_ip_cidade, 80),
          case when p_ip_latitude between -90 and 90 and p_ip_longitude between -180 and 180 then round(p_ip_latitude, 4) end,
          case when p_ip_latitude between -90 and 90 and p_ip_longitude between -180 and 180 then round(p_ip_longitude, 4) end);

  return jsonb_build_object(
    'status', 'ok',
    'area', v_situacao,
    'marcacao', jsonb_build_object('id', v_m.id, 'nsr', v_m.nsr, 'tipo', v_m.tipo, 'data_hora', v_m.data_hora,
                                   'fuso', v_m.fuso, 'hash', v_m.hash),
    'funcionario', jsonb_build_object('nome', private.nome_curto(v_f.nome)),
    'empresa', jsonb_build_object('nome', coalesce(v_e.nome_fantasia, v_e.razao_social)),
    'filial', jsonb_build_object('nome', v_fl.nome)
  );
end;
$$;
revoke all on function public.portal_registrar_batida(public.tipo_marcacao, uuid, text, numeric, numeric, integer, text, text, boolean, text, numeric, numeric) from public, anon;
grant execute on function public.portal_registrar_batida(public.tipo_marcacao, uuid, text, numeric, numeric, integer, text, text, boolean, text, numeric, numeric) to authenticated;

-- -----------------------------------------------------------------------------
-- Relatório de batidas pelo celular para conferir
-- -----------------------------------------------------------------------------
-- security invoker: quem chama só enxerga o que o RLS já libera (o contador não vê marcacoes_celular).
create or replace function public.batidas_celular_suspeitas(p_empresa uuid, p_de date, p_ate date, p_filial uuid default null)
returns table (
  marcacao_id uuid, funcionario_id uuid, nome text, filial text, data_hora timestamptz, fuso text, tipo public.tipo_marcacao,
  confirmacao text, situacao text, distancia_m integer, precisao_m integer, ip_cidade text, latitude numeric, longitude numeric, motivos text[]
)
language sql stable security invoker set search_path = '' as $$
  with base as (
    select mc.marcacao_id, m.funcionario_id, f.nome, fl.nome as filial, m.data_hora, m.fuso, m.tipo, mc.confirmacao,
           mc.situacao, mc.distancia_m, mc.precisao_m, mc.ip_cidade, mc.latitude, mc.longitude, mc.ip_latitude, mc.ip_longitude,
           (m.data_hora at time zone m.fuso)::date as dia,
           lag(mc.latitude)  over w as lat_ant,
           lag(mc.longitude) over w as lng_ant,
           lag(m.data_hora)  over w as hora_ant
      from public.marcacoes_celular mc
      join public.marcacoes m on m.id = mc.marcacao_id
      join public.funcionarios f on f.id = m.funcionario_id
      join public.filiais fl on fl.id = mc.filial_id
     where mc.empresa_id = p_empresa
       and (p_filial is null or mc.filial_id = p_filial)
       -- 1 dia antes do período para o deslocamento e 60 dias para o ponto repetido (calculados abaixo)
       and m.data_hora >= (p_de - 1)::timestamp at time zone 'America/Sao_Paulo'
       and m.data_hora <  (p_ate + 2)::timestamp at time zone 'America/Sao_Paulo'
    window w as (partition by m.funcionario_id order by m.data_hora)
  ),
  motivos as (
    select b.*,
           array_remove(array[
             case when b.situacao = 'fora' then 'fora' end,
             case when b.situacao = 'sem_localizacao' then 'sem_localizacao' end,
             case when b.precisao_m > 150 then 'precisao_ruim' end,
             case when b.precisao_m <= 1 then 'precisao_irreal' end,
             case when b.latitude is not null and exists (
               select 1 from public.marcacoes_celular o
                 join public.marcacoes om on om.id = o.marcacao_id
                where om.funcionario_id = b.funcionario_id and o.marcacao_id <> b.marcacao_id
                  and o.latitude = b.latitude and o.longitude = b.longitude
                  and (om.data_hora at time zone om.fuso)::date <> b.dia
                  and om.data_hora between b.data_hora - interval '60 days' and b.data_hora + interval '60 days'
             ) then 'ponto_repetido' end,
             case when b.latitude is not null and b.lat_ant is not null
                   and private.distancia_m(b.lat_ant, b.lng_ant, b.latitude, b.longitude) > 20000
                   and private.distancia_m(b.lat_ant, b.lng_ant, b.latitude, b.longitude)
                       / greatest(extract(epoch from b.data_hora - b.hora_ant), 1) * 3.6 > 250
             then 'deslocamento' end,
             case when b.latitude is not null and b.ip_latitude is not null
                   and private.distancia_m(b.latitude, b.longitude, b.ip_latitude, b.ip_longitude) > 500000
             then 'rede_distante' end
           ], null) as motivos
      from base b
  )
  select marcacao_id, funcionario_id, nome, filial, data_hora, fuso, tipo, confirmacao, situacao, distancia_m, precisao_m, ip_cidade, latitude, longitude, motivos
    from motivos
   where dia between p_de and p_ate and cardinality(motivos) > 0
   order by data_hora desc
   limit 500;
$$;
revoke all on function public.batidas_celular_suspeitas(uuid, date, date, uuid) from public, anon;
grant execute on function public.batidas_celular_suspeitas(uuid, date, date, uuid) to authenticated;
-- private.distancia_m é chamada por quem consulta (security invoker).
grant execute on function private.distancia_m(numeric, numeric, numeric, numeric) to authenticated;
