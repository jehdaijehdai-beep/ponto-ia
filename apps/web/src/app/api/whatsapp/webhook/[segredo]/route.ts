import { NextResponse } from "next/server";
import { criarClienteAdmin } from "@/lib/supabase/admin";

/**
 * Webhook da UAZAPI (evento messages_update): atualiza entregue/lido.
 * A URL tem um segredo aleatório por empresa; nada do corpo é exibido nem confiado além dos IDs e do estado.
 */
export async function POST(req: Request, { params }: { params: Promise<{ segredo: string }> }) {
  const { segredo } = await params;
  if (!/^[0-9a-f]{48}$/.test(segredo)) return new NextResponse(null, { status: 404 });
  const corpo = (await req.json().catch(() => null)) as { EventType?: string; state?: string; event?: { MessageIDs?: unknown } } | null;
  if (corpo?.EventType !== "messages_update") return NextResponse.json({ ok: true });
  const ids = Array.isArray(corpo.event?.MessageIDs) ? corpo.event.MessageIDs.filter((x): x is string => typeof x === "string" && x.length <= 200).slice(0, 50) : [];
  const estado = typeof corpo.state === "string" ? corpo.state.slice(0, 30) : "";
  if (!ids.length || !estado) return NextResponse.json({ ok: true });
  const { data } = await criarClienteAdmin().rpc("whatsapp_webhook_status", { p_segredo: segredo, p_ids: ids, p_estado: estado });
  if (data === -1) return new NextResponse(null, { status: 404 });
  return NextResponse.json({ ok: true });
}
