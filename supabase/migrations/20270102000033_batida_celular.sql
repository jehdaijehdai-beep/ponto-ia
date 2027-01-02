-- Ponto.IA — Batida pelo celular, Fase 1 (docs/PLANO-BATIDA-CELULAR.md, aprovada em 02/01/2027).
--   * O RH libera, por funcionário, a batida pelo Meu ponto (desligada por padrão).
--   * A área permitida é a da filial (geo_lat, geo_lng, raio_m, que já existiam; raio padrão 200 m).
--   * Dois jeitos, escolhidos POR EMPRESA (regras_empresa.batida_celular_modo): "no local da filial" (confere a
--     área; ex.: loja) ou "trabalho externo" (ex.: vendas externas: não confere área, só registra onde a batida
--     foi feita). O funcionário pode ter uma exceção (funcionarios.batida_celular_modo; null = segue a empresa).
--   * Portaria 671: o sistema não restringe a marcação. Batida fora da área ou sem localização é ACEITA e fica
--     marcada para o RH conferir. A localização é gravada só no momento da batida (LGPD: nada de rastreio).
--   * Confirmação na Fase 1: senha do Meu ponto (conferida pelo servidor) + selfie obrigatória.
--   * Mesma marcação do tablet: NSR, hash, comprovante e AFD (coletor 02 = navegador, que é o caso do Meu ponto).

alter type public.metodo_identificacao add value if not exists 'celular';

alter table public.funcionarios add column batida_celular boolean not null default false;
alter table public.funcionarios add column batida_celular_modo text check (batida_celular_modo in ('area', 'externo'));
alter table public.regras_empresa add column batida_celular_modo text not null default 'area' check (batida_celular_modo in ('area', 'externo'));
comment on column public.regras_empresa.batida_celular_modo is 'Batida pelo celular: area = confere a área da filial (lojas); externo = só registra o local (vendas externas).';
comment on column public.funcionarios.batida_celular is 'Pode bater o ponto pelo próprio celular (Meu ponto). Liberado pelo RH.';
comment on column public.funcionarios.batida_celular_modo is 'Exceção do funcionário ao jeito da empresa (area/externo). null = segue a regra da empresa.';
-- O painel lê as colunas (a tabela tem permissão por coluna); só mudam pela função definir_batida_celular.
grant select (batida_celular, batida_celular_modo) on public.funcionarios to authenticated;

-- -----------------------------------------------------------------------------
-- Onde a batida pelo celular foi feita (somente inserção; a batida nunca muda)
-- -----------------------------------------------------------------------------
create table public.marcacoes_celular (
  marcacao_id  uuid primary key references public.marcacoes(id) on delete restrict,
  empresa_id   uuid not null references public.empresas(id) on delete restrict,
  filial_id    uuid not null,
  situacao     text not null check (situacao in ('dentro', 'fora', 'sem_localizacao', 'sem_area', 'externo')),
  latitude     numeric(9, 6) check (latitude between -90 and 90),
  longitude    numeric(9, 6) check (longitude between -180 and 180),
  precisao_m   integer check (precisao_m between 0 and 100000),
  distancia_m  integer check (distancia_m >= 0),
  raio_m       integer,
  ip           text check (length(ip) <= 64),
  aparelho     text check (length(aparelho) <= 300),
  criado_em    timestamptz not null default now(),
  foreign key (empresa_id, filial_id) references public.filiais (empresa_id, id),
  check ((latitude is null) = (longitude is null))
);
comment on table public.marcacoes_celular is 'Local da batida feita pelo Meu ponto (só no momento da batida). Fora da área não bloqueia: vai para conferência.';
create index marcacoes_celular_empresa_idx on public.marcacoes_celular (empresa_id, situacao, criado_em desc);
create trigger marcacoes_celular_imutavel before update or delete on public.marcacoes_celular
  for each row execute function private.bloquear_alteracao();
create trigger marcacoes_celular_sem_truncate before truncate on public.marcacoes_celular
  for each statement execute function private.bloquear_alteracao();
alter table public.marcacoes_celular enable row level security;
-- Quem opera a filial vê; o contador não (localização é dado pessoal que ele não precisa, LGPD art. 6º III).
create policy marcacoes_celular_select on public.marcacoes_celular for select to authenticated
  using (private.pode_acessar_filial(empresa_id, filial_id) and not private.eh_contador(empresa_id));
revoke all on public.marcacoes_celular from authenticated, anon;
grant select on public.marcacoes_celular to authenticated;

-- Distância em metros entre dois pontos (fórmula de Haversine; raio médio da Terra).
create or replace function private.distancia_m(p_lat1 numeric, p_lng1 numeric, p_lat2 numeric, p_lng2 numeric)
returns integer language sql immutable set search_path = '' as $$
  select round(2 * 6371000 * asin(sqrt(
    power(sin(radians((p_lat2 - p_lat1)::float8) / 2), 2)
    + cos(radians(p_lat1::float8)) * cos(radians(p_lat2::float8)) * power(sin(radians((p_lng2 - p_lng1)::float8) / 2), 2)
  )))::integer;
