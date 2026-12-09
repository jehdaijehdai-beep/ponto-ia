import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { caminhoInterno } from "@/lib/url";
import { criarClienteServidor } from "@/lib/supabase/server";
import { TIPOS_LINK } from "@/app/auth/continuar/tipos";

/**
 * Destino dos links enviados por e-mail ou WhatsApp (redefinir senha, convite).
 * - Fluxo PKCE (?code=): troca direto (só funciona no navegador que pediu).
 * - Fluxo de token (?token_hash=&type=): NÃO usa o link aqui. A prévia do WhatsApp e os
 *   filtros de e-mail abrem o link sozinhos e gastariam o uso único. A pessoa confirma
 *   com um botão em /auth/continuar.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const proximo = caminhoInterno(searchParams.get("next"), "/painel");

  const code = searchParams.get("code");
  if (code) {
    const supabase = await criarClienteServidor();
    const ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
    return NextResponse.redirect(new URL(ok ? proximo : "/login?msg=link-invalido", request.nextUrl.origin));
  }

  const tokenHash = searchParams.get("token_hash");
  const tipo = searchParams.get("type") as EmailOtpType | null;
  if (tokenHash && tipo && TIPOS_LINK.includes(tipo)) {
    const destino = new URL("/auth/continuar", request.nextUrl.origin);
    destino.searchParams.set("token_hash", tokenHash);
    destino.searchParams.set("type", tipo);
    destino.searchParams.set("next", proximo);
    return NextResponse.redirect(destino);
  }
  return NextResponse.redirect(new URL("/login?msg=link-invalido", request.nextUrl.origin));
}
