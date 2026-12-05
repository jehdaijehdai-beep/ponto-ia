-- =============================================================================
-- Ponto.IA — Biometria facial no tablet (caminho A: tudo no navegador)
--
-- * O tablet calcula a "assinatura" do rosto (vetor de 1024 números) com um
--   modelo que roda no navegador. A FOTO não vira biometria guardada: só o vetor.
-- * O cadastro é feito no painel (RH/dono/admin), só com o consentimento de
--   imagem e biometria registrado. Revogar o consentimento, desligar o
--   funcionário ou remover a biometria apaga o vetor.
-- * O vetor cadastrado NUNCA sai do servidor: o tablet manda o vetor ao vivo e o
--   banco faz a comparação. Assim um tablet adulterado não consegue o modelo do
--   rosto de ninguém.
-- * Nunca impede a batida (Portaria 671): rosto que não confere vira alerta
--   para conferência, com a selfie de prova.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) Tabelas
-- -----------------------------------------------------------------------------
create table private.biometrias_faciais (
  funcionario_id  uuid primary key,
  empresa_id      uuid not null references public.empresas(id) on delete cascade,
  template        bytea not null,           -- vetor cifrado (private.cifrar)
  modelo          text not null,
  registrado_por  uuid,
  criado_em       timestamptz not null default now(),
  foreign key (empresa_id, funcionario_id) references public.funcionarios (empresa_id, id) on delete cascade
);
alter table private.biometrias_faciais enable row level security;  -- sem política: só funções

-- Cada tentativa de conferência no tablet (somente inserção).
create table public.verificacoes_faciais (
  id              uuid primary key default gen_random_uuid(),
  empresa_id      uuid not null references public.empresas(id) on delete restrict,
  filial_id       uuid not null,
  funcionario_id  uuid not null,
  dispositivo_id  uuid not null,
  resultado       text not null check (resultado in ('confere', 'nao_confere', 'sem_vida', 'sem_rosto', 'sem_cadastro')),
  similaridade    numeric(4, 3),
  vivo            boolean not null default false,
  pontuacao_real  numeric(4, 3),
  pontuacao_vida  numeric(4, 3),
  criado_em       timestamptz not null default now()
);
create index verificacoes_faciais_func_idx on public.verificacoes_faciais (funcionario_id, criado_em desc);
create trigger verificacoes_faciais_imutavel before update or delete on public.verificacoes_faciais
  for each row execute function private.bloquear_alteracao();
create trigger verificacoes_faciais_sem_truncate before truncate on public.verificacoes_faciais
  for each statement execute function private.bloquear_alteracao();
alter table public.verificacoes_faciais enable row level security;
create policy verificacoes_faciais_select on public.verificacoes_faciais for select to authenticated
  using (private.pode_acessar_filial(empresa_id, filial_id) and not private.eh_contador(empresa_id));
revoke all on public.verificacoes_faciais from authenticated, anon;
grant select on public.verificacoes_faciais to authenticated;

-- Resultado do rosto ligado à batida (somente inserção; a batida nunca muda).
create table public.marcacoes_facial (
  marcacao_id     uuid primary key references public.marcacoes(id) on delete restrict,
  verificacao_id  uuid not null unique references public.verificacoes_faciais(id) on delete restrict,
  empresa_id      uuid not null references public.empresas(id) on delete restrict,
  filial_id       uuid not null,
  resultado       text not null,
  similaridade    numeric(4, 3),
  criado_em       timestamptz not null default now()
);
create trigger marcacoes_facial_imutavel before update or delete on public.marcacoes_facial
  for each row execute function private.bloquear_alteracao();
create trigger marcacoes_facial_sem_truncate before truncate on public.marcacoes_facial
  for each statement execute function private.bloquear_alteracao();
alter table public.marcacoes_facial enable row level security;
create policy marcacoes_facial_select on public.marcacoes_facial for select to authenticated
  using (private.pode_acessar_filial(empresa_id, filial_id) and not private.eh_contador(empresa_id));
revoke all on public.marcacoes_facial from authenticated, anon;
grant select on public.marcacoes_facial to authenticated;

