"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { exigirPerfil, PODE_GERENCIAR } from "@/lib/auth/dal";

export type EstadoTablet = { erro?: string; codigo?: string; expiraEm?: string };

const esquema = z.object({
  filial: z.uuid("Escolha a filial."),
  nome: z.string().trim().min(2, "Dê um nome ao tablet (ex.: Entrada principal).").max(60),
});

export async function gerarCodigo(_anterior: EstadoTablet, formData: FormData): Promise<EstadoTablet> {
  const { supabase, empresa } = await exigirPerfil(PODE_GERENCIAR);
  const dados = esquema.safeParse({ filial: formData.get("filial"), nome: formData.get("nome") });
  if (!dados.success) return { erro: dados.error.issues[0]?.message ?? "Dados inválidos." };

  const { data, error } = await supabase
    .rpc("gerar_codigo_pareamento", { p_empresa: empresa.empresa_id, p_filial: dados.data.filial, p_nome: dados.data.nome })
    .single<{ codigo: string; expira_em: string }>();
  if (error || !data) {
    return { erro: error?.code === "P0001" ? error.message : "Não foi possível gerar o código." };
  }
  return { codigo: data.codigo, expiraEm: data.expira_em };
}

export async function revogarTablet(formData: FormData) {
  const { supabase } = await exigirPerfil(PODE_GERENCIAR);
  const id = z.uuid().safeParse(formData.get("dispositivo"));
  if (!id.success) return;
  await supabase.rpc("revogar_dispositivo", { p_dispositivo: id.data });
  revalidatePath("/painel/tablets");
}
