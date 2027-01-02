-- Ponto.IA — Biometria facial vira módulo do plano (pedido do dono do produto em 02/01/2027).
--   * A Evolution liga ou desliga a biometria no plano (catálogo) e, por cliente, como exceção ao plano.
--   * Planos que já existem ficam COM biometria: nenhum cliente perde a função sem a Evolution decidir.
--   * Módulo desligado: o tablet volta a tirar só a selfie (não confere o rosto) e o painel não cadastra nem
--     testa biometria. Os cadastros que já existem ficam guardados (ligar de novo volta a funcionar) e o RH
--     continua podendo removê-los (LGPD).

alter table public.planos add column biometria boolean not null default true;
alter table public.empresas add column biometria_liberada boolean;

-- -----------------------------------------------------------------------------
-- Recursos efetivos do cliente passam a trazer a biometria
-- -----------------------------------------------------------------------------
create or replace function private.recursos_empresa(p_empresa uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'plano', p.id, 'nome_plano', p.nome,
    'limite_funcionarios', coalesce(e.limite_funcionarios, p.limite_funcionarios),
    'limite_filiais',      coalesce(e.limite_filiais, p.limite_filiais),
    'limite_tablets',      coalesce(e.limite_tablets, p.limite_tablets),
    'whatsapp',  coalesce(e.whatsapp_liberado, p.whatsapp),
    'aparencia', coalesce(e.aparencia_liberada, p.aparencia),
    'biometria', coalesce(e.biometria_liberada, p.biometria),
    'ajustes', jsonb_strip_nulls(jsonb_build_object(
      'limite_funcionarios', e.limite_funcionarios, 'limite_filiais', e.limite_filiais, 'limite_tablets', e.limite_tablets,
      'whatsapp', e.whatsapp_liberado, 'aparencia', e.aparencia_liberada, 'biometria', e.biometria_liberada))
  )
    from public.empresas e join public.planos p on p.id = e.plano
   where e.id = p_empresa;
$$;
revoke all on function private.recursos_empresa(uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Painel Evolution: plano (catálogo) e plano do cliente ganham a biometria
-- -----------------------------------------------------------------------------
drop function public.evolution_salvar_plano(text, text, integer, integer, integer, boolean, boolean, boolean);
create function public.evolution_salvar_plano(
  p_id text, p_nome text, p_limite_funcionarios integer, p_limite_filiais integer, p_limite_tablets integer,
  p_whatsapp boolean, p_aparencia boolean, p_ativo boolean default true, p_biometria boolean default true
)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.exigir_evolution();
  if p_id !~ '^[a-z0-9][a-z0-9-]{1,29}$' then
    raise exception 'Código do plano inválido: use letras minúsculas, números e hífen.' using errcode = 'P0001';
  end if;
  if not p_ativo and exists (select 1 from public.empresas where plano = p_id and status <> 'cancelada') then
    raise exception 'Há clientes neste plano. Troque o plano deles antes de desativar.' using errcode = 'P0001';
  end if;
  insert into public.planos (id, nome, limite_funcionarios, limite_filiais, limite_tablets, whatsapp, aparencia, biometria, ativo, ordem)
  values (p_id, trim(p_nome), p_limite_funcionarios, p_limite_filiais, p_limite_tablets, p_whatsapp, p_aparencia,
          coalesce(p_biometria, true), p_ativo, coalesce((select max(ordem) + 1 from public.planos), 1))
  on conflict (id) do update set nome = excluded.nome, limite_funcionarios = excluded.limite_funcionarios,
    limite_filiais = excluded.limite_filiais, limite_tablets = excluded.limite_tablets,
    whatsapp = excluded.whatsapp, aparencia = excluded.aparencia, biometria = excluded.biometria, ativo = excluded.ativo;
end;
$$;
revoke all on function public.evolution_salvar_plano(text, text, integer, integer, integer, boolean, boolean, boolean, boolean) from public, anon;
grant execute on function public.evolution_salvar_plano(text, text, integer, integer, integer, boolean, boolean, boolean, boolean) to authenticated;

drop function public.evolution_definir_plano(uuid, text, integer, integer, integer, boolean, boolean, text);
create function public.evolution_definir_plano(
  p_empresa uuid, p_plano text,
  p_limite_funcionarios integer, p_limite_filiais integer, p_limite_tablets integer,
  p_whatsapp boolean, p_aparencia boolean, p_motivo text, p_biometria boolean default null
)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_e public.empresas;
begin
  perform private.exigir_evolution();
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Informe o motivo.' using errcode = 'P0001'; end if;
  select * into v_e from public.empresas where id = p_empresa for update;
  if v_e.id is null or v_e.status = 'cancelada' then raise exception 'Cliente não encontrado.' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.planos where id = p_plano and (ativo or id = v_e.plano)) then
    raise exception 'Plano inválido.' using errcode = 'P0001';
  end if;
  update public.empresas
     set plano = p_plano, limite_funcionarios = p_limite_funcionarios, limite_filiais = p_limite_filiais,
         limite_tablets = p_limite_tablets, whatsapp_liberado = p_whatsapp, aparencia_liberada = p_aparencia,
         biometria_liberada = p_biometria
   where id = p_empresa;
  insert into public.empresas_situacao_historico (empresa_id, acao, status, teste_ate, motivo, autor_id)
  values (p_empresa, 'plano', v_e.status, v_e.teste_ate,
          (select nome from public.planos where id = p_plano) || ': ' || trim(p_motivo), auth.uid());
