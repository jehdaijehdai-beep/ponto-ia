-- =============================================================================
-- Ponto.IA — Migration 005: foto de cadastro, consentimento LGPD e conferência
--
--   * Imagem do rosto é dado biométrico (sensível). Só pode ser cadastrada
--     depois do consentimento registrado. Quem recusa continua com PIN/nome.
--   * Histórico de consentimento SOMENTE INSERÇÃO (aceite, recusa, revogação).
--   * Revogar o consentimento apaga a foto de cadastro.
--   * Conferência das batidas: "conferida" ou "suspeita", sem alterar a marcação.
-- =============================================================================

create type public.status_conferencia as enum ('conferida', 'suspeita');

-- -----------------------------------------------------------------------------
-- Consentimentos (somente inserção)
-- -----------------------------------------------------------------------------
create table public.consentimentos (
  id              uuid primary key default gen_random_uuid(),
  empresa_id      uuid not null references public.empresas(id) on delete restrict,
  funcionario_id  uuid not null,
  tipo            text not null default 'imagem_biometria' check (tipo in ('imagem_biometria')),
  aceito          boolean not null,
  forma           text not null check (forma in ('termo_assinado', 'recusa', 'revogacao')),
  versao_termo    text not null,
  registrado_por  uuid,
  criado_em       timestamptz not null default now(),
  foreign key (empresa_id, funcionario_id) references public.funcionarios (empresa_id, id)
);
create index consentimentos_funcionario_idx on public.consentimentos (funcionario_id, criado_em desc);

create trigger consentimentos_imutavel before update or delete on public.consentimentos
  for each row execute function private.bloquear_alteracao();
create trigger consentimentos_sem_truncate before truncate on public.consentimentos
  for each statement execute function private.bloquear_alteracao();

alter table public.consentimentos enable row level security;
create policy consentimentos_select on public.consentimentos for select to authenticated
  using (exists (
    select 1 from public.funcionarios f
     where f.id = consentimentos.funcionario_id
       and private.pode_acessar_filial(f.empresa_id, f.filial_id)
  ));
revoke all on public.consentimentos from authenticated, anon;
grant select on public.consentimentos to authenticated;

-- Versão do termo exibido/impresso pelo painel.
create or replace function public.versao_termo_imagem()
returns text language sql immutable set search_path = '' as $$ select '2026-11-v1'::text $$;

create or replace function private.pode_gerir_funcionario(p_funcionario uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select private.tem_perfil(f.empresa_id, array['dono','admin','rh']::public.perfil_usuario[])
       and private.pode_acessar_filial(f.empresa_id, f.filial_id)
      from public.funcionarios f where f.id = p_funcionario
  ), false);
$$;

-- Registra aceite, recusa ou revogação. Retorna o caminho da foto antiga
-- (para o servidor apagar o arquivo) quando a foto deixa de ser permitida.
create or replace function public.registrar_consentimento(p_funcionario uuid, p_forma text)
returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_f public.funcionarios;
  v_aceito boolean := p_forma = 'termo_assinado';
begin
  if p_forma not in ('termo_assinado', 'recusa', 'revogacao') then
    raise exception 'Opção inválida.' using errcode = 'P0001';
  end if;
  if not private.pode_gerir_funcionario(p_funcionario) then
    raise exception 'Sem permissão para este funcionário.' using errcode = '42501';
  end if;
  select * into v_f from public.funcionarios where id = p_funcionario for update;

  insert into public.consentimentos (empresa_id, funcionario_id, aceito, forma, versao_termo, registrado_por)
  values (v_f.empresa_id, v_f.id, v_aceito, p_forma, public.versao_termo_imagem(), auth.uid());

  if v_aceito then
    update public.funcionarios set consentimento_imagem_em = now() where id = v_f.id;
    return null;
  end if;

  update public.funcionarios
     set consentimento_imagem_em = null, foto_cadastro_path = null, biometria_cadastrada = false
   where id = v_f.id;
  return v_f.foto_cadastro_path;
end;
$$;

-- Define a foto de cadastro (o arquivo já foi enviado ao Storage). Retorna a foto antiga.
create or replace function public.definir_foto_cadastro(p_funcionario uuid, p_path text)
returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_f public.funcionarios;
begin
  if not private.pode_gerir_funcionario(p_funcionario) then
    raise exception 'Sem permissão para este funcionário.' using errcode = '42501';
  end if;
  select * into v_f from public.funcionarios where id = p_funcionario for update;
  if v_f.consentimento_imagem_em is null then
    raise exception 'Registre o consentimento do funcionário antes de cadastrar a foto.' using errcode = 'P0001';
  end if;
  if p_path is not null and p_path not like v_f.empresa_id::text || '/' || v_f.id::text || '/%' then
    raise exception 'Caminho de foto inválido.' using errcode = 'P0001';
  end if;
  update public.funcionarios set foto_cadastro_path = p_path where id = v_f.id;
  return v_f.foto_cadastro_path;
