import "server-only";
import { headers } from "next/headers";

/**
 * Origem pública da requisição (ex.: https://padaria.pontoia.com.br).
 * Links gerados a partir dela passam pela lista de URLs permitidas do Supabase Auth.
 */
export async function obterOrigem(): Promise<string> {
  const h = await headers();
  const proto = h.get("x-forwarded-proto") ?? (process.env.NODE_ENV === "production" ? "https" : "http");
  return `${proto}://${h.get("host")}`;
}
