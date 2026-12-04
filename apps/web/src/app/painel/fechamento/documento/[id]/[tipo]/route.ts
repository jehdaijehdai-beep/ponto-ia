import { NextResponse } from "next/server";
import { exigirPerfil, VEEM_RELATORIOS } from "@/lib/auth/dal";

/** Baixa o PDF ou a planilha de um fechamento: confere o acesso, registra (LGPD) e redireciona para um link de 60 s. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; tipo: string }> }) {
  const { id, tipo } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id) || (tipo !== "pdf" && tipo !== "csv")) return new NextResponse("Não encontrado.", { status: 404 });
  const { supabase, empresa, usuarioId } = await exigirPerfil(VEEM_RELATORIOS, { permitirSuspensa: true });
  const { data: d } = await supabase
    .from("fechamentos_documentos")
    .select("id, versao, pdf_path, csv_path, fechamentos_mensais(competencia)")
    .eq("id", id)
    .eq("empresa_id", empresa.empresa_id)
    .maybeSingle<{ id: string; versao: number; pdf_path: string; csv_path: string | null; fechamentos_mensais: { competencia: string } | null }>();
  const caminho = tipo === "pdf" ? d?.pdf_path : d?.csv_path;
  if (!d || !caminho) return new NextResponse("Não encontrado.", { status: 404 });

  const nome = `fechamento-${d.fechamentos_mensais?.competencia.slice(0, 7) ?? "mes"}-v${d.versao}.${tipo}`;
  const { data } = await supabase.storage.from("fechamentos").createSignedUrl(caminho, 60, { download: nome });
  if (!data?.signedUrl) return new NextResponse("Sem permissão.", { status: 403 });
  await supabase.from("log_acesso_dados").insert({
    empresa_id: empresa.empresa_id,
    usuario_id: usuarioId,
    entidade: `fechamentos_documentos.${tipo}`,
    entidade_id: d.id,
    motivo: "Download do fechamento mensal",
  });
  return NextResponse.redirect(data.signedUrl, { status: 303, headers: { "Cache-Control": "no-store" } });
}
