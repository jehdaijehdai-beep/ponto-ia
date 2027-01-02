"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import QRCode from "qrcode";
import { z } from "zod";
import { exigirPerfil } from "@/lib/auth/dal";
import { origemDoSite } from "@/lib/fechamento/servidor";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { processarFila } from "@/lib/whatsapp/servidor";

/** Portal do funcionário, lado do RH: link de primeiro acesso (ou nova senha) e bloqueio. */

export type EstadoLinkPortal = { erro?: string; sucesso?: string; link?: string; qr?: string; expira?: string };

function mensagemDoBanco(e: { code?: string; message: string } | null, padrao: string) {
  if (e?.code === "P0001") return e.message;
  if (e?.code === "42501") return "Você não tem permissão para esta ação.";
  return padrao;
}

export async function gerarLinkPortal(_anterior: EstadoLinkPortal, formData: FormData): Promise<EstadoLinkPortal> {
  const { supabase, empresa } = await exigirPerfil(["dono", "admin", "rh"]);
  const id = z.uuid().safeParse(formData.get("funcionario"));
  if (!id.success) return { erro: "Funcionário inválido." };
  const porWhatsapp = formData.get("whatsapp") === "sim";

  const { data, error } = await supabase
    .rpc("gerar_convite_portal", { p_funcionario: id.data })
    .single<{ token: string; expira_em: string; convite_id: number }>();
  if (error || !data) return { erro: mensagemDoBanco(error, "Não foi possível gerar o link.") };

  const link = `${await origemDoSite()}/meu-ponto/primeiro-acesso/${data.token}`;
  const expira = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(data.expira_em));
  revalidatePath(`/painel/funcionarios/${id.data}`);

  let sucesso = "Link gerado. Entregue só para o funcionário.";
  if (porWhatsapp) {
    // O número fica só no servidor (o painel nunca lê o WhatsApp do funcionário).
    const admin = criarClienteAdmin();
    const { data: f } = await admin
      .from("funcionarios")
      .select("nome, whatsapp, whatsapp_optin_em")
      .eq("id", id.data)
      .eq("empresa_id", empresa.empresa_id)
      .maybeSingle<{ nome: string; whatsapp: string | null; whatsapp_optin_em: string | null }>();
    if (!f?.whatsapp || !f.whatsapp_optin_em) {
      sucesso = "Link gerado, mas o funcionário não autorizou o WhatsApp: entregue o link ou o QR Code.";
    } else {
      const texto = `🔐 *Acesso ao Meu ponto*\nOlá, ${f.nome.split(" ")[0]}! Crie sua senha para ver suas batidas, folgas e banco de horas:\n${link}\n\nO link vale até ${expira} e só pode ser usado uma vez. Não repasse para ninguém.`;
      const { data: fila } = await admin.rpc("enfileirar_whatsapp", {
        p_empresa: empresa.empresa_id, p_destino: f.whatsapp, p_tipo: "portal_acesso", p_texto: texto,
        p_referencia: `portal-${data.convite_id}`, p_funcionario: id.data, p_usuario: null,
      });
      if (fila) {
        after(() => processarFila().catch(() => undefined));
        sucesso = "Link gerado e enviado para o WhatsApp do funcionário.";
      } else {
        sucesso = "Link gerado, mas o WhatsApp da empresa não está conectado: entregue o link ou o QR Code.";
      }
    }
  }

  const qr = await QRCode.toDataURL(link, { margin: 1, width: 220, errorCorrectionLevel: "M" });
  return { sucesso, link, qr, expira };
}

export async function definirAcessoPortal(_anterior: EstadoLinkPortal, formData: FormData): Promise<EstadoLinkPortal> {
  const { supabase } = await exigirPerfil(["dono", "admin", "rh"]);
  const id = z.uuid().safeParse(formData.get("funcionario"));
  if (!id.success) return { erro: "Funcionário inválido." };
  const ativo = formData.get("ativo") === "sim";
  const { error } = await supabase.rpc("definir_acesso_portal", { p_funcionario: id.data, p_ativo: ativo });
  if (error) return { erro: mensagemDoBanco(error, "Não foi possível salvar.") };
  revalidatePath(`/painel/funcionarios/${id.data}`);
  return { sucesso: ativo ? "Acesso liberado." : "Acesso bloqueado. O funcionário foi desconectado e o link pendente foi cancelado." };
}

export type EstadoBatidaCelular = { erro?: string; sucesso?: string };

/** Libera, ajusta ou desliga a batida pelo celular (Meu ponto) de um funcionário. */
export async function definirBatidaCelular(_anterior: EstadoBatidaCelular, formData: FormData): Promise<EstadoBatidaCelular> {
  const { supabase } = await exigirPerfil(["dono", "admin", "rh"]);
  const id = z.uuid().safeParse(formData.get("funcionario"));
  if (!id.success) return { erro: "Funcionário inválido." };
  const acao = formData.get("acao");
  const liberada = acao !== "desligar";
  const modoBruto = formData.get("modo");
  const modo = modoBruto === "area" || modoBruto === "externo" ? modoBruto : null;
  const { error } = await supabase.rpc("definir_batida_celular", { p_funcionario: id.data, p_liberada: liberada, p_modo: modo });
  if (error) return { erro: mensagemDoBanco(error, "Não foi possível salvar.") };
  revalidatePath(`/painel/funcionarios/${id.data}`);
  if (!liberada) return { sucesso: "Batida pelo celular desligada. O funcionário volta a bater só no tablet." };
  return {
    sucesso: acao === "liberar"
      ? "Batida pelo celular liberada. O botão \"Bater ponto\" aparece no Meu ponto do funcionário."
      : "Ajuste salvo.",
  };
}

/** RH desliga a digital de um celular do funcionário (perda, troca ou desligamento). Nunca apaga: fica na auditoria. */
export async function desligarDigitalFuncionario(_anterior: EstadoBatidaCelular, formData: FormData): Promise<EstadoBatidaCelular> {
  const { supabase } = await exigirPerfil(["dono", "admin", "rh"]);
  const chave = z.uuid().safeParse(formData.get("chave"));
  const funcionario = z.uuid().safeParse(formData.get("funcionario"));
  if (!chave.success || !funcionario.success) return { erro: "Celular inválido." };
  const { error } = await supabase.rpc("desligar_chave_acesso", { p_id: chave.data });
  if (error) return { erro: mensagemDoBanco(error, "Não foi possível desligar.") };
  revalidatePath(`/painel/funcionarios/${funcionario.data}`);
  return { sucesso: "Digital do celular desligada. Nesse aparelho o funcionário volta a usar senha e selfie." };
}
