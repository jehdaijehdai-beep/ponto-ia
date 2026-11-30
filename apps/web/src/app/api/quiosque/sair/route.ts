import type { NextRequest } from "next/server";
import { COOKIE_QUIOSQUE, erro, json, origemValida } from "@/lib/quiosque/servidor";

/** Desconecta este navegador (o tablet também pode ser revogado no painel). */
export async function POST(req: NextRequest) {
  if (!origemValida(req)) return erro("Origem inválida.", 403);
  const resposta = json({ ok: true });
  resposta.cookies.delete(COOKIE_QUIOSQUE);
  return resposta;
}
