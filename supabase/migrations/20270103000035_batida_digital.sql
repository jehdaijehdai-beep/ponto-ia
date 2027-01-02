-- Ponto.IA — Batida pelo celular, Fase 2: confirmação pela digital do próprio celular (docs/PLANO-BATIDA-CELULAR.md).
--   * Chave de acesso (WebAuthn/passkey): a digital (ou o rosto/PIN do aparelho) NUNCA sai do celular. O sistema guarda
--     só a chave pública e o contador; o servidor confere a assinatura com @simplewebauthn/server.
--   * Desafios de uso único (2 minutos), guardados no banco (as chaves sincronizadas têm contador 0: o desafio de uso
--     único é o que impede repetir uma assinatura antiga).
--   * Confirmação de batida: depois de conferir a senha (Fase 1) ou a digital, o servidor emite um comprovante de uso
--     único (2 minutos) e a função portal_registrar_batida só registra com ele. Assim ninguém pula a confirmação
--     chamando a função direto com a sessão do Meu ponto.
--   * Quem cadastra chave ou emite confirmação é só o servidor (service_role), depois de conferir tudo.
--   * O RH vê e desliga os celulares de cada funcionário; o funcionário também desliga os dele. Desligar nunca apaga.

-- -----------------------------------------------------------------------------
-- Celulares com digital (chaves de acesso)
-- -----------------------------------------------------------------------------
create table public.chaves_acesso (
  id             uuid primary key default gen_random_uuid(),
  empresa_id     uuid not null references public.empresas(id) on delete restrict,
  funcionario_id uuid not null,
  credencial_id  text not null unique check (credencial_id ~ '^[A-Za-z0-9_-]+$' and length(credencial_id) between 16 and 1400),
  chave_publica  text not null check (chave_publica ~ '^[A-Za-z0-9_-]+$' and length(chave_publica) between 16 and 2000),
  contador       bigint not null default 0 check (contador >= 0),
  transportes    text[] not null default '{}',
  aparelho       text check (length(aparelho) <= 120),
  criado_em      timestamptz not null default now(),
  usado_em       timestamptz,
  desligada_em   timestamptz,
  desligada_por  uuid,
  foreign key (empresa_id, funcionario_id) references public.funcionarios (empresa_id, id)
);
comment on table public.chaves_acesso is 'Celulares com a digital ativada para bater o ponto. Guarda só a chave pública (a digital não sai do aparelho).';
create index chaves_acesso_funcionario_idx on public.chaves_acesso (funcionario_id) where desligada_em is null;

-- Auditoria: cadastro e desligamento (o uso de cada batida não entra, para não encher a auditoria).
create trigger chaves_acesso_auditoria_insert after insert on public.chaves_acesso
  for each row execute function private.auditar();
create trigger chaves_acesso_auditoria_desligar after update of desligada_em on public.chaves_acesso
  for each row execute function private.auditar();

alter table public.chaves_acesso enable row level security;
-- Quem gere o funcionário (dono/admin/RH com 2FA, gestor da filial) vê os celulares dele. Nada de escrita direta.
create policy chaves_acesso_select on public.chaves_acesso for select to authenticated
  using (private.pode_gerir_funcionario(funcionario_id));
revoke all on public.chaves_acesso from authenticated, anon;
grant select (id, empresa_id, funcionario_id, aparelho, criado_em, usado_em, desligada_em) on public.chaves_acesso to authenticated;

-- -----------------------------------------------------------------------------
-- Desafios de uso único e confirmações de batida (esquema privado, fora da API)
-- -----------------------------------------------------------------------------
create table private.desafios_chave (
  funcionario_id uuid not null references public.funcionarios(id) on delete cascade,
  empresa_id     uuid not null references public.empresas(id) on delete cascade,
  tipo           text not null check (tipo in ('cadastro', 'batida')),
  desafio        text not null check (desafio ~ '^[A-Za-z0-9_-]{16,200}$'),
  expira_em      timestamptz not null,
  primary key (funcionario_id, tipo)
);
alter table private.desafios_chave enable row level security;
revoke all on private.desafios_chave from public, anon, authenticated;

create table private.confirmacoes_batida (
  token          uuid primary key default gen_random_uuid(),
  funcionario_id uuid not null references public.funcionarios(id) on delete cascade,
  empresa_id     uuid not null references public.empresas(id) on delete cascade,
  metodo         text not null check (metodo in ('senha', 'digital')),
  expira_em      timestamptz not null default now() + interval '2 minutes'
);
create index confirmacoes_batida_expira_idx on private.confirmacoes_batida (expira_em);
alter table private.confirmacoes_batida enable row level security;
revoke all on private.confirmacoes_batida from public, anon, authenticated;

