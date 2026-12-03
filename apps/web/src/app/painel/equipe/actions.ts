"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { exigirPerfil, PODE_GERENCIAR } from "@/lib/auth/dal";
import { obterOrigem } from "@/lib/origem";
import { criarClienteAdmin } from "@/lib/supabase/admin";

export type EstadoEquipe = { erro?: string; sucesso?: string };

const perfis = z.enum(["dono", "admin", "rh", "gestor", "contador"]);

const esquemaConvite = z.object({
  nome: z.string().trim().min(2, "Informe o nome.").max(120),
  email: z.email("E-mail inválido.").max(254).transform((e) => e.trim().toLowerCase()),
  perfil: perfis,
  filiais: z.array(z.uuid()).max(500),
});

/** Mensagens de regra de negócio vêm do banco (código P0001), já em português. */
function mensagemDoBanco(erro: { code?: string; message: string } | null, padrao: string): string {
  if (erro?.code === "P0001") return erro.message;
  if (erro?.code === "42501") return "Você não tem permissão para esta ação.";
  return padrao;
}

export async function convidarMembro(_anterior: EstadoEquipe, formData: FormData): Promise<EstadoEquipe> {
  const { supabase, empresa } = await exigirPerfil(PODE_GERENCIAR);

  const dados = esquemaConvite.safeParse({
    nome: formData.get("nome"),
    email: formData.get("email"),
    perfil: formData.get("perfil"),
    filiais: formData.getAll("filiais"),
  });
  if (!dados.success) return { erro: dados.error.issues[0]?.message ?? "Dados inválidos." };
  const { nome, email, perfil, filiais } = dados.data;

  // A conta no Auth só pode ser criada com a chave secreta (servidor).
  const admin = criarClienteAdmin();
  const { data: existente } = await admin.from("usuarios").select("id").eq("email", email).maybeSingle();

  let usuarioId = existente?.id as string | undefined;
  let contaNova = false;
  if (!usuarioId) {
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
      data: { nome },
      redirectTo: `${await obterOrigem()}/redefinir-senha`,
    });
    if (error || !data.user) {
      if (error?.code === "over_email_send_rate_limit") {
        return { erro: "Muitos e-mails enviados agora. Tente de novo em alguns minutos." };
      }
      return { erro: "Não foi possível enviar o convite. Tente novamente." };
    }
    usuarioId = data.user.id;
    contaNova = true;
  }

  // O vínculo é criado com a sessão de quem convida: o banco aplica as regras e audita o autor.
  const { error } = await supabase.rpc("vincular_usuario", {
    p_empresa: empresa.empresa_id,
    p_usuario: usuarioId,
    p_perfil: perfil,
    p_filiais: filiais.length ? filiais : null,
  });

  if (error) {
    if (contaNova) await admin.auth.admin.deleteUser(usuarioId); // não deixa conta órfã
    return { erro: mensagemDoBanco(error, "Não foi possível adicionar à equipe.") };
  }

  revalidatePath("/painel/equipe");
  return {
    sucesso: contaNova
      ? `Convite enviado para ${email}.`
      : `${email} já tinha conta no Ponto.IA e foi adicionado(a) à equipe.`,
  };
}

const esquemaAtualizacao = z.object({
  usuarioId: z.uuid(),
  perfil: perfis,
  filiais: z.array(z.uuid()).max(500),
  ativo: z.enum(["sim", "nao"]),
});

export async function atualizarMembro(_anterior: EstadoEquipe, formData: FormData): Promise<EstadoEquipe> {
  const { supabase, empresa } = await exigirPerfil(PODE_GERENCIAR);

  const dados = esquemaAtualizacao.safeParse({
    usuarioId: formData.get("usuarioId"),
    perfil: formData.get("perfil"),
    filiais: formData.getAll("filiais"),
    ativo: formData.get("ativo"),
  });
  if (!dados.success) return { erro: "Dados inválidos." };

  const { error } = await supabase.rpc("atualizar_vinculo", {
    p_empresa: empresa.empresa_id,
    p_usuario: dados.data.usuarioId,
    p_perfil: dados.data.perfil,
    p_filiais: dados.data.filiais.length ? dados.data.filiais : null,
    p_ativo: dados.data.ativo === "sim",
  });
  if (error) return { erro: mensagemDoBanco(error, "Não foi possível salvar.") };

  revalidatePath("/painel/equipe");
  redirect("/painel/equipe");
}

/** Reenvia o link para criar senha (convite pendente). */
export async function reenviarConvite(formData: FormData) {
  const { supabase, empresa } = await exigirPerfil(PODE_GERENCIAR);
  const usuarioId = z.uuid().safeParse(formData.get("usuarioId"));
  if (!usuarioId.success) return;

  // Só reenvia para quem é da equipe desta empresa e ainda não acessou (checado via RLS/RPC).
  const { data: membros } = await supabase.rpc("membros_empresa", { p_empresa: empresa.empresa_id });
  const alvo = (membros as { usuario_id: string; email: string; convite_pendente: boolean }[] | null)?.find(
    (m) => m.usuario_id === usuarioId.data && m.convite_pendente,
  );
  if (!alvo) return;

  const admin = criarClienteAdmin();
  await admin.auth.resetPasswordForEmail(alvo.email, { redirectTo: `${await obterOrigem()}/redefinir-senha` });
  revalidatePath("/painel/equipe");
}
