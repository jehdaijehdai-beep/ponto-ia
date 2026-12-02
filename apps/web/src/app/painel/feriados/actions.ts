"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { exigirPerfil } from "@/lib/auth/dal";

export type EstadoFeriado = { erro?: string; sucesso?: string };

const GERE = ["dono", "admin", "rh"] as const;

const esquema = z.object({
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data."),
  descricao: z.string().trim().min(2, "Informe o nome do feriado.").max(80, "Nome muito longo."),
  filial: z.union([z.literal(""), z.uuid()]),
});

function mensagem(e: { code?: string }, padrao: string) {
  if (e.code === "23505") return "Já existe um feriado nesta data para esta abrangência.";
  if (e.code === "42501") return "Você não tem permissão para esta ação.";
  if (e.code === "23503") return "Filial inválida.";
  return padrao;
}

export async function criarFeriado(_anterior: EstadoFeriado, formData: FormData): Promise<EstadoFeriado> {
  const { supabase, empresa } = await exigirPerfil([...GERE]);
  const v = esquema.safeParse(Object.fromEntries(formData));
  if (!v.success) return { erro: v.error.issues[0]?.message ?? "Dados inválidos." };
  const { error } = await supabase.from("feriados").insert({
    empresa_id: empresa.empresa_id,
    filial_id: v.data.filial || null,
    data: v.data.data,
    descricao: v.data.descricao,
  });
  if (error) return { erro: mensagem(error, "Não foi possível cadastrar o feriado.") };
  revalidatePath("/painel/feriados");
  return { sucesso: `Feriado "${v.data.descricao}" cadastrado.` };
}

/** Adota um ponto facultativo nacional (ex.: Corpus Christi) como feriado na empresa toda. */
export async function adotarFacultativo(feriadoNacionalId: string): Promise<EstadoFeriado> {
  const { supabase, empresa } = await exigirPerfil([...GERE]);
  if (!z.uuid().safeParse(feriadoNacionalId).success) return { erro: "Feriado inválido." };
  const { data: f } = await supabase
    .from("feriados")
    .select("data, descricao")
    .eq("id", feriadoNacionalId)
    .is("empresa_id", null)
    .eq("tipo", "facultativo")
    .maybeSingle();
  if (!f) return { erro: "Feriado não encontrado." };
  const { error } = await supabase.from("feriados").insert({ empresa_id: empresa.empresa_id, data: f.data, descricao: f.descricao });
  if (error) return { erro: mensagem(error, "Não foi possível adotar o feriado.") };
  revalidatePath("/painel/feriados");
  return { sucesso: `${f.descricao} passa a ser feriado na empresa.` };
}

export async function removerFeriado(id: string): Promise<EstadoFeriado> {
  const { supabase, empresa } = await exigirPerfil([...GERE]);
  if (!z.uuid().safeParse(id).success) return { erro: "Feriado inválido." };
  const { data, error } = await supabase.from("feriados").delete().eq("id", id).eq("empresa_id", empresa.empresa_id).select("id");
  if (error) return { erro: mensagem(error, "Não foi possível remover.") };
  if (!data?.length) return { erro: "Feriado não encontrado." };
  revalidatePath("/painel/feriados");
  return { sucesso: "Feriado removido." };
}
