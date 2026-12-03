import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { headers } from "next/headers";
import type { Sessao } from "@/lib/auth/dal";
import { gerarCsvFechamento } from "./csv";
import { carregarDadosFechamento } from "./dados";
import { gerarPdfFechamento } from "./pdf";

/** Endereço público do site a partir do pedido atual (o mesmo que a pessoa está usando). */
export async function origemDoSite(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  return `${local ? "http" : "https"}://${host}`;
}

/**
 * Gera PDF + planilha do mês FECHADO, guarda no armazenamento privado e registra a versão.
 * O código de verificação é aleatório (vai impresso e no QR Code); o SHA-256 prova que o arquivo não mudou.
 */
export async function gerarDocumentosFechamento(supabase: Sessao["supabase"], empresaId: string, fechamentoId: string, competencia: string) {
  const dados = await carregarDadosFechamento(supabase, empresaId, competencia);
  const codigo = randomBytes(16).toString("hex");
  const { data: atual } = await supabase.from("fechamentos_documentos").select("versao").eq("fechamento_id", fechamentoId).order("versao", { ascending: false }).limit(1).maybeSingle();
  const versao = (atual?.versao ?? 0) + 1;
  const pdf = await gerarPdfFechamento(dados, { codigo, urlValidacao: `${await origemDoSite()}/fechamento/${codigo}`, geradoEm: new Date(), versao });
  const csv = gerarCsvFechamento(dados);
  const sha256 = createHash("sha256").update(pdf).digest("hex");

  const base = `${empresaId}/${competencia}/v${versao}-${codigo.slice(0, 8)}`;
  const envioPdf = await supabase.storage.from("fechamentos").upload(`${base}.pdf`, pdf, { contentType: "application/pdf", upsert: false });
  if (envioPdf.error) throw new Error("Não foi possível guardar o PDF.");
  const envioCsv = await supabase.storage.from("fechamentos").upload(`${base}.csv`, new TextEncoder().encode(csv), { contentType: "text/csv", upsert: false });
  if (envioCsv.error) throw new Error("Não foi possível guardar a planilha.");

  const { error } = await supabase.rpc("registrar_documento_fechamento", {
    p_fechamento: fechamentoId,
    p_codigo: codigo,
    p_sha256: sha256,
    p_pdf_path: `${base}.pdf`,
    p_csv_path: `${base}.csv`,
  });
  if (error) throw new Error(error.code === "P0001" ? error.message : "Não foi possível registrar o documento.");
  return { versao, codigo, funcionarios: dados.funcionarios.length };
}