-- Como a batida foi confirmada (a tabela continua somente inserção).
alter table public.marcacoes_celular add column confirmacao text not null default 'senha' check (confirmacao in ('senha', 'digital'));
comment on column public.marcacoes_celular.confirmacao is 'senha = senha do Meu ponto + selfie; digital = chave de acesso do celular.';

-- -----------------------------------------------------------------------------
-- Meu ponto (sessão do próprio funcionário)
-- -----------------------------------------------------------------------------
-- Guarda o desafio que o servidor acabou de gerar (um por tipo; o novo substitui o antigo).
create or replace function public.portal_guardar_desafio(p_tipo text, p_desafio text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_func uuid := private.meu_funcionario();
  v_f public.funcionarios;
begin
  if v_func is null then raise exception 'O seu acesso está bloqueado. Fale com o RH.' using errcode = '42501'; end if;
  select * into v_f from public.funcionarios where id = v_func;
  if not v_f.batida_celular then
    raise exception 'A batida pelo celular não está liberada para você. Fale com o RH.' using errcode = 'P0001';
  end if;
  if p_tipo not in ('cadastro', 'batida') or p_desafio is null or p_desafio !~ '^[A-Za-z0-9_-]{16,200}$' then
    raise exception 'Pedido inválido.' using errcode = 'P0001';
  end if;
  insert into private.desafios_chave (funcionario_id, empresa_id, tipo, desafio, expira_em)
  values (v_f.id, v_f.empresa_id, p_tipo, p_desafio, now() + interval '2 minutes')
  on conflict (funcionario_id, tipo) do update set desafio = excluded.desafio, expira_em = excluded.expira_em;
end;
$$;
revoke all on function public.portal_guardar_desafio(text, text) from public, anon;
grant execute on function public.portal_guardar_desafio(text, text) to authenticated;

-- Usa o desafio (uma vez só). Vencido ou inexistente: null.
create or replace function public.portal_consumir_desafio(p_tipo text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  v_func uuid := private.meu_funcionario();
  v_desafio text;
begin
  if v_func is null then return null; end if;
  delete from private.desafios_chave where funcionario_id = v_func and tipo = p_tipo
  returning case when expira_em > now() then desafio end into v_desafio;
  return v_desafio;
end;
$$;
revoke all on function public.portal_consumir_desafio(text) from public, anon;
grant execute on function public.portal_consumir_desafio(text) to authenticated;

-- Os celulares ativos do próprio funcionário (para a tela e para o navegador escolher a chave certa).
create or replace function public.portal_chaves_acesso()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'credencial_id', c.credencial_id, 'transportes', c.transportes,
           'aparelho', c.aparelho, 'criado_em', c.criado_em, 'usado_em', c.usado_em
         ) order by c.criado_em), '[]'::jsonb)
    from public.chaves_acesso c
   where c.funcionario_id = private.meu_funcionario() and c.desligada_em is null;
$$;
revoke all on function public.portal_chaves_acesso() from public, anon;
grant execute on function public.portal_chaves_acesso() to authenticated;

