"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { exigirPerfil, OPERAM } from "@/lib/auth/dal";

export type EstadoEscala = { erro?: string };

/** Marca ou desmarca a folga de um funcionário em um dia (o banco confere filial, perfil e mês fechado). */
export async function alternarFolga(funcionario: string, data: string): Promise<EstadoEscala> {
  const { supabase, empresa, usuarioId } = await exigirPerfil(OPERAM);
  if (!z.uuid().safeParse(funcionario).success || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return { erro: "Dados inválidos." };
  const { data: existente } = await supabase.from("escala_folgas").select("id").eq("funcionario_id", funcionario).eq("data", data).maybeSingle();
  const { error } = existente
    ? await supabase.from("escala_folgas").delete().eq("id", existente.id)
    : await supabase.from("escala_folgas").insert({ empresa_id: empresa.empresa_id, funcionario_id: funcionario, data, criado_por: usuarioId });
  if (error) return { erro: error.code === "P0001" ? error.message : error.code === "42501" ? "Você não pode alterar a escala deste funcionário." : "Não foi possível salvar." };
  revalidatePath("/painel/escala");
  revalidatePath(`/painel/batidas/funcionario/${funcionario}`);
  return {};
}
