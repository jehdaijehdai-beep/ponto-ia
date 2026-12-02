-- =============================================================================
-- Ponto.IA — Migration 011: remuneração do funcionário (Fase 2 / Módulo D, Parte 2)
--
--   * Salário mensal com DATA DE VIGÊNCIA e histórico somente inserção
--     (reajuste = nova linha; meses fechados não mudam).
--   * Dado financeiro: só dono/admin/RH com 2FA leem e gravam (o gestor não vê).
--   * O custo das horas extras é calculado no painel a partir da apuração
--     diária e do salário vigente em cada dia (divisor 220/210/200 pela data,
--     EC 141/2026; divisor da convenção quando menor).
-- =============================================================================

create table public.funcionarios_remuneracao (
  id              uuid primary key default gen_random_uuid(),
  empresa_id      uuid not null references public.empresas(id) on delete restrict,
  funcionario_id  uuid not null,
  vigente_desde   date not null,
  salario_mensal  numeric(12, 2) not null check (salario_mensal > 0 and salario_mensal < 1000000),
  observacao      text check (length(observacao) <= 200),
  criado_por      uuid,
  criado_em       timestamptz not null default now(),
  foreign key (empresa_id, funcionario_id) references public.funcionarios (empresa_id, id)
);
create index funcionarios_remuneracao_idx on public.funcionarios_remuneracao (funcionario_id, vigente_desde desc, criado_em desc);

create trigger remuneracao_imutavel before update or delete on public.funcionarios_remuneracao
  for each row execute function private.bloquear_alteracao();
create trigger remuneracao_sem_truncate before truncate on public.funcionarios_remuneracao
  for each statement execute function private.bloquear_alteracao();
create trigger remuneracao_auditoria after insert on public.funcionarios_remuneracao
  for each row execute function private.auditar();

alter table public.funcionarios_remuneracao enable row level security;
create policy remuneracao_select on public.funcionarios_remuneracao for select to authenticated
  using (private.pode_gerir_funcionario(funcionario_id));
revoke all on public.funcionarios_remuneracao from anon, authenticated;
grant select on public.funcionarios_remuneracao to authenticated;

create or replace function public.definir_salario(
  p_funcionario uuid, p_vigente_desde date, p_salario numeric, p_observacao text default null
)
returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare v_f public.funcionarios; v_id uuid;
begin
  if not private.pode_gerir_funcionario(p_funcionario) then
    raise exception 'Sem permissão para alterar o salário deste funcionário.' using errcode = '42501';
  end if;
  if p_vigente_desde is null or p_vigente_desde < date '2020-01-01' or p_vigente_desde > current_date + 400 then
    raise exception 'Data de início inválida.' using errcode = 'P0001';
  end if;
  if p_salario is null or p_salario <= 0 or p_salario >= 1000000 then
    raise exception 'Salário inválido.' using errcode = 'P0001';
  end if;
  select * into v_f from public.funcionarios where id = p_funcionario;
  insert into public.funcionarios_remuneracao (empresa_id, funcionario_id, vigente_desde, salario_mensal, observacao, criado_por)
  values (v_f.empresa_id, v_f.id, p_vigente_desde, round(p_salario, 2), nullif(trim(p_observacao), ''), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.definir_salario(uuid, date, numeric, text) from public, anon;
grant execute on function public.definir_salario(uuid, date, numeric, text) to authenticated;
