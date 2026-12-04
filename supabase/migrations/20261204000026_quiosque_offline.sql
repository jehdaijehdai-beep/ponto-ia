-- Ponto.IA — Modo offline do tablet (decisões do dono do produto em 04/12/2026).
-- Sem internet, o tablet guarda a batida (nome da lista + PIN + selfie) numa fila cifrada e envia quando a
-- conexão volta. Regras:
--   * a hora é a do servidor, contada pelo relógio do tablet a partir da última sincronização (relógio monotônico);
--     a hora bruta do aparelho fica guardada à parte (data_hora_dispositivo) para auditoria;
--   * o PIN viaja cifrado com a chave pública do servidor e só é conferido aqui; PIN errado = batida recusada
--     (registrada em quiosque_offline_recusas, para o RH ver) e nada é gravado em marcacoes;
--   * idempotente: o mesmo envio (dispositivo + id_local) nunca vira duas batidas;
--   * prazo de 7 dias: batida mais antiga que isso é recusada;
--   * o NSR continua sequencial na ordem de chegada (a cadeia de hash não muda).

-- -----------------------------------------------------------------------------
-- Marcações: identificador do envio offline (para não duplicar)
-- -----------------------------------------------------------------------------
alter table public.marcacoes add column id_local uuid;
create unique index marcacoes_envio_offline_uk on public.marcacoes (dispositivo_id, id_local) where id_local is not null;

-- registrar_marcacao ganha hora informada (offline). Sem ela, continua usando a hora do servidor.
drop function private.registrar_marcacao(uuid, uuid, uuid, uuid, public.tipo_marcacao, public.metodo_identificacao, text, text);
create function private.registrar_marcacao(
  p_empresa uuid, p_filial uuid, p_funcionario uuid, p_dispositivo uuid,
  p_tipo public.tipo_marcacao, p_metodo public.metodo_identificacao,
  p_foto_path text, p_fuso text,
  p_data_hora timestamptz default null,
  p_data_hora_dispositivo timestamptz default null,
  p_id_local uuid default null
)
returns public.marcacoes
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_nsr bigint;
  v_anterior text;
  v_quando timestamptz;
  v_hash text;
  v_m public.marcacoes;
begin
  insert into private.contadores_nsr (empresa_id) values (p_empresa) on conflict do nothing;
  -- Trava o contador da empresa: NSR estritamente sequencial, sem buracos.
  select ultimo_nsr, ultimo_hash into v_nsr, v_anterior
    from private.contadores_nsr where empresa_id = p_empresa for update;

  v_nsr := v_nsr + 1;
  v_quando := date_trunc('second', coalesce(p_data_hora, clock_timestamp()));
  v_hash := private.calcular_hash_marcacao(v_nsr, p_empresa, p_funcionario, p_tipo, v_quando, v_anterior);

  insert into public.marcacoes (
    empresa_id, filial_id, funcionario_id, dispositivo_id, nsr, tipo, data_hora, fuso,
    metodo_identificacao, foto_path, hash, hash_anterior, offline, data_hora_dispositivo, id_local
  ) values (
    p_empresa, p_filial, p_funcionario, p_dispositivo, v_nsr, p_tipo, v_quando, p_fuso,
    p_metodo, p_foto_path, v_hash, v_anterior, p_data_hora is not null, p_data_hora_dispositivo, p_id_local
  ) returning * into v_m;

  update private.contadores_nsr set ultimo_nsr = v_nsr, ultimo_hash = v_hash where empresa_id = p_empresa;
  return v_m;
end;
$$;
revoke all on function private.registrar_marcacao(uuid, uuid, uuid, uuid, public.tipo_marcacao, public.metodo_identificacao, text, text, timestamptz, timestamptz, uuid)
  from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Batidas offline recusadas (somente inserção): o RH vê e resolve com o funcionário