-- -----------------------------------------------------------------------------
-- 2) Comparação (mesma conta da biblioteca do navegador: distância euclidiana
--    normalizada para 0..1; acima de 0,5 é a mesma pessoa)
-- -----------------------------------------------------------------------------
create or replace function private.vetor_valido(p real[])
returns boolean language sql immutable set search_path = '' as $$
  select p is not null and array_length(p, 1) = 1024 and array_ndims(p) = 1
     and not exists (select 1 from unnest(p) v where v is null or v = 'NaN'::real or v = 'Infinity'::real or v = '-Infinity'::real or abs(v) > 10);
$$;

create or replace function private.similaridade_facial(a real[], b real[])
returns numeric language sql immutable set search_path = '' as $$
  with d as (
    select round(100 * 25 * sum((x.va - x.vb) * (x.va - x.vb))::numeric) / 100 as dist
      from unnest(a, b) as x(va, vb)
  )
  select case when dist = 0 then 1
              else round(greatest(least(((1 - sqrt(dist) / 100) - 0.2) / 0.6, 1), 0)::numeric, 3) end
    from d;
$$;

-- Limite para "confere" (a mesma pessoa).
create or replace function private.limite_facial()
returns numeric language sql immutable set search_path = '' as $$ select 0.6::numeric $$;

create or replace function private.template_facial(p_funcionario uuid)
returns real[] language sql stable security definer set search_path = '' as $$
  select private.decifrar(template)::real[] from private.biometrias_faciais where funcionario_id = p_funcionario;
$$;

revoke all on function private.vetor_valido(real[]) from public, anon, authenticated;
revoke all on function private.similaridade_facial(real[], real[]) from public, anon, authenticated;
revoke all on function private.limite_facial() from public, anon, authenticated;
revoke all on function private.template_facial(uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3) Painel: cadastrar, testar e remover
-- -----------------------------------------------------------------------------
create or replace function private.funcionario_para_biometria(p_funcionario uuid)
returns public.funcionarios language plpgsql stable security definer set search_path = '' as $$
declare v_f public.funcionarios;
begin
  select * into v_f from public.funcionarios where id = p_funcionario;
  if v_f.id is null or not private.tem_perfil(v_f.empresa_id, array['dono', 'admin', 'rh']::public.perfil_usuario[])
     or not private.pode_acessar_filial(v_f.empresa_id, v_f.filial_id) then
    raise exception 'Funcionário não encontrado.' using errcode = 'P0001';
  end if;
  return v_f;
end;
$$;
revoke all on function private.funcionario_para_biometria(uuid) from public, anon, authenticated;

create or replace function public.salvar_biometria_facial(p_funcionario uuid, p_vetor real[])
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_f public.funcionarios := private.funcionario_para_biometria(p_funcionario);
begin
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
  v_t real[] := private.template_facial(v_f.id);
  v_s numeric;
begin
  if v_t is null then raise exception 'Este funcionário não tem biometria cadastrada.' using errcode = 'P0001'; end if;
  if not private.vetor_valido(p_vetor) then raise exception 'Leitura do rosto inválida. Tente de novo.' using errcode = 'P0001'; end if;
  v_s := private.similaridade_facial(v_t, p_vetor);
  return jsonb_build_object('similaridade', v_s, 'confere', v_s >= private.limite_facial());
end;
$$;

create or replace function public.remover_biometria_facial(p_funcionario uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_f public.funcionarios := private.funcionario_para_biometria(p_funcionario);
begin
  update public.funcionarios set biometria_cadastrada = false where id = v_f.id;  -- o gatilho apaga o vetor
end;
$$;

-- Revogou o consentimento, desligou ou removeu: o vetor some.
create or replace function private.limpar_biometria()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (not new.biometria_cadastrada and old.biometria_cadastrada)
     or (not new.ativo and old.ativo)
     or (new.consentimento_imagem_em is null and old.consentimento_imagem_em is not null) then
    delete from private.biometrias_faciais where funcionario_id = new.id;
    if new.biometria_cadastrada then new.biometria_cadastrada := false; end if;
  end if;
  return new;
end;
$$;
revoke all on function private.limpar_biometria() from public, anon, authenticated;
create trigger funcionarios_limpar_biometria before update of biometria_cadastrada, ativo, consentimento_imagem_em on public.funcionarios
  for each row execute function private.limpar_biometria();

-- -----------------------------------------------------------------------------
-- 4) Tablet (só pelo servidor, com o token do tablet)
-- -----------------------------------------------------------------------------
create or replace function public.quiosque_tem_biometria(p_token text, p_funcionario uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.funcionarios f
      join private.biometrias_faciais b on b.funcionario_id = f.id
     where f.id = p_funcionario and f.ativo
       and f.empresa_id = (private.dispositivo_do_token(p_token)).empresa_id);
