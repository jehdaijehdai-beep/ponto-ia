import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { caminhoInterno } from "@/lib/url";
import { criarClienteServidor } from "@/lib/supabase/server";

const TIPOS_PERMITIDOS: EmailOtpType[] = ["recovery", "invite", "email", "email_change"];

/**
 * Destino dos links enviados por e-mail (redefinir senha, convite).
 * Aceita o fluxo PKCE (?code=) e o de token (?token_hash=&type=).
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const proximo = caminhoInterno(searchParams.get("next"), "/painel");
  const supabase = await criarClienteServidor();

  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const tipo = searchParams.get("type") as EmailOtpType | null;

  let ok = false;
  if (code) {
    ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
  } else if (tokenHash && tipo && TIPOS_PERMITIDOS.includes(tipo)) {
    ok = !(await supabase.auth.verifyOtp({ type: tipo, token_hash: tokenHash })).error;
  }

  const destino = new URL(ok ? proximo : "/login?msg=link-invalido", request.nextUrl.origin);
  return NextResponse.redirect(destino);
}
