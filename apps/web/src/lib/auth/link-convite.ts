import "server-only";
import type { criarClienteAdmin } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof criarClienteAdmin>;

/** Link de entrada no mesmo formato do e-mail de convite (passa por /auth/confirm e pelo botão Continuar). */
export function linkDeEntrada(origem: string, tokenHash: string, tipo: "invite" | "recovery"): string {
  const u = new URL("/auth/confirm", origem);
  u.searchParams.set("token_hash", tokenHash);
  u.searchParams.set("type", tipo);
  u.searchParams.set("next", "/redefinir-senha");
  return u.toString();
}

/**
 * Cria o convite sem mandar e-mail e devolve o link (vale 24 horas, uso único).
 * Se a conta já foi criada antes (e-mail que não saiu), devolve o link para definir a senha.
 * Só com a chave secreta (servidor): use apenas para quem a própria pessoa está convidando.
 */
export async function gerarLinkConvite(admin: Admin, email: string, nome: string, origem: string) {
  const redirectTo = `${origem}/redefinir-senha`;
  const convite = await admin.auth.admin.generateLink({ type: "invite", email, options: { data: { nome }, redirectTo } });
  if (!convite.error && convite.data.user) {
    return { usuarioId: convite.data.user.id, contaNova: true, link: linkDeEntrada(origem, convite.data.properties.hashed_token, "invite") };
  }
  const senha = await admin.auth.admin.generateLink({ type: "recovery", email, options: { redirectTo } });
  if (!senha.error && senha.data.user) {
    return { usuarioId: senha.data.user.id, contaNova: false, link: linkDeEntrada(origem, senha.data.properties.hashed_token, "recovery") };
  }
  return null;
}