end;
$$;
revoke all on function public.evolution_definir_plano(uuid, text, integer, integer, integer, boolean, boolean, text, boolean) from public, anon;
grant execute on function public.evolution_definir_plano(uuid, text, integer, integer, integer, boolean, boolean, text, boolean) to authenticated;

-- -----------------------------------------------------------------------------
-- Módulo desligado: painel não cadastra nem testa; tablet não confere o rosto
-- -----------------------------------------------------------------------------
create or replace function private.exigir_modulo_biometria(p_empresa uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.modulo_liberado(p_empresa, 'biometria') then
    raise exception 'A biometria facial não está liberada no plano da empresa. Fale com a Evolution Automation.' using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function private.exigir_modulo_biometria(uuid) from public, anon, authenticated;

create or replace function public.salvar_biometria_facial(p_funcionario uuid, p_vetor real[])
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_f public.funcionarios := private.funcionario_para_biometria(p_funcionario);
begin
  perform private.exigir_modulo_biometria(v_f.empresa_id);
  if not v_f.ativo then raise exception 'Funcionário desligado.' using errcode = 'P0001'; end if;
  if v_f.consentimento_imagem_em is null then
    raise exception 'Registre o consentimento do funcionário antes de cadastrar a biometria.' using errcode = 'P0001';
  end if;
  if not private.vetor_valido(p_vetor) then raise exception 'Leitura do rosto inválida. Tente de novo.' using errcode = 'P0001'; end if;

  insert into private.biometrias_faciais (funcionario_id, empresa_id, template, modelo, registrado_por)
  values (v_f.id, v_f.empresa_id, private.cifrar(p_vetor::text), 'human-faceres-3.3', auth.uid())
  on conflict (funcionario_id) do update
    set template = excluded.template, modelo = excluded.modelo, registrado_por = excluded.registrado_por, criado_em = now();
  update public.funcionarios set biometria_cadastrada = true where id = v_f.id;  -- auditado pelo gatilho
end;
$$;

create or replace function public.testar_biometria_facial(p_funcionario uuid, p_vetor real[])
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_f public.funcionarios := private.funcionario_para_biometria(p_funcionario);
  v_t real[];
  v_s numeric;
begin
  perform private.exigir_modulo_biometria(v_f.empresa_id);
  v_t := private.template_facial(v_f.id);
  if v_t is null then raise exception 'Este funcionário não tem biometria cadastrada.' using errcode = 'P0001'; end if;
  if not private.vetor_valido(p_vetor) then raise exception 'Leitura do rosto inválida. Tente de novo.' using errcode = 'P0001'; end if;
  v_s := private.similaridade_facial(v_t, p_vetor);
  return jsonb_build_object('similaridade', v_s, 'confere', v_s >= private.limite_facial());
end;
$$;

-- Tablet: sem o módulo, o funcionário é tratado como "sem biometria" (só a selfie, como antes).
create or replace function public.quiosque_tem_biometria(p_token text, p_funcionario uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.funcionarios f
      join private.biometrias_faciais b on b.funcionario_id = f.id
     where f.id = p_funcionario and f.ativo
       and f.empresa_id = (private.dispositivo_do_token(p_token)).empresa_id
       and private.modulo_liberado(f.empresa_id, 'biometria'));
$$;
