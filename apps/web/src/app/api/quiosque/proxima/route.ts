import type { NextRequest } from "next/server";
import { z } from "zod";
import { erro, erroDoBanco, json, obterToken, origemValida } from "@/lib/quiosque/servidor";
import { criarClienteAdmin } from "@/lib/supabase/admin";

const esquema = z.object({ funcionario: z.uuid() });

/** Próxima marcação esperada (só uma sugestão: o funcionário pode escolher outra). */
export async function POST(req: NextRequest) {
  if (!origemValida(req)) return erro("Origem inválida.", 403);
  const token = obterToken(req);
  if (!token) return erro("Tablet não conectado.", 401, "nao_pareado");
  const corpo = esquema.safeParse(await req.json().catch(() => null));
  if (!corpo.success) return erro("Funcionário inválido.");

  const { data, error } = await criarClienteAdmin().rpc("quiosque_proxima", {
    p_token: token,
    p_funcionario: corpo.data.funcionario,
  });
  if (error) return erroDoBanco(error);
  return json({ proxima: data ?? "entrada" });
}
