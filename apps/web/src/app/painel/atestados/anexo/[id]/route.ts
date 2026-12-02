import { NextResponse } from "next/server";
import { exigirPainel } from "@/lib/auth/dal";

/**
 * Abre o anexo de um atestado/abono (dado de saúde): confere a permissão pelo
 * banco (só dono/admin/RH leem o bucket), registra o acesso (LGPD) e redireciona
 * para um link temporário de 60 segundos.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Não encontrado.", { status: 404 });
  const { supabase, empresa, usuarioId } = await exigirPainel();
  if (!["dono", "admin", "rh"].includes(empresa.perfil)) return new NextResponse("Sem permissão.", { status: 403 });

  const { data: t } = await supabase
    .from("tratamentos")
    .select("id, anexo_path")
    .eq("id", id)
    .eq("empresa_id", empresa.empresa_id)
    .maybeSingle<{ id: string; anexo_path: string | null }>();
  if (!t?.anexo_path) return new NextResponse("Não encontrado.", { status: 404 });

  const { data } = await supabase.storage.from("anexos-tratamentos").createSignedUrl(t.anexo_path, 60);
  if (!data?.signedUrl) return new NextResponse("Sem permissão.", { status: 403 });

  await supabase.from("log_acesso_dados").insert({
    empresa_id: empresa.empresa_id,
    usuario_id: usuarioId,
    entidade: "tratamentos.anexo",
    entidade_id: t.id,
    motivo: "Conferência de atestado/abono no painel",
  });
  return NextResponse.redirect(data.signedUrl, { status: 303, headers: { "Cache-Control": "no-store" } });
}
