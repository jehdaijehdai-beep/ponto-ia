-- Ponto.IA — Ajustes do modo offline pela Portaria 671 (análise de 04/12/2026):
--   * o sistema não pode restringir nem descartar marcações: a batida guardada no tablet é gravada mesmo que
--     chegue depois de 7 dias (fica com offline = true e criado_em bem depois de data_hora, e o painel avisa);
--     continuam recusadas só a batida com PIN errado (trabalhador não identificado), a de funcionário que não é
--     da empresa e a com hora no futuro (relógio do tablet com defeito; o RH inclui pela correção de batida);
--   * identificação: tocar no nome não basta; o PIN (senha) passa a ser sempre exigido no registro pelo nome.

create or replace function public.quiosque_contexto(p_token text)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_d public.dispositivos := private.dispositivo_do_token(p_token);
begin
  if v_d.id is null then return null; end if;
  update public.dispositivos set ultimo_heartbeat = now() where id = v_d.id;
  return (
    select jsonb_build_object(
      'dispositivo', jsonb_build_object('id', v_d.id, 'nome', v_d.nome),
      'empresa', jsonb_build_object('id', e.id, 'nome', coalesce(e.nome_fantasia, e.razao_social)),
      'filial', jsonb_build_object('id', f.id, 'nome', f.nome, 'fuso', f.fuso),
      'marca', jsonb_build_object('cor', b.cor_primaria, 'cor_texto', b.cor_texto_primaria, 'logo_path', b.logo_path),
      'config', jsonb_build_object(
        'permitir_registro_por_nome', coalesce((e.config_regras ->> 'permitir_registro_por_nome')::boolean, true),
        -- Portaria 671: tocar no nome não identifica sozinho; o PIN (senha) é sempre exigido.
        'exigir_pin_apos_nome', true
      )
    )
    from public.empresas e
    join public.filiais f on f.id = v_d.filial_id
    left join public.empresa_branding b on b.empresa_id = e.id
    where e.id = v_d.empresa_id
  );
end;
$$;

create or replace function public.quiosque_registrar(
  p_token        text,
  p_funcionario  uuid,
  p_tipo         public.tipo_marcacao,
  p_metodo       public.metodo_identificacao,
  p_foto_path    text,
  p_pin          text default null,
  p_confirmar    boolean default false
)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_d public.dispositivos := private.dispositivo_do_token(p_token);
  v_f public.funcionarios;
  v_filial public.filiais;
  v_e public.empresas;
  v_ultima timestamptz;
  v_m public.marcacoes;
begin
  if v_d.id is null then raise exception 'Tablet não autorizado.' using errcode = '42501'; end if;

  select * into v_f from public.funcionarios where id = p_funcionario and empresa_id = v_d.empresa_id and ativo;
  if not found then raise exception 'Funcionário não encontrado.' using errcode = 'P0001'; end if;

  select * into v_e from public.empresas where id = v_d.empresa_id;
  select * into v_filial from public.filiais where id = v_d.filial_id;

  -- Registro pelo nome: o PIN é sempre conferido (a selfie é prova, não identificação).
  if p_metodo = 'nome_foto'
     and v_f.pin_hmac is distinct from private.hmac(v_e.id::text || ':' || coalesce(p_pin, '')) then
    raise exception 'PIN incorreto.' using errcode = 'P0001';
  end if;
  if p_foto_path is not null and p_foto_path not like v_e.id::text || '/%' then
    raise exception 'Foto inválida.' using errcode = 'P0001';
  end if;

  select max(data_hora) into v_ultima from public.marcacoes where funcionario_id = v_f.id;
  if not p_confirmar and v_ultima is not null and v_ultima > clock_timestamp() - interval '60 seconds' then
    return jsonb_build_object('status', 'recente',
      'segundos', extract(epoch from clock_timestamp() - v_ultima)::int);
  end if;

  v_m := private.registrar_marcacao(v_e.id, v_filial.id, v_f.id, v_d.id, p_tipo, p_metodo, p_foto_path, v_filial.fuso);
  update public.dispositivos set ultimo_heartbeat = now() where id = v_d.id;

  return jsonb_build_object(
    'status', 'ok',
    'marcacao', jsonb_build_object('id', v_m.id, 'nsr', v_m.nsr, 'tipo', v_m.tipo, 'data_hora', v_m.data_hora,
                                   'fuso', v_m.fuso, 'hash', v_m.hash),
    'funcionario', jsonb_build_object('nome', private.nome_curto(v_f.nome)),
    'empresa', jsonb_build_object('nome', coalesce(v_e.nome_fantasia, v_e.razao_social)),
    'filial', jsonb_build_object('nome', v_filial.nome)
  );
end;
$$;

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