$$;
revoke all on function private.distancia_m(numeric, numeric, numeric, numeric) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Painel: liberar ou desligar a batida pelo celular de um funcionário
-- -----------------------------------------------------------------------------
-- Jeito que vale para o funcionário: a exceção dele ou a regra da empresa.
create or replace function private.modo_batida_celular(p_funcionario uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(f.batida_celular_modo, r.batida_celular_modo, 'area')
    from public.funcionarios f
    left join public.regras_empresa r on r.empresa_id = f.empresa_id
   where f.id = p_funcionario;
$$;
revoke all on function private.modo_batida_celular(uuid) from public, anon, authenticated;

create or replace function public.definir_batida_celular(p_funcionario uuid, p_liberada boolean, p_modo text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.pode_gerir_funcionario(p_funcionario) then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  if p_modo is not null and p_modo not in ('area', 'externo') then
    raise exception 'Escolha como a batida pelo celular funciona.' using errcode = 'P0001';
  end if;
  update public.funcionarios
     set batida_celular = coalesce(p_liberada, false), batida_celular_modo = p_modo
   where id = p_funcionario;
end;
$$;
revoke all on function public.definir_batida_celular(uuid, boolean, text) from public, anon;
grant execute on function public.definir_batida_celular(uuid, boolean, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Meu ponto (sessão do próprio funcionário)
-- -----------------------------------------------------------------------------
-- O que a tela "Bater ponto" precisa: se está liberado, o tipo sugerido e a área da filial.
create or replace function public.portal_batida_contexto()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_func uuid := private.meu_funcionario();
  v_f public.funcionarios;
  v_fl public.filiais;
begin
  if v_func is null then return null; end if;
  select * into v_f from public.funcionarios where id = v_func;
  select * into v_fl from public.filiais where id = v_f.filial_id;
  return jsonb_build_object(
    'funcionario_id', v_f.id,
    'empresa_id', v_f.empresa_id,
    'filial_id', v_fl.id,
    'nome', private.nome_curto(v_f.nome),
    'liberada', v_f.batida_celular,
    'externa', private.modo_batida_celular(v_f.id) = 'externo',
    'proxima', private.proxima_marcacao(v_f.id, v_fl.fuso),
    'filial', v_fl.nome,
    'fuso', v_fl.fuso,
    'tem_area', v_fl.geo_lat is not null and v_fl.geo_lng is not null,
    'raio_m', coalesce(v_fl.raio_m, 200)
  );
end;
$$;
revoke all on function public.portal_batida_contexto() from public, anon;
grant execute on function public.portal_batida_contexto() to authenticated;

-- Registra a batida pelo celular. A senha é conferida pelo servidor antes de chamar (ele também guarda a selfie).
-- Devolve status 'recente' se a mesma pessoa bateu há menos de 60 s (pede confirmação, nunca descarta).
create or replace function public.portal_registrar_batida(
  p_tipo        public.tipo_marcacao,
  p_foto_path   text,
  p_latitude    numeric default null,
  p_longitude   numeric default null,
  p_precisao_m  integer default null,
  p_ip          text default null,
  p_aparelho    text default null,
  p_confirmar   boolean default false
)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_func uuid := private.meu_funcionario();
  v_f public.funcionarios;
  v_fl public.filiais;
  v_e public.empresas;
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

  -- Selfie obrigatória, gravada pelo servidor na pasta da filial com o id do próprio funcionário no nome.
  if p_foto_path is null or p_foto_path !~ ('^' || v_e.id::text || '/' || v_fl.id::text || '/\d{4}-\d{2}-\d{2}/c' || v_f.id::text || '-[0-9a-f-]{36}\.(jpg|webp)$') then
    raise exception 'Foto inválida.' using errcode = 'P0001';
  end if;
  if v_tem_local and (p_latitude not between -90 and 90 or p_longitude not between -180 and 180) then
    raise exception 'Localização inválida.' using errcode = 'P0001';
  end if;

  select max(data_hora) into v_ultima from public.marcacoes where funcionario_id = v_f.id;
  if not coalesce(p_confirmar, false) and v_ultima is not null and v_ultima > clock_timestamp() - interval '60 seconds' then
    return jsonb_build_object('status', 'recente', 'segundos', extract(epoch from clock_timestamp() - v_ultima)::int);
  end if;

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
  insert into public.marcacoes_celular (marcacao_id, empresa_id, filial_id, situacao, latitude, longitude, precisao_m, distancia_m, raio_m, ip, aparelho)
  values (v_m.id, v_e.id, v_fl.id, v_situacao,
          case when v_tem_local then round(p_latitude, 6) end, case when v_tem_local then round(p_longitude, 6) end,
          case when v_tem_local then least(greatest(p_precisao_m, 0), 100000) end,
          v_dist, case when v_situacao in ('dentro', 'fora') then v_raio end,
          left(p_ip, 64), left(p_aparelho, 300));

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
revoke all on function public.portal_registrar_batida(public.tipo_marcacao, text, numeric, numeric, integer, text, text, boolean) from public, anon;
grant execute on function public.portal_registrar_batida(public.tipo_marcacao, text, numeric, numeric, integer, text, text, boolean) to authenticated;