$$;

create or replace function public.quiosque_verificar_rosto(
  p_token text, p_funcionario uuid, p_vetor real[], p_vivo boolean, p_real real default null, p_vida real default null
)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_d public.dispositivos := private.dispositivo_do_token(p_token);
  v_f public.funcionarios;
  v_t real[];
  v_s numeric;
  v_res text;
  v_id uuid;
begin
  if v_d.id is null then raise exception 'Tablet não autorizado.' using errcode = '42501'; end if;
  select * into v_f from public.funcionarios where id = p_funcionario and empresa_id = v_d.empresa_id and ativo;
  if not found then raise exception 'Funcionário não encontrado.' using errcode = 'P0001'; end if;

  v_t := private.template_facial(v_f.id);
  if v_t is null then
    v_res := 'sem_cadastro';
  elsif p_vetor is null then
    v_res := 'sem_rosto';
  elsif not private.vetor_valido(p_vetor) then
    raise exception 'Leitura do rosto inválida.' using errcode = 'P0001';
  else
    v_s := private.similaridade_facial(v_t, p_vetor);
    v_res := case when v_s < private.limite_facial() then 'nao_confere'
                  when not coalesce(p_vivo, false) then 'sem_vida'
                  else 'confere' end;
  end if;

  insert into public.verificacoes_faciais (empresa_id, filial_id, funcionario_id, dispositivo_id, resultado, similaridade, vivo, pontuacao_real, pontuacao_vida)
  values (v_d.empresa_id, v_d.filial_id, v_f.id, v_d.id, v_res, v_s, coalesce(p_vivo, false),
          case when p_real is null then null else round(least(greatest(p_real, 0), 1)::numeric, 3) end,
          case when p_vida is null then null else round(least(greatest(p_vida, 0), 1)::numeric, 3) end)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'resultado', v_res);
end;
$$;

