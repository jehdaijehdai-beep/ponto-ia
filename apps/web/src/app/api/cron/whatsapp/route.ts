import { NextResponse } from "next/server";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { processarFila } from "@/lib/whatsapp/servidor";

export const maxDuration = 60;

/** Chamado pelo agendador do banco (pg_cron + pg_net) quando há mensagem na fila. Só com o token do Vault. */
export async function POST(req: Request) {
  const token = req.headers.get("x-ponto-cron") ?? "";
  if (!/^[0-9a-f]{64}$/.test(token)) return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  const { data: valido } = await criarClienteAdmin().rpc("cron_token_valido", { p_token: token });
  if (valido !== true) return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  return NextResponse.json(await processarFila(), { headers: { "Cache-Control": "no-store" } });
}
