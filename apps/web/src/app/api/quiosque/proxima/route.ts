import type { NextRequest } from "next/server";
import { z } from "zod";
import { erro, erroDoBanco, json, obterToken, origemValida } from "@/lib/quiosque/servidor";
import { criarClienteAdmin } from "@/lib/supabase/admin";

const esquema = z.object({ funcionario: z.uuid() });

/** Próxima marcação esperada (só uma sugestão) e se o funcionário tem biometria facial cadastrada. */
export async function POST(req: NextRequest) {
  if (!origemValida(req)) return erro("Origem inválida.", 403);
  const token = obterToken(req);
  if (!token) return erro("Tablet não conectado.", 401, "nao_pareado");
  const corpo = esquema.safeParse(await req.json().catch(() => null));
  if (!corpo.success) return erro("Funcionário inválido.");

  const admin = criarClienteAdmin();
  const args = { p_token: token, p_funcionario: corpo.data.funcionario };
  const [{ data, error }, bio] = await Promise.all([admin.rpc("quiosque_proxima", args), admin.rpc("quiosque_tem_biometria", args)]);
  if (error) return erroDoBanco(error);
  return json({ proxima: data ?? "entrada", biometria: bio.data === true });
}