-- -----------------------------------------------------------------------------
create table public.quiosque_offline_recusas (
  id              uuid primary key default gen_random_uuid(),
  empresa_id      uuid not null references public.empresas(id) on delete restrict,
  filial_id       uuid not null,
  dispositivo_id  uuid not null references public.dispositivos(id) on delete restrict,
  funcionario_id  uuid,
  id_local        uuid not null,
  tipo            public.tipo_marcacao not null,
  data_hora       timestamptz not null,
  motivo          text not null check (motivo in ('pin_incorreto', 'fora_do_prazo', 'hora_invalida', 'funcionario_invalido')),
  criado_em       timestamptz not null default now(),
  unique (dispositivo_id, id_local),
  foreign key (empresa_id, filial_id) references public.filiais (empresa_id, id)
);
create index quiosque_offline_recusas_empresa_idx on public.quiosque_offline_recusas (empresa_id, criado_em desc);

create trigger quiosque_offline_recusas_imutavel before update or delete on public.quiosque_offline_recusas
  for each row execute function private.bloquear_alteracao();
create trigger quiosque_offline_recusas_sem_truncate before truncate on public.quiosque_offline_recusas
  for each statement execute function private.bloquear_alteracao();

alter table public.quiosque_offline_recusas enable row level security;
-- Quem opera a filial (dono/admin/RH com AAL2, gestor da filial) vê as recusas dela.
create policy quiosque_offline_recusas_select on public.quiosque_offline_recusas for select to authenticated
  using (private.pode_acessar_filial(empresa_id, filial_id));
revoke all on public.quiosque_offline_recusas from anon, authenticated;
grant select on public.quiosque_offline_recusas to authenticated;

-- -----------------------------------------------------------------------------
-- Recebe uma batida guardada sem internet (chamada só pelo servidor, com o PIN já decifrado)
-- -----------------------------------------------------------------------------
create or replace function public.quiosque_registrar_offline(
  p_token                 text,
  p_id_local              uuid,
  p_funcionario           uuid,
  p_tipo                  public.tipo_marcacao,
  p_data_hora             timestamptz,
  p_data_hora_dispositivo timestamptz,
  p_pin                   text,
  p_foto_path             text
)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_d public.dispositivos := private.dispositivo_do_token(p_token);
  v_f public.funcionarios;
  v_e public.empresas;
  v_filial public.filiais;
  v_m public.marcacoes;
  v_motivo text;
