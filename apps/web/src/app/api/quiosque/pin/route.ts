import type { NextRequest } from "next/server";
import { z } from "zod";
import { erro, erroDoBanco, json, obterToken, origemValida } from "@/lib/quiosque/servidor";
import { criarClienteAdmin } from "@/lib/supabase/admin";

const esquema = z.object({ pin: z.string().regex(/^\d{6}$/) });

/** Identifica o funcionário pelo PIN (com limite de tentativas por tablet no banco). */
export async function POST(req: NextRequest) {
  if (!origemValida(req)) return erro("Origem inválida.", 403);
  const token = obterToken(req);
  if (!token) return erro("Tablet não conectado.", 401, "nao_pareado");
  const corpo = esquema.safeParse(await req.json().catch(() => null));
  if (!corpo.success) return erro("Digite os 6 números do seu PIN.");

  const { data, error } = await criarClienteAdmin()
    .rpc("quiosque_identificar_pin", { p_token: token, p_pin: corpo.data.pin })
    .maybeSingle<{ id: string; nome: string; foto_cadastro_path: string | null; proxima: string }>();

  if (error) return erroDoBanco(error);
  if (!data) return erro("PIN não encontrado. Confira e tente de novo.", 404);
  return json({ funcionario: { id: data.id, nome: data.nome }, proxima: data.proxima });
}
