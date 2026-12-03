import "server-only";
import { serverEnv } from "@/lib/env.server";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { servidorPermitido, Uazapi, type ProvedorWhatsApp } from "./provedor";

/**
 * Provedor da empresa com o token lido do Vault (função exclusiva do service_role:
 * o token nunca passa pelo navegador nem por consultas do usuário).
 */
export async function provedorDaEmpresa(empresaId: string): Promise<{ provedor: ProvedorWhatsApp; webhookSegredo: string } | null> {
  const { data } = await criarClienteAdmin().rpc("whatsapp_credenciais", { p_empresa: empresaId }).maybeSingle<{ servidor_url: string; token: string; webhook_segredo: string }>();
  if (!data) return null;
  if (!servidorPermitido(data.servidor_url, serverEnv.WHATSAPP_HOSTS_PERMITIDOS)) throw new Error("Servidor de WhatsApp não permitido.");
  return { provedor: new Uazapi(data.servidor_url, data.token), webhookSegredo: data.webhook_segredo };
}

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Envia o que está vencido na fila (respeitando o limite por minuto de cada empresa, controlado no banco).
 * Entre uma mensagem e outra da mesma empresa espera ~1,5 s para não parecer disparo em massa.
 */
export async function processarFila(): Promise<{ enviadas: number; falhas: number }> {
  const admin = criarClienteAdmin();
  const { data: lote } = await admin.rpc("whatsapp_reservar_lote", { p_max: 30 });
  const linhas = (lote ?? []) as { id: number; empresa_id: string; destino: string; texto: string }[];
  let enviadas = 0;
  let falhas = 0;
  for (const empresa of new Set(linhas.map((l) => l.empresa_id))) {
    let p: Awaited<ReturnType<typeof provedorDaEmpresa>> = null;
    try {
      p = await provedorDaEmpresa(empresa);
    } catch {
      p = null;
    }
    const daEmpresa = linhas.filter((l) => l.empresa_id === empresa);
    for (const [k, m] of daEmpresa.entries()) {
      if (k > 0) await espera(1500);
      const r = p ? await p.provedor.enviarTexto(m.destino, m.texto) : ({ ok: false, erro: "WhatsApp não configurado", definitivo: true } as const);
      if (r.ok) enviadas++;
      else falhas++;
      await admin.rpc("whatsapp_resultado", { p_id: m.id, p_ok: r.ok, p_provedor_id: r.ok ? r.id : null, p_erro: r.ok ? null : r.erro, p_definitivo: r.ok ? false : r.definitivo });
    }
  }
  return { enviadas, falhas };
}
