"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { exigirPerfil } from "@/lib/auth/dal";
import { MES_REGEX } from "@/lib/batidas";
import { gerarDocumentosFechamento } from "@/lib/fechamento/servidor";

export type EstadoFechamento = { erro?: string; sucesso?: string };

function mensagem(e: { code?: string; message: string }, padrao: string) {
  if (e.code === "P0001") return e.message;
  if (e.code === "42501") return "Você não tem permissão para esta ação.";
  return padrao;
}

/** Fecha a competência (recalcula e trava) e gera o PDF + a planilha. */
export async function fecharMes(competencia: string): Promise<EstadoFechamento> {
  const { supabase, empresa } = await exigirPerfil(["dono", "admin", "rh"]);
  if (!MES_REGEX.test(competencia)) return { erro: "Mês inválido." };
  const { data: id, error } = await supabase.rpc("fechar_mes", { p_empresa: empresa.empresa_id, p_competencia: `${competencia}-01` });
  if (error || !id) return { erro: mensagem(error ?? { message: "" }, "Não foi possível fechar o mês.") };
  revalidatePath("/painel/fechamento");
  try {
    const r = await gerarDocumentosFechamento(supabase, empresa.empresa_id, id as string, competencia);
    return { sucesso: `Mês fechado. PDF e planilha gerados (versão ${r.versao}, ${r.funcionarios} funcionário(s)).` };
  } catch (e) {
    return { erro: `O mês foi fechado, mas o PDF não foi gerado: ${(e as Error).message} Use “Gerar PDF de novo”.` };
  }
}

/** Gera uma nova versão do PDF de um mês já fechado (ex.: falha anterior). */
export async function gerarNovamente(fechamentoId: string): Promise<EstadoFechamento> {
  const { supabase, empresa } = await exigirPerfil(["dono", "admin", "rh"]);
  if (!z.uuid().safeParse(fechamentoId).success) return { erro: "Fechamento inválido." };
  const { data: f } = await supabase.from("fechamentos_mensais").select("id, competencia, status").eq("id", fechamentoId).eq("empresa_id", empresa.empresa_id).maybeSingle();
  if (!f) return { erro: "Fechamento não encontrado." };
  if (f.status !== "fechado") return { erro: "O mês precisa estar fechado." };
  try {
    const r = await gerarDocumentosFechamento(supabase, empresa.empresa_id, f.id, (f.competencia as string).slice(0, 7));
    revalidatePath("/painel/fechamento");
    return { sucesso: `PDF e planilha gerados (versão ${r.versao}).` };
  } catch (e) {
    return { erro: (e as Error).message };
  }
}

const esquemaReabrir = z.object({ competencia: z.string().regex(MES_REGEX), motivo: z.string().trim().min(10, "Explique o motivo (mínimo 10 letras).").max(300) });

/** Reabre um mês fechado (só o dono, com motivo). O PDF antigo passa a aparecer como "mês reaberto". */
export async function reabrirMes(competencia: string, motivo: string): Promise<EstadoFechamento> {
  const { supabase, empresa } = await exigirPerfil(["dono"]);
  const v = esquemaReabrir.safeParse({ competencia, motivo });
  if (!v.success) return { erro: v.error.issues[0]?.message ?? "Dados inválidos." };
  const { error } = await supabase.rpc("reabrir_mes", { p_empresa: empresa.empresa_id, p_competencia: `${v.data.competencia}-01`, p_motivo: v.data.motivo });
  if (error) return { erro: mensagem(error, "Não foi possível reabrir o mês.") };
  revalidatePath("/painel/fechamento");
  return { sucesso: "Mês reaberto. Faça as correções e feche de novo para gerar um PDF atualizado." };
}