-- Liga a conferência à batida que acabou de ser registrada no mesmo tablet.
create or replace function public.quiosque_vincular_rosto(p_token text, p_verificacao uuid, p_marcacao uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_d public.dispositivos := private.dispositivo_do_token(p_token);
  v_v public.verificacoes_faciais;
  v_m public.marcacoes;
begin
  if v_d.id is null then raise exception 'Tablet não autorizado.' using errcode = '42501'; end if;
  select * into v_v from public.verificacoes_faciais where id = p_verificacao and dispositivo_id = v_d.id
     and criado_em > now() - interval '5 minutes';
  select * into v_m from public.marcacoes where id = p_marcacao and dispositivo_id = v_d.id;
  if v_v.id is null or v_m.id is null or v_v.funcionario_id <> v_m.funcionario_id then
    raise exception 'Conferência do rosto inválida.' using errcode = 'P0001';
  end if;
  insert into public.marcacoes_facial (marcacao_id, verificacao_id, empresa_id, filial_id, resultado, similaridade)
  values (v_m.id, v_v.id, v_m.empresa_id, v_m.filial_id, v_v.resultado, v_v.similaridade)
  on conflict do nothing;
end;
$$;

revoke all on function public.salvar_biometria_facial(uuid, real[]) from public, anon;
revoke all on function public.testar_biometria_facial(uuid, real[]) from public, anon;
revoke all on function public.remover_biometria_facial(uuid) from public, anon;
grant execute on function public.salvar_biometria_facial(uuid, real[]) to authenticated;
grant execute on function public.testar_biometria_facial(uuid, real[]) to authenticated;
grant execute on function public.remover_biometria_facial(uuid) to authenticated;
revoke all on function public.quiosque_tem_biometria(text, uuid) from public, anon, authenticated;
revoke all on function public.quiosque_verificar_rosto(text, uuid, real[], boolean, real, real) from public, anon, authenticated;
revoke all on function public.quiosque_vincular_rosto(text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.quiosque_tem_biometria(text, uuid) to service_role;
grant execute on function public.quiosque_verificar_rosto(text, uuid, real[], boolean, real, real) to service_role;
grant execute on function public.quiosque_vincular_rosto(text, uuid, uuid) to service_role;

-- -----------------------------------------------------------------------------
-- 5) Excluir conta de teste também apaga as conferências de rosto
-- -----------------------------------------------------------------------------
create or replace function public.evolution_excluir_cliente(p_empresa uuid, p_cnpj text, p_motivo text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_e public.empresas;
  v_motivo text;
  v_usuarios uuid[];
  v_orfaos uuid[];
begin
  perform private.exigir_evolution();
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Informe o motivo.' using errcode = 'P0001'; end if;
  select * into v_e from public.empresas where id = p_empresa for update;
  if v_e.id is null then raise exception 'Cliente não encontrado.' using errcode = 'P0001'; end if;
  if regexp_replace(coalesce(p_cnpj, ''), '\D', '', 'g') <> v_e.cnpj then
    raise exception 'O CNPJ digitado não confere.' using errcode = 'P0001';
  end if;
  v_motivo := private.motivo_nao_excluir(p_empresa);
  if v_motivo is not null then raise exception '%', v_motivo using errcode = 'P0001'; end if;

  select coalesce(array_agg(usuario_id), '{}') into v_usuarios from public.usuarios_empresas where empresa_id = p_empresa;

  perform set_config('ponto.excluir_empresa', p_empresa::text, true);
  -- Ordem: tabelas que apontam para outras da mesma empresa primeiro.
  delete from public.marcacoes_facial where empresa_id = p_empresa;
  delete from public.verificacoes_faciais where empresa_id = p_empresa;
  delete from public.marcacoes_ajustes_decisoes where empresa_id = p_empresa;
  delete from public.marcacoes_ajustes where empresa_id = p_empresa;
  delete from public.tratamentos_decisoes where empresa_id = p_empresa;
  delete from public.tratamentos where empresa_id = p_empresa;
  delete from public.espelhos_assinaturas where empresa_id = p_empresa;
  delete from public.fechamentos_documentos where empresa_id = p_empresa;
  delete from public.fechamentos_mensais where empresa_id = p_empresa;
  delete from public.banco_horas_lancamentos where empresa_id = p_empresa;
  delete from public.apuracao_diaria where empresa_id = p_empresa;
  delete from public.escala_folgas where empresa_id = p_empresa;
  delete from public.jornadas_funcionario where empresa_id = p_empresa;
  delete from public.funcionarios_remuneracao where empresa_id = p_empresa;
  delete from public.conferencias_foto where empresa_id = p_empresa;
  delete from public.consentimentos where empresa_id = p_empresa;
  delete from public.portal_acessos where empresa_id = p_empresa;
  delete from private.portal_convites where empresa_id = p_empresa;
  delete from public.quiosque_offline_recusas where empresa_id = p_empresa;
  delete from public.exportacoes_fiscais where empresa_id = p_empresa;
  delete from public.empresas_situacao_historico where empresa_id = p_empresa;
  delete from private.contadores_nsr where empresa_id = p_empresa;
  delete from public.dispositivos where empresa_id = p_empresa;
  delete from public.funcionarios where empresa_id = p_empresa;
  delete from public.filiais where empresa_id = p_empresa;
  delete from public.log_acesso_dados where empresa_id = p_empresa;
  delete from public.auditoria where empresa_id = p_empresa;
  delete from public.empresas where id = p_empresa;  -- o resto vai em cascata
  perform set_config('ponto.excluir_empresa', '', true);

  -- Registro permanente da exclusão (sem empresa: ela não existe mais).
  insert into public.auditoria (empresa_id, usuario_id, acao, entidade, entidade_id, antes)
  values (null, auth.uid(), 'excluir_cliente', 'empresa', p_empresa::text,
          jsonb_build_object('razao_social', v_e.razao_social, 'cnpj', v_e.cnpj, 'motivo', trim(p_motivo)));

  select coalesce(array_agg(u), '{}') into v_orfaos
    from unnest(v_usuarios) u
   where not exists (select 1 from public.usuarios_empresas ue where ue.usuario_id = u)
     and not exists (select 1 from public.usuarios s where s.id = u and s.super_admin);

  return jsonb_build_object('usuarios_sem_empresa', to_jsonb(v_orfaos));
end;
$$;
