import "server-only";
import type { Sessao } from "@/lib/auth/dal";
import type { JornadaRegistro } from "./jornada";

export type RegrasEmpresa = {
  atividade: "comercio" | "outras";
  tolerancia_marcacao_min: number;
  tolerancia_dia_min: number;
  destino_saldo: "banco" | "pagar" | "misto";
  prazo_banco: "mes" | "6m" | "12m";
  perc_extra_util: number;
  perc_extra_repouso: number;
  norma_coletiva_8h24: boolean;
  regime_compensatorio_cct: boolean;
  regra_8h24_stf: boolean;
  divisor_convencao: number | null;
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
