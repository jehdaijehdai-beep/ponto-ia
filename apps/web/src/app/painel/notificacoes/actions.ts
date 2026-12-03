"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { exigirPainel } from "@/lib/auth/dal";
import { enviarTeste, pushConfigurado } from "@/lib/push";
import { criarClienteAdmin } from "@/lib/supabase/admin";

export type EstadoNotificacao = { erro?: string; sucesso?: string };

const esquemaInscricao = z.object({
  endpoint: z.url().startsWith("https://").max(1000),
  keys: z.object({ p256dh: z.string().min(40).max(200), auth: z.string().min(10).max(100) }),
});

/** Guarda a inscrição deste aparelho (navegador) para receber as notificações. */
export async function salvarInscricao(inscricao: unknown, descricao: string): Promise<EstadoNotificacao> {
  const { supabase, empresa, usuarioId } = await exigirPainel();
  if (!pushConfigurado()) return { erro: "Notificações ainda não configuradas no servidor." };
  const dados = esquemaInscricao.safeParse(inscricao);
  if (!dados.success) return { erro: "Este navegador enviou uma inscrição inválida." };

  // Um aparelho pertence a quem está usando agora: remove inscrição antiga do mesmo navegador.
  await criarClienteAdmin()
    .from("inscricoes_push")
    .delete()
    .eq("empresa_id", empresa.empresa_id)
    .eq("endpoint", dados.data.endpoint);

  const { error } = await supabase.from("inscricoes_push").insert({
    usuario_id: usuarioId,
    empresa_id: empresa.empresa_id,
    endpoint: dados.data.endpoint,
    p256dh: dados.data.keys.p256dh,
    auth: dados.data.keys.auth,
    descricao: descricao.slice(0, 120) || null,
  });
  if (error) return { erro: "Não foi possível ativar neste aparelho." };
  revalidatePath("/painel/notificacoes");
  return { sucesso: "Notificações ativadas neste aparelho." };
}

export async function removerInscricao(id: string): Promise<EstadoNotificacao> {
  const { supabase } = await exigirPainel();
  if (!z.uuid().safeParse(id).success) return { erro: "Aparelho inválido." };
  await supabase.from("inscricoes_push").delete().eq("id", id);
  revalidatePath("/painel/notificacoes");
  return { sucesso: "Aparelho removido." };
}

const hora = z
  .string()
  .trim()
  .transform((v) => v || null)
  .refine((v) => v === null || /^\d{2}:\d{2}$/.test(v), "Horário inválido.");

const esquemaPreferencias = z
  .object({
    batidas: z.enum(["sim", "nao"]),
    alertas_extra: z.enum(["sim", "nao"]),
    ocultar_nome: z.enum(["sim", "nao"]),
    silencio_inicio: hora,
    silencio_fim: hora,
    whatsapp_numero: z
      .string()
      .trim()
      .optional()
      .transform((v) => {
        const d = (v ?? "").replace(/\D/g, "");
        return d ? (d.length <= 11 ? `55${d}` : d) : null;
      })
      .refine((v) => v === null || /^55[1-9][0-9][0-9]{8,9}$/.test(v), "WhatsApp inválido. Use DDD + número (ex.: 85 99999-9999)."),
    whatsapp_alertas: z.enum(["sim", "nao"]).optional(),
    whatsapp_batidas: z.enum(["sim", "nao"]).optional(),
  })
  .refine((d) => (d.silencio_inicio === null) === (d.silencio_fim === null), "Preencha o início e o fim do horário de silêncio.");

export async function salvarPreferencias(_anterior: EstadoNotificacao, formData: FormData): Promise<EstadoNotificacao> {
  const { supabase, empresa, usuarioId } = await exigirPainel();
  const dados = esquemaPreferencias.safeParse(Object.fromEntries(formData));
  if (!dados.success) return { erro: dados.error.issues[0]?.message ?? "Dados inválidos." };

  const { error } = await supabase.from("preferencias_notificacao").upsert({
    usuario_id: usuarioId,
    empresa_id: empresa.empresa_id,
    batidas: dados.data.batidas === "sim",
    alertas_extra: dados.data.alertas_extra === "sim",
    ocultar_nome: dados.data.ocultar_nome === "sim",
    silencio_inicio: dados.data.silencio_inicio,
    silencio_fim: dados.data.silencio_fim,
    whatsapp_numero: dados.data.whatsapp_numero,
    whatsapp_alertas: dados.data.whatsapp_alertas !== "nao",
    whatsapp_batidas: dados.data.whatsapp_batidas === "sim",
  });
  if (error) return { erro: "Não foi possível salvar." };
  revalidatePath("/painel/notificacoes");
  return { sucesso: "Preferências salvas." };
}

export async function enviarNotificacaoTeste(): Promise<EstadoNotificacao> {
  const { supabase, empresa } = await exigirPainel();
  const { data } = await supabase
    .from("inscricoes_push")
    .select("id, endpoint, p256dh, auth")
    .eq("empresa_id", empresa.empresa_id);
  const lista = (data ?? []).map((i) => ({ inscricao_id: i.id, endpoint: i.endpoint, p256dh: i.p256dh, auth: i.auth }));
  if (!lista.length) return { erro: "Ative as notificações em pelo menos um aparelho." };
  const enviados = await enviarTeste(lista);
  revalidatePath("/painel/notificacoes");
  return enviados
    ? { sucesso: `Notificação de teste enviada para ${enviados} aparelho(s).` }
    : { erro: "Não foi possível enviar. Remova o aparelho e ative de novo." };
}
