"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { instanteNoFuso } from "@/lib/ajustes";
import { exigirPerfil } from "@/lib/auth/dal";

export type EstadoAjuste = { erro?: string; sucesso?: string };

const esquema = z.discriminatedUnion("tipo", [
  z.object({
    tipo: z.literal("incluir"),
    funcionario: z.uuid(),
    dia: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Informe o horário da batida."),
    tipo_marcacao: z.enum(["entrada", "saida_almoco", "volta_almoco", "saida"], { error: "Escolha o tipo da batida." }),
    motivo: z.string().trim().min(10, "Explique o motivo (mínimo de 10 letras).").max(300, "Motivo muito longo."),
  }),
  z.object({
    tipo: z.literal("desconsiderar"),
    funcionario: z.uuid(),
    marcacao: z.uuid({ error: "Escolha a batida errada." }),
    motivo: z.string().trim().min(10, "Explique o motivo (mínimo de 10 letras).").max(300, "Motivo muito longo."),
  }),
]);

function mensagem(error: { code?: string; message: string }) {
  return error.code === "P0001" ? error.message : error.code === "42501" ? "Você não tem permissão para corrigir esta batida." : "Não foi possível salvar a correção.";
}

/** Inclui a batida esquecida ou desconsidera a errada. Dono/admin/RH: já aprovada. Gestor: fica pendente. */
export async function ajustarBatida(_anterior: EstadoAjuste, formData: FormData): Promise<EstadoAjuste> {
  const { supabase, empresa } = await exigirPerfil(["dono", "admin", "rh", "gestor"]);
  const v = esquema.safeParse(Object.fromEntries(formData));
  if (!v.success) return { erro: v.error.issues[0]?.message ?? "Confira os campos." };
  const d = v.data;
  let dataHora: string | null = null;
  if (d.tipo === "incluir") {
    const { data: f } = await supabase.from("funcionarios").select("filiais(fuso)").eq("id", d.funcionario).eq("empresa_id", empresa.empresa_id).maybeSingle<{ filiais: { fuso: string } | null }>();
    if (!f?.filiais) return { erro: "Funcionário não encontrado." };
    dataHora = instanteNoFuso(d.dia, d.hora, f.filiais.fuso);
  }
  const { error } = await supabase.rpc("ajustar_marcacao", {
    p_funcionario: d.funcionario,
    p_tipo: d.tipo,
    p_marcacao: d.tipo === "desconsiderar" ? d.marcacao : null,
    p_data_hora: dataHora,
    p_tipo_marcacao: d.tipo === "incluir" ? d.tipo_marcacao : null,
    p_motivo: d.motivo,
  });
  if (error) return { erro: mensagem(error) };
  revalidatePath("/painel", "layout");
  revalidatePath("/meu-ponto", "layout");
  const aprovada = ["dono", "admin", "rh"].includes(empresa.perfil);
  return {
    sucesso: aprovada
      ? d.tipo === "incluir"
        ? "Batida incluída. O dia já foi recalculado."
        : "Batida desconsiderada. O dia já foi recalculado."
      : "Correção enviada. Fica valendo depois que o RH aprovar.",
  };
}

/** Aprovar, recusar (com motivo) ou cancelar uma correção. Só dono/admin/RH. */
export async function decidirAjuste(ajuste: string, status: "aprovado" | "recusado" | "cancelado", comentario?: string): Promise<EstadoAjuste> {
  const { supabase } = await exigirPerfil(["dono", "admin", "rh"]);
  if (!z.uuid().safeParse(ajuste).success || !["aprovado", "recusado", "cancelado"].includes(status)) return { erro: "Dados inválidos." };
  const { error } = await supabase.rpc("decidir_ajuste", { p_ajuste: ajuste, p_status: status, p_comentario: comentario?.slice(0, 300) ?? null });
  if (error) return { erro: mensagem(error) };
  revalidatePath("/painel", "layout");
  revalidatePath("/meu-ponto", "layout");
  return { sucesso: status === "aprovado" ? "Correção aprovada. O dia foi recalculado." : status === "recusado" ? "Correção recusada." : "Correção cancelada. O dia voltou ao original." };
}
