"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { exigirPainel, exigirPerfil } from "@/lib/auth/dal";
import { detectarTipoImagem } from "@/lib/imagem";

export type EstadoTratamento = { erro?: string; sucesso?: string };

const data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe as datas.");
const esquema = z
  .object({
    funcionario: z.uuid("Escolha o funcionário."),
    tipo: z.enum(["atestado", "declaracao", "abono", "licenca", "folga_banco"], "Escolha o tipo."),
    inicio: data,
    fim: data,
    duracao: z.enum(["dia", "horas"]),
    horas: z.string().optional(),
    motivo: z.string().trim().max(300, "Observação muito longa (máx. 300 letras).").optional(),
  })
  .refine((d) => d.fim >= d.inicio, { message: "A data final não pode ser antes da inicial.", path: ["fim"] });

const MAX_ANEXO = 2 * 1024 * 1024;

/** Detecta PDF pelos primeiros bytes ("%PDF-"). */
function ehPdf(b: Uint8Array) {
  return b.length > 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d;
}

function mensagem(e: { code?: string; message: string }, padrao: string) {
  if (e.code === "42501") return "Você não tem permissão para esta ação.";
  if (e.code === "P0001") return e.message;
  if (e.code === "23514") return "Confira o período e as horas informadas.";
  return padrao;
}

export async function lancarTratamento(_anterior: EstadoTratamento, formData: FormData): Promise<EstadoTratamento> {
  const { supabase, empresa } = await exigirPerfil(["dono", "admin", "rh", "gestor"]);
  const v = esquema.safeParse(Object.fromEntries([...formData.entries()].filter(([, x]) => typeof x === "string")));
  if (!v.success) return { erro: v.error.issues[0]?.message ?? "Dados inválidos." };
  const d = v.data;

  let minutos: number | null = null;
  if (d.duracao === "horas") {
    const m = /^(\d{1,2}):([0-5]\d)$/.exec(d.horas ?? "");
    minutos = m ? Number(m[1]) * 60 + Number(m[2]) : 0;
    if (!minutos || minutos > 1440) return { erro: "Informe quantas horas (ex.: 02:00)." };
    if (d.fim !== d.inicio) return { erro: "Lançamento em horas vale para um dia só. Para vários dias, use “Dia inteiro”." };
  }

  // Anexo opcional: foto (JPG/PNG/WEBP) ou PDF, até 2 MB. O tipo é conferido pelos bytes, não pelo nome.
  let caminho: string | null = null;
  const arquivo = formData.get("anexo");
  if (arquivo && typeof arquivo !== "string" && arquivo.size > 0) {
    if (arquivo.size > MAX_ANEXO) return { erro: "Arquivo muito grande (máximo 2 MB)." };
    const bytes = new Uint8Array(await arquivo.arrayBuffer());
    const img = detectarTipoImagem(bytes);
    const tipo = img ?? (ehPdf(bytes) ? { ext: "pdf", contentType: "application/pdf" } : null);
    if (!tipo) return { erro: "Formato não aceito. Envie foto (JPG, PNG) ou PDF." };
    caminho = `${empresa.empresa_id}/${d.funcionario}/${randomUUID()}.${tipo.ext}`;
    const { error } = await supabase.storage.from("anexos-tratamentos").upload(caminho, bytes, { contentType: tipo.contentType, upsert: false });
    if (error) return { erro: "Não foi possível enviar o anexo." };
  }

  const { error } = await supabase.rpc("registrar_tratamento", {
    p_funcionario: d.funcionario,
    p_tipo: d.tipo,
    p_inicio: d.inicio,
    p_fim: d.fim,
    p_dia_inteiro: d.duracao === "dia",
    p_minutos: minutos,
    p_motivo: d.motivo || null,
    p_anexo_path: caminho,
  });
  if (error) {
    if (caminho) await supabase.storage.from("anexos-tratamentos").remove([caminho]);
    return { erro: mensagem(error, "Não foi possível lançar.") };
  }

  revalidatePath("/painel/atestados");
  revalidatePath(`/painel/batidas/funcionario/${d.funcionario}`);
  const aprova = ["dono", "admin", "rh"].includes(empresa.perfil);
  return { sucesso: aprova ? "Lançamento salvo e aprovado. Já entra no cálculo das horas." : "Lançamento enviado. Fica aguardando aprovação do RH ou do dono." };
}

const esquemaDecisao = z.object({
  id: z.uuid(),
  status: z.enum(["aprovado", "recusado", "cancelado"]),
  comentario: z.string().trim().max(300).optional(),
});

export async function decidirTratamento(id: string, status: "aprovado" | "recusado" | "cancelado", comentario?: string): Promise<EstadoTratamento> {
  const { supabase } = await exigirPainel();
  const v = esquemaDecisao.safeParse({ id, status, comentario });
  if (!v.success) return { erro: "Dados inválidos." };
  const { error } = await supabase.rpc("decidir_tratamento", { p_tratamento: v.data.id, p_status: v.data.status, p_comentario: v.data.comentario || null });
  if (error) return { erro: mensagem(error, "Não foi possível salvar a decisão.") };
  revalidatePath("/painel/atestados");
  revalidatePath("/painel/batidas", "layout");
  return { sucesso: status === "aprovado" ? "Aprovado." : status === "recusado" ? "Recusado." : "Cancelado." };
}
