"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { exigirEvolution } from "@/lib/auth/dal";
import { obterOrigem } from "@/lib/origem";
import { criarClienteAdmin } from "@/lib/supabase/admin";

export type EstadoEvolution = { erro?: string; sucesso?: string };

function mensagemDoBanco(erro: { code?: string; message: string } | null, padrao: string): string {
  if (erro?.code === "P0001") return erro.message;
  if (erro?.code === "42501") return "Você não tem permissão para esta ação.";
  return padrao;
}

const email = z.email("E-mail do dono inválido.").max(254).transform((e) => e.trim().toLowerCase());
const nomePessoa = z.string().trim().min(2, "Informe o nome do dono.").max(120);

type Sessao = Awaited<ReturnType<typeof exigirEvolution>>;

/** Convida o dono do cliente (cria a conta no Auth se ainda não existir) e liga à empresa. */
async function convidarDonoDe(sessao: Sessao, empresaId: string, nome: string, emailDono: string): Promise<string | null> {
  // Criar conta no Auth e procurar conta pelo e-mail só é possível com a chave secreta (servidor).
  const admin = criarClienteAdmin();
  const { data: existente } = await admin.from("usuarios").select("id").eq("email", emailDono).maybeSingle();
  let usuarioId = existente?.id as string | undefined;
  let contaNova = false;
  if (!usuarioId) {
    const { data, error } = await admin.auth.admin.inviteUserByEmail(emailDono, { data: { nome }, redirectTo: `${await obterOrigem()}/redefinir-senha` });
    if (error || !data.user) {
      return error?.code === "over_email_send_rate_limit" ? "Muitos e-mails enviados agora. Tente de novo em alguns minutos." : "Não foi possível enviar o convite.";
    }
    usuarioId = data.user.id;
    contaNova = true;
  }
  // O vínculo é feito com a sessão da equipe Evolution: o banco confere a permissão e registra o autor.
  const { error } = await sessao.supabase.rpc("evolution_vincular_dono", { p_empresa: empresaId, p_usuario: usuarioId });
  if (error) {
    if (contaNova) await admin.auth.admin.deleteUser(usuarioId);
    return mensagemDoBanco(error, "Não foi possível ligar o dono ao cliente.");
  }
  return null;
}

const esquemaCliente = z.object({
  razao: z.string().trim().min(2, "Informe a razão social.").max(200),
  fantasia: z.string().trim().max(120).optional(),
  cnpj: z.string().trim().min(14, "Informe o CNPJ.").max(18),
  slug: z.string().trim().toLowerCase().min(3, "Informe o endereço do login.").max(40),
  dias: z.coerce.number().int().min(0).max(90),
  donoNome: nomePessoa,
  donoEmail: email,
});

export async function criarCliente(_anterior: EstadoEvolution, formData: FormData): Promise<EstadoEvolution> {
  const sessao = await exigirEvolution();
  const dados = esquemaCliente.safeParse({
    razao: formData.get("razao"),
    fantasia: formData.get("fantasia") || undefined,
    cnpj: formData.get("cnpj"),
    slug: formData.get("slug"),
    dias: formData.get("dias"),
    donoNome: formData.get("donoNome"),
    donoEmail: formData.get("donoEmail"),
  });
  if (!dados.success) return { erro: dados.error.issues[0]?.message ?? "Dados inválidos." };
  const d = dados.data;

  const { data: id, error } = await sessao.supabase.rpc("evolution_criar_cliente", {
    p_razao_social: d.razao,
    p_nome_fantasia: d.fantasia ?? "",
    p_cnpj: d.cnpj,
    p_slug: d.slug,
    p_dias_teste: d.dias,
  });
  if (error || !id) return { erro: mensagemDoBanco(error, "Não foi possível cadastrar o cliente.") };

  const falhaConvite = await convidarDonoDe(sessao, id as string, d.donoNome, d.donoEmail);
  revalidatePath("/evolution", "layout");
  redirect(`/evolution/clientes/${id}?${falhaConvite ? "convite=falhou" : "criado=1"}`);
}

const esquemaConvite = z.object({ empresa: z.uuid(), nome: nomePessoa, email });

export async function convidarDono(_anterior: EstadoEvolution, formData: FormData): Promise<EstadoEvolution> {
  const sessao = await exigirEvolution();
  const dados = esquemaConvite.safeParse({ empresa: formData.get("empresa"), nome: formData.get("nome"), email: formData.get("email") });
  if (!dados.success) return { erro: dados.error.issues[0]?.message ?? "Dados inválidos." };
  const erro = await convidarDonoDe(sessao, dados.data.empresa, dados.data.nome, dados.data.email);
  if (erro) return { erro };
  revalidatePath(`/evolution/clientes/${dados.data.empresa}`);
  return { sucesso: `Convite enviado para ${dados.data.email}.` };
}

const esquemaSituacao = z.object({
  empresa: z.uuid(),
  acao: z.enum(["liberar", "suspender", "reativar", "teste"]),
  motivo: z.string().trim().min(3, "Informe o motivo.").max(300),
  testeAte: z.union([z.literal(""), z.iso.date()]).optional(),
});

const SUCESSO: Record<z.infer<typeof esquemaSituacao>["acao"], string> = {
  liberar: "Cliente liberado.",
  suspender: "Cliente suspenso. Os tablets param e o painel mostra o aviso.",
  reativar: "Cliente reativado.",
  teste: "Fim do teste alterado.",
};

export async function mudarSituacao(_anterior: EstadoEvolution, formData: FormData): Promise<EstadoEvolution> {
  const sessao = await exigirEvolution();
  const dados = esquemaSituacao.safeParse({
    empresa: formData.get("empresa"),
    acao: formData.get("acao"),
    motivo: formData.get("motivo"),
    testeAte: formData.get("testeAte") ?? "",
  });
  if (!dados.success) return { erro: dados.error.issues[0]?.message ?? "Dados inválidos." };
  const { empresa, acao, motivo, testeAte } = dados.data;
  if (acao === "teste" && !testeAte) return { erro: "Informe a nova data de fim do teste." };
  const { error } = await sessao.supabase.rpc("evolution_mudar_situacao", {
    p_empresa: empresa,
    p_acao: acao,
    p_motivo: motivo,
    ...(acao === "teste" ? { p_teste_ate: testeAte } : {}),
  });
  if (error) return { erro: mensagemDoBanco(error, "Não foi possível mudar a situação do cliente.") };
  revalidatePath("/evolution", "layout");
  return { sucesso: SUCESSO[acao] };
}
