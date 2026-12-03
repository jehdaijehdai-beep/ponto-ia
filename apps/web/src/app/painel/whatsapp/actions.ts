"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { exigirPerfil, PODE_GERENCIAR } from "@/lib/auth/dal";
import { origemDoSite } from "@/lib/fechamento/servidor";
import { serverEnv } from "@/lib/env.server";
import { servidorPermitido } from "@/lib/whatsapp/provedor";
import { processarFila, provedorDaEmpresa } from "@/lib/whatsapp/servidor";

export type EstadoWhatsApp = { erro?: string; sucesso?: string; qrcode?: string | null; paircode?: string | null; status?: string; numero?: string | null };

function msg(e: { code?: string; message: string }, padrao: string) {
  if (e.code === "P0001") return e.message;
  if (e.code === "42501") return "Você não tem permissão para esta ação.";
  return padrao;
}

const esquema = z.object({
  servidor: z.string().trim().min(10, "Informe o endereço do servidor UAZAPI.").max(200),
  token: z.string().trim().max(300).optional(),
});

/** Salva servidor e token (o token vai direto para o Vault) e configura o webhook de entregue/lido. */
export async function salvarConfiguracao(_a: EstadoWhatsApp, formData: FormData): Promise<EstadoWhatsApp> {
  const { supabase, empresa } = await exigirPerfil(PODE_GERENCIAR);
  const v = esquema.safeParse(Object.fromEntries(formData));
  if (!v.success) return { erro: v.error.issues[0]?.message ?? "Dados inválidos." };
  const servidor = v.data.servidor.replace(/\/+$/, "");
  if (!servidorPermitido(servidor, serverEnv.WHATSAPP_HOSTS_PERMITIDOS)) return { erro: "Use o endereço do seu servidor UAZAPI (https://<nome>.uazapi.com)." };
  const { error } = await supabase.rpc("salvar_whatsapp_config", { p_empresa: empresa.empresa_id, p_servidor_url: servidor, p_token: v.data.token || null });
  if (error) return { erro: msg(error, "Não foi possível salvar.") };
  revalidatePath("/painel/whatsapp");
  try {
    const p = await provedorDaEmpresa(empresa.empresa_id);
    await p?.provedor.configurarWebhook(`${await origemDoSite()}/api/whatsapp/webhook/${p.webhookSegredo}`);
    return { sucesso: "Configuração salva. Agora toque em “Conectar” e leia o QR Code no celular da empresa." };
  } catch {
    return { sucesso: "Configuração salva, mas o webhook não foi configurado agora (confira o token). Você ainda pode conectar." };
  }
}

/** Pede o QR Code de conexão à UAZAPI. */
export async function conectar(): Promise<EstadoWhatsApp> {
  const { supabase, empresa } = await exigirPerfil(PODE_GERENCIAR);
  try {
    const p = await provedorDaEmpresa(empresa.empresa_id);
    if (!p) return { erro: "Salve o servidor e o token primeiro." };
    const s = await p.provedor.conectar();
    await supabase.rpc("atualizar_whatsapp_status", { p_empresa: empresa.empresa_id, p_status: s.status, p_numero: s.numero });
    return { qrcode: s.qrcode, paircode: s.paircode, status: s.status, numero: s.numero };
  } catch (e) {
    return { erro: (e as Error).message };
  }
}

/** Consulta a situação da conexão (o painel chama a cada poucos segundos enquanto o QR está na tela). */
export async function consultarStatus(): Promise<EstadoWhatsApp> {
  const { supabase, empresa } = await exigirPerfil(PODE_GERENCIAR);
  try {
    const p = await provedorDaEmpresa(empresa.empresa_id);
    if (!p) return { erro: "Salve o servidor e o token primeiro." };
    const s = await p.provedor.status();
    await supabase.rpc("atualizar_whatsapp_status", { p_empresa: empresa.empresa_id, p_status: s.status, p_numero: s.numero });
    if (s.status === "conectado") revalidatePath("/painel/whatsapp");
    return { status: s.status, numero: s.numero, qrcode: s.qrcode, paircode: s.paircode };
  } catch (e) {
    return { erro: (e as Error).message };
  }
}

export async function desconectar(): Promise<EstadoWhatsApp> {
  const { supabase, empresa } = await exigirPerfil(PODE_GERENCIAR);
  try {
    const p = await provedorDaEmpresa(empresa.empresa_id);
    await p?.provedor.desconectar();
  } catch {
    // mesmo sem resposta da UAZAPI, marca como desconectado aqui
  }
  await supabase.rpc("atualizar_whatsapp_status", { p_empresa: empresa.empresa_id, p_status: "desconectado", p_numero: null });
  revalidatePath("/painel/whatsapp");
  return { sucesso: "WhatsApp desconectado. Para voltar, conecte de novo pelo QR Code." };
}

/** Coloca uma mensagem de teste na fila e já dispara o envio (sem esperar o agendador). */
export async function enviarTeste(numero: string): Promise<EstadoWhatsApp> {
  const { supabase, empresa } = await exigirPerfil(PODE_GERENCIAR);
  const { error } = await supabase.rpc("enfileirar_whatsapp_teste", { p_empresa: empresa.empresa_id, p_numero: numero });
  if (error) return { erro: msg(error, "Não foi possível enfileirar o teste.") };
  after(() => processarFila().catch(() => undefined));
  revalidatePath("/painel/whatsapp");
  return { sucesso: "Mensagem de teste enviada para a fila. Acompanhe o status no histórico abaixo." };
}

/** Liga/desliga cada tipo de mensagem automática da empresa. */
export async function salvarOpcoes(_a: EstadoWhatsApp, formData: FormData): Promise<EstadoWhatsApp> {
  const { supabase, empresa } = await exigirPerfil(PODE_GERENCIAR);
  const { error } = await supabase.rpc("salvar_opcoes_whatsapp", {
    p_empresa: empresa.empresa_id,
    p_cartao: formData.get("cartao") === "sim",
    p_lembrete: formData.get("lembrete") === "sim",
    p_aviso: formData.get("aviso") === "sim",
  });
  if (error) return { erro: msg(error, "Não foi possível salvar.") };
  revalidatePath("/painel/whatsapp");
  return { sucesso: "Opções salvas." };
}
