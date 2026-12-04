"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { exigirPerfil } from "@/lib/auth/dal";
import { diaNoFuso, MES_REGEX, somarDias } from "@/lib/batidas";

/** Recalcula os dias encerrados do mês (apuração + banco de horas). Só dono/admin/RH. */
export async function recalcularMes(funcionario: string, mes: string): Promise<{ erro?: string; sucesso?: string }> {
  const { supabase } = await exigirPerfil(["dono", "admin", "rh"]);
  if (!z.uuid().safeParse(funcionario).success || !MES_REGEX.test(mes)) return { erro: "Dados inválidos." };
  const de = `${mes}-01`;
  const fim = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const ontem = somarDias(diaNoFuso(new Date()), -1);
  const ate = fim < ontem ? fim : ontem;
  if (ate < de) return { sucesso: "Ainda não há dias encerrados neste mês." };
  const { data, error } = await supabase.rpc("reapurar_funcionario", { p_funcionario: funcionario, p_de: de, p_ate: ate });
  if (error) return { erro: error.code === "42501" ? "Você não tem permissão." : "Não foi possível recalcular." };
  revalidatePath(`/painel/batidas/funcionario/${funcionario}`);
  revalidatePath("/painel/banco-horas");
  return { sucesso: `${data ?? 0} dia(s) recalculado(s).` };
}

/** Recalcula a empresa toda: dias encerrados dos últimos 2 meses (meses fechados não mudam). Só dono/admin/RH. */
export async function recalcularEmpresa(): Promise<{ erro?: string; sucesso?: string }> {
  const { supabase, empresa } = await exigirPerfil(["dono", "admin", "rh"]);
  const ate = somarDias(diaNoFuso(new Date()), -1);
  const { data, error } = await supabase.rpc("reapurar_empresa", { p_empresa: empresa.empresa_id, p_de: somarDias(ate, -61), p_ate: ate });
  if (error) return { erro: error.code === "42501" ? "Você não tem permissão." : "Não foi possível recalcular." };
  revalidatePath("/painel", "layout");
  revalidatePath("/meu-ponto", "layout");
  return { sucesso: `Pronto: ${data ?? 0} dia(s) recalculado(s) nos últimos 2 meses.` };
}

export type EstadoLancamento = { erro?: string; sucesso?: string };

const esquemaManual = z.object({
  funcionario: z.uuid(),
  tipo: z.enum(["pagamento", "ajuste"]),
  sinal: z.enum(["mais", "menos"]).optional(),
  regime: z.enum(["ate_15_12_2026", "novo"]),
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data."),
  horas: z.string().regex(/^\d{1,3}:[0-5]\d$/, "Informe as horas no formato 00:00."),
  motivo: z.string().trim().min(5, "Explique o motivo (mínimo 5 letras).").max(300, "Motivo muito longo."),
});

/** Pagamento na folha (baixa o crédito) ou ajuste manual (+/−). Só dono/admin/RH, sempre com motivo. */
export async function lancarManual(_anterior: EstadoLancamento, formData: FormData): Promise<EstadoLancamento> {
  const { supabase } = await exigirPerfil(["dono", "admin", "rh"]);
  const v = esquemaManual.safeParse(Object.fromEntries(formData));
  if (!v.success) return { erro: v.error.issues[0]?.message ?? "Dados inválidos." };
  const [h, m] = v.data.horas.split(":").map(Number);
  let minutos = h * 60 + m;
  if (!minutos) return { erro: "Informe as horas." };
  if (v.data.tipo === "ajuste" && v.data.sinal === "menos") minutos = -minutos;
  const { error } = await supabase.rpc("lancar_banco_horas", {
    p_funcionario: v.data.funcionario,
    p_data: v.data.data,
    p_minutos: minutos,
    p_tipo: v.data.tipo,
    p_regime: v.data.regime,
    p_motivo: v.data.motivo,
  });
  if (error) return { erro: error.code === "P0001" ? error.message : error.code === "42501" ? "Você não tem permissão." : "Não foi possível lançar." };
  revalidatePath(`/painel/banco-horas/${v.data.funcionario}`);
  revalidatePath("/painel/banco-horas");
  return { sucesso: v.data.tipo === "pagamento" ? "Pagamento lançado. As horas saíram do saldo." : "Ajuste lançado." };
}
