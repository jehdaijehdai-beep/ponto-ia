import type { NextRequest } from "next/server";
import { z } from "zod";
import { erro, erroDoBanco, json, obterToken, origemValida } from "@/lib/quiosque/servidor";
import { criarClienteAdmin } from "@/lib/supabase/admin";

const pontuacao = z.number().min(0).max(1).nullable().optional();
const esquema = z.object({
  funcionario: z.uuid(),
  // Vetor do rosto lido agora no tablet (a comparação com o cadastrado é feita no banco).
  vetor: z.array(z.number().finite().min(-10).max(10)).length(1024).nullable(),
  vivo: z.boolean(),
  real: pontuacao,
  vida: pontuacao,
});

/** Confere o rosto do funcionário com a biometria cadastrada. Nunca impede a batida. */
export async function POST(req: NextRequest) {
  if (!origemValida(req)) return erro("Origem inválida.", 403);
  const token = obterToken(req);
  if (!token) return erro("Tablet não conectado.", 401, "nao_pareado");
  const corpo = esquema.safeParse(await req.json().catch(() => null));
  if (!corpo.success) return erro("Leitura do rosto inválida.");

  const { data, error } = await criarClienteAdmin().rpc("quiosque_verificar_rosto", {
    p_token: token,
    p_funcionario: corpo.data.funcionario,
    p_vetor: corpo.data.vetor,
    p_vivo: corpo.data.vivo,
    p_real: corpo.data.real ?? null,
    p_vida: corpo.data.vida ?? null,
  });
  if (error) return erroDoBanco(error);
  return json(data);
}
