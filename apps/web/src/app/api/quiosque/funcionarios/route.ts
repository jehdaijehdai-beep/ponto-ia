import type { NextRequest } from "next/server";
import { erro, erroDoBanco, json, obterToken } from "@/lib/quiosque/servidor";
import { criarClienteAdmin } from "@/lib/supabase/admin";

/** Lista para "Registrar pelo nome": só primeiro nome + inicial, funcionários ativos da filial. */
export async function GET(req: NextRequest) {
  const token = obterToken(req);
  if (!token) return erro("Tablet não conectado.", 401, "nao_pareado");
  const { data, error } = await criarClienteAdmin().rpc("quiosque_funcionarios", { p_token: token });
  if (error) return erroDoBanco(error);
  return json({ funcionarios: data ?? [] });
}
