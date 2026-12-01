import type { NextRequest } from "next/server";
import { z } from "zod";
import { erro, erroDoBanco, json, obterToken, origemValida } from "@/lib/quiosque/servidor";
import { criarClienteAdmin } from "@/lib/supabase/admin";

const esquema = z.object({ funcionario: z.uuid() });

/**
 * Foto de cadastro para a tela "Confirme sua identidade".
 * Só para funcionário da mesma empresa do tablet, com consentimento ativo.
 * Link válido por 60 segundos.
 */
export async function POST(req: NextRequest) {
  if (!origemValida(req)) return erro("Origem inválida.", 403);
  const token = obterToken(req);
  if (!token) return erro("Tablet não conectado.", 401, "nao_pareado");
  const corpo = esquema.safeParse(await req.json().catch(() => null));
  if (!corpo.success) return erro("Funcionário inválido.");

  const admin = criarClienteAdmin();
  const { data: caminho, error } = await admin.rpc("quiosque_foto_cadastro", { p_token: token, p_funcionario: corpo.data.funcionario });
  if (error) return erroDoBanco(error);
  if (!caminho) return json({ url: null });

  const { data } = await admin.storage.from("fotos-cadastro").createSignedUrl(caminho as string, 60);
  return json({ url: data?.signedUrl ?? null });
}
