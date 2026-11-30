import type { NextRequest } from "next/server";
import { z } from "zod";
import { COOKIE_QUIOSQUE, erro, erroDoBanco, ipDe, json, origemValida } from "@/lib/quiosque/servidor";
import { criarClienteAdmin } from "@/lib/supabase/admin";

const esquema = z.object({ codigo: z.string().trim().min(8).max(16) });

/** Conecta o tablet a uma filial usando o código de 8 caracteres gerado no painel. */
export async function POST(req: NextRequest) {
  if (!origemValida(req)) return erro("Origem inválida.", 403);
  const corpo = esquema.safeParse(await req.json().catch(() => null));
  if (!corpo.success) return erro("Digite o código de 8 caracteres.");

  const { data, error } = await criarClienteAdmin()
    .rpc("quiosque_parear", {
      p_codigo: corpo.data.codigo,
      p_ip: ipDe(req) || null,
      p_user_agent: req.headers.get("user-agent")?.slice(0, 300) ?? null,
    })
    .maybeSingle<{ token: string; dispositivo_id: string }>();

  if (error) return erroDoBanco(error);
  if (!data) return erro("Código inválido, expirado ou já usado. Gere um novo no painel.");

  const resposta = json({ ok: true, token: req.headers.get("x-quiosque-app") === "1" ? data.token : undefined });
  resposta.cookies.set(COOKIE_QUIOSQUE, data.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 60 * 60 * 24 * 400,
  });
  return resposta;
}
