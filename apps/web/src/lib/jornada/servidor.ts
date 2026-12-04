import "server-only";
import type { Sessao } from "@/lib/auth/dal";
import type { FeriadoRegistro, TratamentoRegistro } from "./calendario";
import type { JornadaRegistro } from "./jornada";

export type RegrasEmpresa = {
  atividade: "comercio" | "outras";
  tolerancia_marcacao_min: number;
  tolerancia_dia_min: number;
  destino_saldo: "banco" | "pagar";
  prazo_banco: "mes" | "6m" | "12m";
  perc_extra_util: number;
  perc_extra_repouso: number;
  norma_coletiva_8h24: boolean;
  regime_compensatorio_cct: boolean;
  regra_8h24_stf: boolean;
  divisor_convencao: number | null;
  /** Primeiro dia apurado (preenchido na primeira batida da empresa). */
  inicio_apuracao: string | null;
  /** Reflexo das extras no DSR: 1/6 (Portaria 2.041) ou dias úteis × domingos e feriados. */
  calculo_dsr: "portaria" | "dias_uteis";
};

export const REGRAS_PADRAO: RegrasEmpresa = {
  atividade: "comercio",
  tolerancia_marcacao_min: 5,
  tolerancia_dia_min: 10,
  destino_saldo: "banco",
  prazo_banco: "6m",
  perc_extra_util: 50,
  perc_extra_repouso: 100,
  norma_coletiva_8h24: false,
  regime_compensatorio_cct: false,
  regra_8h24_stf: false,
  divisor_convencao: null,
  inicio_apuracao: null,
  calculo_dsr: "portaria",
};

export async function carregarRegras(supabase: Sessao["supabase"], empresaId: string): Promise<RegrasEmpresa> {
  const { data } = await supabase.from("regras_empresa").select("*").eq("empresa_id", empresaId).maybeSingle();
  return { ...REGRAS_PADRAO, ...(data ?? {}) } as RegrasEmpresa;
}

export async function carregarJornadas(supabase: Sessao["supabase"], empresaId: string, funcionarioId?: string): Promise<JornadaRegistro[]> {
  let q = supabase
    .from("jornadas_funcionario")
    .select("id, funcionario_id, vigente_desde, tipo, dias, carga_semanal_min, observacao, criado_em")
    .eq("empresa_id", empresaId)
    .order("vigente_desde", { ascending: false })
    .order("criado_em", { ascending: false });
  if (funcionarioId) q = q.eq("funcionario_id", funcionarioId);
  const { data } = await q;
  return (data ?? []) as JornadaRegistro[];
}

/** Feriados no período (nacionais + da empresa, já filtrados pelo RLS). */
export async function carregarFeriados(supabase: Sessao["supabase"], de: string, ate: string): Promise<FeriadoRegistro[]> {
  const { data } = await supabase
    .from("feriados")
    .select("id, data, descricao, tipo, empresa_id, filial_id")
    .gte("data", de)
    .lte("data", ate)
    .order("data");
  return (data ?? []) as (FeriadoRegistro & { id: string })[];
}

/** Atestados/abonos que tocam o período, com a situação atual. */
export async function carregarTratamentos(
  supabase: Sessao["supabase"],
  empresaId: string,
  filtro: { funcionarioId?: string; de: string; ate: string },
): Promise<TratamentoRegistro[]> {
  let q = supabase
    .from("tratamentos_situacao")
    .select("id, funcionario_id, tipo, data_inicio, data_fim, dia_inteiro, minutos, status")
    .eq("empresa_id", empresaId)
    .lte("data_inicio", filtro.ate)
    .gte("data_fim", filtro.de);
  if (filtro.funcionarioId) q = q.eq("funcionario_id", filtro.funcionarioId);
  const { data } = await q;
  return (data ?? []) as TratamentoRegistro[];
}

export type SaldoBanco = { funcionario_id: string; saldo_antigo_min: number; saldo_novo_min: number; saldo_total_min: number; atualizado_em: string | null; a_vencer_30d_min: number };
export type LancamentoBanco = { id: number; data: string; minutos: number; tipo: string; origem: string; regime: string; vence_em: string | null; motivo: string | null; criado_em: string };

/** Saldo acumulado do banco de horas (um funcionário ou a empresa toda). */
export async function carregarSaldos(supabase: Sessao["supabase"], empresaId: string, funcionarioId?: string): Promise<SaldoBanco[]> {
  let q = supabase.from("banco_horas_saldos").select("funcionario_id, saldo_antigo_min, saldo_novo_min, saldo_total_min, atualizado_em, a_vencer_30d_min").eq("empresa_id", empresaId);
  if (funcionarioId) q = q.eq("funcionario_id", funcionarioId);
  const { data } = await q;
  return (data ?? []) as SaldoBanco[];
}

/** Extrato do banco de horas no período (somente leitura; o banco só aceita inserção). */
export async function carregarExtrato(supabase: Sessao["supabase"], funcionarioId: string, de: string, ate: string): Promise<LancamentoBanco[]> {
  const { data } = await supabase
    .from("banco_horas_lancamentos")
    .select("id, data, minutos, tipo, origem, regime, vence_em, motivo, criado_em")
    .eq("funcionario_id", funcionarioId)
    .gte("data", de)
    .lte("data", ate)
    .order("data")
    .order("id");
  return (data ?? []) as LancamentoBanco[];
}

/** Salários (só dono/admin/RH conseguem ler: o RLS devolve vazio para os demais). */
export async function carregarRemuneracoes(supabase: Sessao["supabase"], empresaId: string, funcionarioId?: string) {
  let q = supabase
    .from("funcionarios_remuneracao")
    .select("funcionario_id, vigente_desde, salario_mensal, observacao, criado_em")
    .eq("empresa_id", empresaId)
    .order("vigente_desde", { ascending: false })
    .order("criado_em", { ascending: false });
  if (funcionarioId) q = q.eq("funcionario_id", funcionarioId);
  const { data } = await q;
  return (data ?? []).map((r) => ({ ...r, salario_mensal: Number(r.salario_mensal) })) as {
    funcionario_id: string;
    vigente_desde: string;
    salario_mensal: number;
    observacao: string | null;
    criado_em: string;
  }[];
}