-- A chave pública de um celular ativo do próprio funcionário (para o servidor conferir a assinatura).
create or replace function public.portal_chave_para_conferir(p_credencial text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('chave_publica', c.chave_publica, 'contador', c.contador, 'transportes', c.transportes)
    from public.chaves_acesso c
   where c.credencial_id = p_credencial and c.funcionario_id = private.meu_funcionario() and c.desligada_em is null;
$$;
revoke all on function public.portal_chave_para_conferir(text) from public, anon;
grant execute on function public.portal_chave_para_conferir(text) to authenticated;

create or replace function public.portal_desligar_chave(p_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  update public.chaves_acesso set desligada_em = now(), desligada_por = auth.uid()
   where id = p_id and funcionario_id = private.meu_funcionario() and desligada_em is null;
  if not found then raise exception 'Celular não encontrado.' using errcode = 'P0001'; end if;
end;
$$;
revoke all on function public.portal_desligar_chave(uuid) from public, anon;
grant execute on function public.portal_desligar_chave(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Painel: RH desliga o celular de um funcionário (perda, troca, desligamento)
-- -----------------------------------------------------------------------------
create or replace function public.desligar_chave_acesso(p_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_func uuid;
begin
  select funcionario_id into v_func from public.chaves_acesso where id = p_id and desligada_em is null;
  if v_func is null or not private.pode_gerir_funcionario(v_func) then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  update public.chaves_acesso set desligada_em = now(), desligada_por = auth.uid() where id = p_id;
end;
$$;
revoke all on function public.desligar_chave_acesso(uuid) from public, anon;
grant execute on function public.desligar_chave_acesso(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Só o servidor (depois de conferir a senha ou a assinatura)
-- -----------------------------------------------------------------------------
create or replace function public.emitir_confirmacao_batida(p_funcionario uuid, p_metodo text)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  v_f public.funcionarios;
  v_token uuid;
begin
  select * into v_f from public.funcionarios where id = p_funcionario;
  if v_f.id is null or not v_f.batida_celular then
    raise exception 'A batida pelo celular não está liberada para você. Fale com o RH.' using errcode = 'P0001';
  end if;
  delete from private.confirmacoes_batida where expira_em < now();
  insert into private.confirmacoes_batida (funcionario_id, empresa_id, metodo)
  values (v_f.id, v_f.empresa_id, p_metodo) returning token into v_token;
  return v_token;
end;
$$;
revoke all on function public.emitir_confirmacao_batida(uuid, text) from public, anon, authenticated;
grant execute on function public.emitir_confirmacao_batida(uuid, text) to service_role;

-- Cadastra o celular (assinatura de cadastro já conferida pelo servidor). Até 5 celulares ativos por pessoa.
create or replace function public.salvar_chave_acesso(
  p_funcionario uuid, p_credencial text, p_chave_publica text, p_contador bigint, p_transportes text[], p_aparelho text
)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  v_f public.funcionarios;
  v_id uuid;
begin
  select * into v_f from public.funcionarios where id = p_funcionario;
  if v_f.id is null or not v_f.batida_celular then
    raise exception 'A batida pelo celular não está liberada para você. Fale com o RH.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.chaves_acesso where funcionario_id = v_f.id and desligada_em is null) >= 5 then
    raise exception 'Você já tem 5 celulares com digital. Desligue um antes de ativar outro.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.chaves_acesso where credencial_id = p_credencial) then
    raise exception 'A digital deste celular já está ativada.' using errcode = 'P0001';
  end if;
  insert into public.chaves_acesso (empresa_id, funcionario_id, credencial_id, chave_publica, contador, transportes, aparelho)
  values (v_f.empresa_id, v_f.id, p_credencial, p_chave_publica, greatest(coalesce(p_contador, 0), 0),
          coalesce(p_transportes[1:10], '{}'), left(p_aparelho, 120))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.salvar_chave_acesso(uuid, text, text, bigint, text[], text) from public, anon, authenticated;
grant execute on function public.salvar_chave_acesso(uuid, text, text, bigint, text[], text) to service_role;

-- Registra o uso da digital (assinatura já conferida) e emite a confirmação da batida.
create or replace function public.usar_chave_acesso(p_funcionario uuid, p_credencial text, p_contador bigint)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
begin
  update public.chaves_acesso set contador = greatest(contador, coalesce(p_contador, 0)), usado_em = now()
   where credencial_id = p_credencial and funcionario_id = p_funcionario and desligada_em is null;
  if not found then raise exception 'A digital deste celular não está ativada.' using errcode = 'P0001'; end if;
  return public.emitir_confirmacao_batida(p_funcionario, 'digital');
end;
$$;
revoke all on function public.usar_chave_acesso(uuid, text, bigint) from public, anon, authenticated;
grant execute on function public.usar_chave_acesso(uuid, text, bigint) to service_role;

-- -----------------------------------------------------------------------------
-- Contexto da tela: agora diz se a pessoa tem algum celular com digital
-- -----------------------------------------------------------------------------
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
    'raio_m', coalesce(v_fl.raio_m, 200),
    'tem_digital', exists (select 1 from public.chaves_acesso c where c.funcionario_id = v_f.id and c.desligada_em is null)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Registrar a batida: passa a exigir a confirmação emitida pelo servidor
-- -----------------------------------------------------------------------------
drop function public.portal_registrar_batida(public.tipo_marcacao, text, numeric, numeric, integer, text, text, boolean);
create function public.portal_registrar_batida(
  p_tipo         public.tipo_marcacao,
  p_confirmacao  uuid,
  p_foto_path    text default null,
  p_latitude     numeric default null,
  p_longitude    numeric default null,
  p_precisao_m   integer default null,
  p_ip           text default null,
  p_aparelho     text default null,
  p_confirmar    boolean default false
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
  insert into public.marcacoes_celular (marcacao_id, empresa_id, filial_id, situacao, latitude, longitude, precisao_m, distancia_m, raio_m, ip, aparelho, confirmacao)
  values (v_m.id, v_e.id, v_fl.id, v_situacao,
          case when v_tem_local then round(p_latitude, 6) end, case when v_tem_local then round(p_longitude, 6) end,
          case when v_tem_local then least(greatest(p_precisao_m, 0), 100000) end,
          v_dist, case when v_situacao in ('dentro', 'fora') then v_raio end,
          left(p_ip, 64), left(p_aparelho, 300), v_metodo);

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
revoke all on function public.portal_registrar_batida(public.tipo_marcacao, uuid, text, numeric, numeric, integer, text, text, boolean) from public, anon;
grant execute on function public.portal_registrar_batida(public.tipo_marcacao, uuid, text, numeric, numeric, integer, text, text, boolean) to authenticated;