end;
$$;

-- -----------------------------------------------------------------------------
-- Conferência das batidas (não altera a marcação original)
-- -----------------------------------------------------------------------------
create table public.conferencias_foto (
  marcacao_id    uuid primary key references public.marcacoes(id) on delete restrict,
  empresa_id     uuid not null references public.empresas(id) on delete restrict,
  filial_id      uuid not null,
  status         public.status_conferencia not null,
  comentario     text check (length(comentario) <= 300),
  conferido_por  uuid not null,
  conferido_em   timestamptz not null default now()
);
create index conferencias_empresa_idx on public.conferencias_foto (empresa_id, conferido_em desc);

create trigger conferencias_auditoria after insert or update or delete on public.conferencias_foto
  for each row execute function private.auditar();

alter table public.conferencias_foto enable row level security;
create policy conferencias_select on public.conferencias_foto for select to authenticated
  using (private.pode_acessar_filial(empresa_id, filial_id));
revoke all on public.conferencias_foto from authenticated, anon;
grant select on public.conferencias_foto to authenticated;

create or replace function public.conferir_batida(p_marcacao uuid, p_status public.status_conferencia, p_comentario text default null)
returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_m public.marcacoes;
begin
  select * into v_m from public.marcacoes where id = p_marcacao;
  if not found or not private.pode_acessar_filial(v_m.empresa_id, v_m.filial_id) then
    raise exception 'Sem permissão para esta batida.' using errcode = '42501';
  end if;
  insert into public.conferencias_foto (marcacao_id, empresa_id, filial_id, status, comentario, conferido_por, conferido_em)
  values (v_m.id, v_m.empresa_id, v_m.filial_id, p_status, nullif(trim(p_comentario), ''), auth.uid(), now())
  on conflict (marcacao_id) do update
    set status = excluded.status, comentario = excluded.comentario,
        conferido_por = excluded.conferido_por, conferido_em = excluded.conferido_em;
end;
$$;

-- -----------------------------------------------------------------------------
-- Quiosque: foto de cadastro para a tela "Confirme sua identidade"
-- -----------------------------------------------------------------------------
create or replace function public.quiosque_foto_cadastro(p_token text, p_funcionario uuid)
returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  v_d public.dispositivos := private.dispositivo_do_token(p_token);
begin
  if v_d.id is null then return null; end if;
  return (
    select f.foto_cadastro_path from public.funcionarios f
     where f.id = p_funcionario and f.empresa_id = v_d.empresa_id and f.ativo
       and f.consentimento_imagem_em is not null
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Permissões
-- -----------------------------------------------------------------------------
revoke all on function private.pode_gerir_funcionario(uuid) from public, anon;
grant execute on function private.pode_gerir_funcionario(uuid) to authenticated;
revoke all on function public.registrar_consentimento(uuid, text) from public, anon;
revoke all on function public.definir_foto_cadastro(uuid, text) from public, anon;
revoke all on function public.conferir_batida(uuid, public.status_conferencia, text) from public, anon;
grant execute on function public.registrar_consentimento(uuid, text) to authenticated;
grant execute on function public.definir_foto_cadastro(uuid, text) to authenticated;
grant execute on function public.conferir_batida(uuid, public.status_conferencia, text) to authenticated;
grant execute on function public.versao_termo_imagem() to authenticated;
revoke all on function public.quiosque_foto_cadastro(text, uuid) from public, anon, authenticated;
grant execute on function public.quiosque_foto_cadastro(text, uuid) to service_role;

-- -----------------------------------------------------------------------------
-- Storage: fotos de cadastro (PRIVADO). Caminho: <empresa>/<funcionario>/<arquivo>
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos-cadastro', 'fotos-cadastro', false, 614400, array['image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy fotos_cadastro_leitura on storage.objects for select to authenticated
  using (
    bucket_id = 'fotos-cadastro'
    and exists (
      select 1 from public.funcionarios f
       where f.id = ((storage.foldername(name))[2])::uuid
         and f.empresa_id = ((storage.foldername(name))[1])::uuid
         and private.pode_acessar_filial(f.empresa_id, f.filial_id)
    )
  );
create policy fotos_cadastro_envio on storage.objects for insert to authenticated
  with check (
    bucket_id = 'fotos-cadastro'
    and private.pode_gerir_funcionario(((storage.foldername(name))[2])::uuid)
    and exists (
      select 1 from public.funcionarios f
       where f.id = ((storage.foldername(name))[2])::uuid
         and f.empresa_id = ((storage.foldername(name))[1])::uuid
         and f.consentimento_imagem_em is not null
    )
  );
create policy fotos_cadastro_remocao on storage.objects for delete to authenticated
  using (
    bucket_id = 'fotos-cadastro'
    and private.pode_gerir_funcionario(((storage.foldername(name))[2])::uuid)
  );
