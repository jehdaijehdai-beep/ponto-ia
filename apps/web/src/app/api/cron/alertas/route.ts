import { after, NextResponse } from "next/server";
import { notificarAlertasExtra } from "@/lib/push";
import { enfileirarAlertasExtraWhatsapp } from "@/lib/whatsapp/mensagens";
import { processarFila } from "@/lib/whatsapp/servidor";
import { criarClienteAdmin } from "@/lib/supabase/admin";

/**
 * Chamado pelo agendador do banco (pg_cron + pg_net) quando há aviso de limite de
 * hora extra pendente. Só aceita o token guardado no Vault do banco; não recebe
 * dados de fora: os alertas vêm do próprio banco.
 */
export async function POST(req: Request) {
  const token = req.headers.get("x-ponto-cron") ?? "";
  if (!/^[0-9a-f]{64}$/.test(token)) return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  const admin = criarClienteAdmin();
  const { data: valido } = await admin.rpc("cron_token_valido", { p_token: token });
  if (valido !== true) return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  // WhatsApp primeiro (o envio por push marca o alerta como enviado), depois o push de sempre.
  await enfileirarAlertasExtraWhatsapp();
  const enviados = await notificarAlertasExtra();
  after(() => processarFila().catch(() => undefined));
  return NextResponse.json({ enviados }, { headers: { "Cache-Control": "no-store" } });
}
