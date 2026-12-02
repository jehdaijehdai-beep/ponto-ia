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
