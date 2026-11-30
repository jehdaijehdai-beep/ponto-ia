import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { criarClienteAdmin } from "@/lib/supabase/admin";

/**
 * Base da API do quiosque (tablet).
 * O tablet NÃO tem usuário do Supabase: ele se identifica com o token recebido
 * no pareamento. O token chega por cookie httpOnly (quiosque web) ou pelo
 * cabeçalho Authorization: Bearer (futuro app Flutter). Toda validação do token
 * acontece dentro das funções do banco (quiosque_*), que só o servidor executa.
 */

export const COOKIE_QUIOSQUE = "pia_quiosque";
export const TOKEN_REGEX = /^[0-9a-f]{64}$/;

export function obterToken(req: NextRequest): string | null {
  const bearer = req.headers.get("authorization")?.match(/^Bearer\s+([0-9a-f]{64})$/i)?.[1];
  const token = bearer ?? req.cookies.get(COOKIE_QUIOSQUE)?.value ?? null;
  return token && TOKEN_REGEX.test(token) ? token.toLowerCase() : null;
}

/** Bloqueia POST vindo de outro site (CSRF), quando o navegador informa a origem. */
export function origemValida(req: NextRequest): boolean {
  const origem = req.headers.get("origin");
  if (!origem) return true; // apps nativos não enviam Origin
  try {
    return new URL(origem).host === req.headers.get("host");
  } catch {
    return false;
  }
}

export function ipDe(req: NextRequest): string {
  return (req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "").slice(0, 64);
}

export function json(dados: unknown, status = 200) {
  return NextResponse.json(dados, { status, headers: { "Cache-Control": "no-store" } });
}

export function erro(mensagem: string, status = 400, codigo?: string) {
  return json({ erro: mensagem, codigo }, status);
}

/** Mensagens de regra de negócio (P0001) vêm do banco em português; o resto é genérico. */
export function erroDoBanco(e: { code?: string; message: string } | null, padrao = "Não foi possível concluir. Tente novamente.") {
  if (e?.code === "P0001") return erro(e.message, 400);
  if (e?.code === "42501") return erro("Tablet não autorizado.", 401, "nao_pareado");
  return erro(padrao, 500);
}

export type ContextoQuiosque = {
  dispositivo: { id: string; nome: string };
  empresa: { id: string; nome: string };
  filial: { id: string; nome: string; fuso: string };
  marca: { cor: string | null; cor_texto: string | null; logo_path: string | null };
  config: { permitir_registro_por_nome: boolean; exigir_pin_apos_nome: boolean };
};

export async function contextoDoToken(token: string | null): Promise<ContextoQuiosque | null> {
  if (!token) return null;
  const { data, error } = await criarClienteAdmin().rpc("quiosque_contexto", { p_token: token });
  if (error || !data) return null;
  return data as ContextoQuiosque;
}