begin
  if v_d.id is null then raise exception 'Tablet não autorizado.' using errcode = '42501'; end if;
  if p_id_local is null or p_data_hora is null then raise exception 'Dados inválidos.' using errcode = 'P0001'; end if;

  -- Já recebida antes (o tablet não soube a resposta e mandou de novo): devolve o mesmo resultado.
  select * into v_m from public.marcacoes where dispositivo_id = v_d.id and id_local = p_id_local;
  if found then
    return jsonb_build_object('status', 'ok', 'repetida', true, 'marcacao', jsonb_build_object('id', v_m.id, 'nsr', v_m.nsr));
  end if;
  select motivo into v_motivo from public.quiosque_offline_recusas where dispositivo_id = v_d.id and id_local = p_id_local;
  if found then return jsonb_build_object('status', 'recusada', 'motivo', v_motivo, 'repetida', true); end if;

  -- Freio contra adivinhar PIN por esta porta (mesmo limite da tela de PIN).
  if (select count(*) from private.tentativas_quiosque
       where tipo = 'pin' and chave = v_d.id::text and not sucesso
         and criado_em > now() - interval '5 minutes') >= 10 then
    raise exception 'Muitas tentativas de PIN. Aguarde alguns minutos.' using errcode = 'P0001';
  end if;

  select * into v_e from public.empresas where id = v_d.empresa_id;
  select * into v_filial from public.filiais where id = v_d.filial_id;
  select * into v_f from public.funcionarios where id = p_funcionario and empresa_id = v_d.empresa_id;

  if p_foto_path is not null and p_foto_path not like v_e.id::text || '/%' then
    raise exception 'Foto inválida.' using errcode = 'P0001';
  end if;

  v_motivo := case
    when v_f.id is null then 'funcionario_invalido'
    when p_data_hora > clock_timestamp() + interval '2 minutes' then 'hora_invalida'
    when p_data_hora < clock_timestamp() - interval '7 days' then 'fora_do_prazo'
    when v_f.pin_hmac is distinct from private.hmac(v_e.id::text || ':' || coalesce(p_pin, '')) then 'pin_incorreto'
  end;
  -- Só conta como tentativa de PIN quando o PIN foi de fato conferido.
  if v_motivo is null or v_motivo = 'pin_incorreto' then
    insert into private.tentativas_quiosque (tipo, chave, sucesso) values ('pin', v_d.id::text, v_motivo is null);
  end if;

  if v_motivo is not null then
    insert into public.quiosque_offline_recusas (empresa_id, filial_id, dispositivo_id, funcionario_id, id_local, tipo, data_hora, motivo)
    values (v_d.empresa_id, v_d.filial_id, v_d.id, v_f.id, p_id_local, p_tipo, p_data_hora, v_motivo);
    return jsonb_build_object('status', 'recusada', 'motivo', v_motivo);
  end if;

  -- A mesma batida já chegou com internet (o tablet perdeu a resposta e guardou de novo): não duplica.
  select * into v_m from public.marcacoes
   where funcionario_id = v_f.id and tipo = p_tipo and data_hora between p_data_hora - interval '2 minutes' and p_data_hora + interval '2 minutes'
   limit 1;
  if found then
    return jsonb_build_object('status', 'ok', 'repetida', true, 'marcacao', jsonb_build_object('id', v_m.id, 'nsr', v_m.nsr));
  end if;

  v_m := private.registrar_marcacao(v_e.id, v_filial.id, v_f.id, v_d.id, p_tipo, 'nome_foto', p_foto_path, v_filial.fuso,
                                    p_data_hora, p_data_hora_dispositivo, p_id_local);
  update public.dispositivos set ultimo_heartbeat = now() where id = v_d.id;
  return jsonb_build_object('status', 'ok', 'marcacao', jsonb_build_object('id', v_m.id, 'nsr', v_m.nsr));
end;
$$;
revoke all on function public.quiosque_registrar_offline(text, uuid, uuid, public.tipo_marcacao, timestamptz, timestamptz, text, text)
  from public, anon, authenticated;
grant execute on function public.quiosque_registrar_offline(text, uuid, uuid, public.tipo_marcacao, timestamptz, timestamptz, text, text)
  to service_role;

-- -----------------------------------------------------------------------------
-- Chave do PIN offline (RSA): a privada fica no Vault e só o servidor lê.
-- O servidor gera o par na primeira vez e guarda aqui; se outro servidor guardou antes, vale a que já existe.
-- -----------------------------------------------------------------------------
create or replace function public.quiosque_chave_offline(p_nova text default null)
returns text
language plpgsql volatile security definer set search_path = '' as $$
declare v_chave text;
begin
  select decrypted_secret into v_chave from vault.decrypted_secrets where name = 'ponto_quiosque_offline_rsa' limit 1;
  if v_chave is null and p_nova is not null then
    if p_nova !~ '^-----BEGIN PRIVATE KEY-----' then raise exception 'Chave inválida.' using errcode = 'P0001'; end if;
    perform pg_advisory_xact_lock(hashtext('ponto_quiosque_offline_rsa'));
    select decrypted_secret into v_chave from vault.decrypted_secrets where name = 'ponto_quiosque_offline_rsa' limit 1;
    if v_chave is null then
      perform vault.create_secret(p_nova, 'ponto_quiosque_offline_rsa', 'Ponto.IA: chave privada que abre o PIN das batidas offline do tablet');
      v_chave := p_nova;
    end if;
  end if;
  return v_chave;
end;
$$;
revoke all on function public.quiosque_chave_offline(text) from public, anon, authenticated;
grant execute on function public.quiosque_chave_offline(text) to service_role;
