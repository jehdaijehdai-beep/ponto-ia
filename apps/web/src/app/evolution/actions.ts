"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { exigirEvolution } from "@/lib/auth/dal";
import { serverEnv } from "@/lib/env.server";
import { origemDoSite } from "@/lib/fechamento/servidor";
import { obterOrigem } from "@/lib/origem";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { criarInstanciaUazapi, servidorPermitido, Uazapi } from "@/lib/whatsapp/provedor";

/** `link`: convite para copiar e mandar ao dono (quando o e-mail não sai). */
export type EstadoEvolution = { erro?: string; sucesso?: string; link?: string };

function mensagemDoBanco(erro: { code?: string; message: string } | null, padrao: string): string {
  if (erro?.code === "P0001") return erro.message;
  if (erro?.code === "42501") return "Você não tem permissão para esta ação.";
  return padrao;
}

const email = z.email("E-mail do dono inválido.").max(254).transform((e) => e.trim().toLowerCase());
const nomePessoa = z.string().trim().min(2, "Informe o nome do dono.").max(120);

type Sessao = Awaited<ReturnType<typeof exigirEvolution>>;

type Admin = ReturnType<typeof criarClienteAdmin>;
type ResultadoConvite = { erro?: string; link?: string };

/** Link de entrada no mesmo formato do e-mail de convite (passa por /auth/confirm). */
function linkDeEntrada(origem: string, tokenHash: string, tipo: "invite" | "recovery"): string {
  const u = new URL("/auth/confirm", origem);
  u.searchParams.set("token_hash", tokenHash);
  u.searchParams.set("type", tipo);
  u.searchParams.set("next", "/redefinir-senha");
  return u.toString();
}

/**
 * Cria o convite sem mandar e-mail e devolve o link (vale 24 horas, uso único).
 * Se a conta já foi criada antes (e-mail que não saiu), devolve o link para definir a senha.
 */
async function gerarLinkConvite(admin: Admin, email: string, nome: string, origem: string) {
  const redirectTo = `${origem}/redefinir-senha`;
  const convite = await admin.auth.admin.generateLink({ type: "invite", email, options: { data: { nome }, redirectTo } });
  if (!convite.error && convite.data.user) {
    return { usuarioId: convite.data.user.id, contaNova: true, link: linkDeEntrada(origem, convite.data.properties.hashed_token, "invite") };
  }
  const senha = await admin.auth.admin.generateLink({ type: "recovery", email, options: { redirectTo } });
  if (!senha.error && senha.data.user) {
    return { usuarioId: senha.data.user.id, contaNova: false, link: linkDeEntrada(origem, senha.data.properties.hashed_token, "recovery") };
  }
  return null;
}

/**
 * Convida o dono do cliente (cria a conta no Auth se ainda não existir) e liga à empresa.
 * `porLink`: não manda e-mail, devolve o link. `reserva`: se o e-mail não sair, devolve o link.
 */
async function convidarDonoDe(
  sessao: Sessao,
  empresaId: string,
  nome: string,
  emailDono: string,
  o: { porLink?: boolean; reserva?: boolean } = {},
): Promise<ResultadoConvite> {
  // Criar conta no Auth e procurar conta pelo e-mail só é possível com a chave secreta (servidor).
  const admin = criarClienteAdmin();
  const origem = await obterOrigem();
  const { data: existente } = await admin.from("usuarios").select("id").eq("email", emailDono).maybeSingle();
  let usuarioId = existente?.id as string | undefined;
  let contaNova = false;
  let link: string | undefined;
  if (usuarioId && (o.porLink || o.reserva)) {
    // Já convidado, mas nunca entrou (ex.: o link venceu): um link novo para criar a senha.
    // Só para quem nunca entrou: não dá para usar isto para tomar a conta de quem já usa o sistema.
    const { data: conta } = await admin.auth.admin.getUserById(usuarioId);
    if (conta.user && !conta.user.last_sign_in_at) {
      const novo = await admin.auth.admin.generateLink({ type: "recovery", email: emailDono, options: { redirectTo: `${origem}/redefinir-senha` } });
      if (novo.error) return { erro: "Não foi possível criar um novo link." };
      link = linkDeEntrada(origem, novo.data.properties.hashed_token, "recovery");
    }
  }
  if (!usuarioId) {
    let falhaEmail: string | undefined;
    if (!o.porLink) {
      const { data, error } = await admin.auth.admin.inviteUserByEmail(emailDono, { data: { nome }, redirectTo: `${origem}/redefinir-senha` });
      if (!error && data.user) {
        usuarioId = data.user.id;
        contaNova = true;
      } else {
        falhaEmail = error?.code === "over_email_send_rate_limit" ? "Muitos e-mails enviados agora. Tente de novo em alguns minutos." : "Não foi possível enviar o convite.";
        if (!o.reserva) return { erro: falhaEmail };
      }
    }
    if (!usuarioId) {
      const gerado = await gerarLinkConvite(admin, emailDono, nome, origem);
      if (!gerado) return { erro: falhaEmail ?? "Não foi possível criar o convite." };
      ({ usuarioId, contaNova, link } = gerado);
    }
  }
  // O vínculo é feito com a sessão da equipe Evolution: o banco confere a permissão e registra o autor.
  const { error } = await sessao.supabase.rpc("evolution_vincular_dono", { p_empresa: empresaId, p_usuario: usuarioId });
  // Já é dono deste cliente e só precisava de um link novo: não é erro.
  const jaLigado = error?.code === "P0001" && error.message.includes("já tem acesso a este cliente");
  if (error && !(jaLigado && link)) {
    if (contaNova) await admin.auth.admin.deleteUser(usuarioId!);
    return { erro: mensagemDoBanco(error, "Não foi possível ligar o dono ao cliente.") };
  }
  return { link };
}

const esquemaCliente = z.object({
  razao: z.string().trim().min(2, "Informe a razão social.").max(200),
  fantasia: z.string().trim().max(120).optional(),
  cnpj: z.string().trim().min(14, "Informe o CNPJ.").max(18),
  slug: z.string().trim().toLowerCase().min(3, "Informe o endereço do login.").max(40),
  dias: z.coerce.number().int().min(0).max(90),
  plano: z.string().regex(/^[a-z0-9][a-z0-9-]{1,29}$/, "Escolha o plano."),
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
    plano: formData.get("plano"),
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
    p_plano: d.plano,
  });
  if (error || !id) return { erro: mensagemDoBanco(error, "Não foi possível cadastrar o cliente.") };

  // Aqui só por e-mail: o link não pode ir pela URL. Se o e-mail não sair, a tela do cliente oferece o link.
  const convite = await convidarDonoDe(sessao, id as string, d.donoNome, d.donoEmail);
  revalidatePath("/evolution", "layout");
  redirect(`/evolution/clientes/${id}?${convite.erro ? "convite=falhou" : "criado=1"}`);
}

const existenteOuEnviado = (e: string) => `Pronto: ${e} já pode entrar. Se a conta é nova, o convite foi enviado por e-mail.`;

const esquemaConvite = z.object({ empresa: z.uuid(), nome: nomePessoa, email });

export async function convidarDono(_anterior: EstadoEvolution, formData: FormData): Promise<EstadoEvolution> {
  const sessao = await exigirEvolution();
  const dados = esquemaConvite.safeParse({ empresa: formData.get("empresa"), nome: formData.get("nome"), email: formData.get("email") });
  if (!dados.success) return { erro: dados.error.issues[0]?.message ?? "Dados inválidos." };
  const porLink = formData.get("modo") === "link";
  const r = await convidarDonoDe(sessao, dados.data.empresa, dados.data.nome, dados.data.email, { porLink, reserva: true });
  if (r.erro) return { erro: r.erro };
  revalidatePath(`/evolution/clientes/${dados.data.empresa}`);
  if (r.link) {
    return {
      link: r.link,
      sucesso: porLink
        ? `Convite criado para ${dados.data.email}. Copie o link abaixo e mande para o dono.`
        : `Criamos um link de acesso para ${dados.data.email} (o e-mail não pôde ser enviado agora ou o dono ainda não tinha entrado). Copie e mande para o dono.`,
    };
  }
  return { sucesso: existenteOuEnviado(dados.data.email) };
}

const esquemaSituacao = z.object({
  empresa: z.uuid(),
  acao: z.enum(["liberar", "suspender", "reativar", "teste", "cancelar"]),
  motivo: z.string().trim().min(3, "Informe o motivo.").max(300),
  testeAte: z.union([z.literal(""), z.iso.date()]).optional(),
});

const SUCESSO: Record<z.infer<typeof esquemaSituacao>["acao"], string> = {
  liberar: "Cliente liberado.",
  suspender: "Cliente suspenso. Os tablets param e o painel mostra o aviso.",
  reativar: "Cliente reativado.",
  teste: "Fim do teste alterado.",
  cancelar: "Cliente cancelado. O painel dele fica só para consulta por 90 dias.",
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

// -----------------------------------------------------------------------------
// Etapa C: planos, módulos e WhatsApp centralizado
// -----------------------------------------------------------------------------

const limite = z.preprocess((v) => (v === "" || v === null ? null : v), z.coerce.number().int().min(1, "Limite mínimo: 1.").max(100000).nullable());
const simNao = z.preprocess((v) => (v === "sim" ? true : v === "nao" ? false : null), z.boolean().nullable());

const esquemaPlanoCliente = z.object({
  empresa: z.uuid(),
  plano: z.string().regex(/^[a-z0-9][a-z0-9-]{1,29}$/, "Plano inválido."),
  limFuncionarios: limite,
  limFiliais: limite,
  limTablets: limite,
  whatsapp: simNao,
  aparencia: simNao,
  motivo: z.string().trim().min(3, "Informe o motivo.").max(300),
});

/** Plano, limites e módulos de um cliente (campos vazios = vale o do plano). */
export async function definirPlanoCliente(_anterior: EstadoEvolution, formData: FormData): Promise<EstadoEvolution> {
  const sessao = await exigirEvolution();
  const v = esquemaPlanoCliente.safeParse(Object.fromEntries(formData));
  if (!v.success) return { erro: v.error.issues[0]?.message ?? "Dados inválidos." };
  const d = v.data;
  const { error } = await sessao.supabase.rpc("evolution_definir_plano", {
    p_empresa: d.empresa,
    p_plano: d.plano,
    p_limite_funcionarios: d.limFuncionarios,
    p_limite_filiais: d.limFiliais,
    p_limite_tablets: d.limTablets,
    p_whatsapp: d.whatsapp,
    p_aparencia: d.aparencia,
    p_motivo: d.motivo,
  });
  if (error) return { erro: mensagemDoBanco(error, "Não foi possível salvar o plano.") };
  revalidatePath("/evolution", "layout");
  return { sucesso: "Plano do cliente salvo." };
}

const esquemaPlano = z.object({
  id: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,29}$/, "Código: letras minúsculas, números e hífen (2 a 30)."),
  nome: z.string().trim().min(2, "Informe o nome do plano.").max(60),
  limFuncionarios: limite,
  limFiliais: limite,
  limTablets: limite,
  whatsapp: z.preprocess((v) => v === "on", z.boolean()),
  aparencia: z.preprocess((v) => v === "on", z.boolean()),
  ativo: z.preprocess((v) => v !== "nao", z.boolean()),
});

/** Cria ou altera um plano do catálogo. */
export async function salvarPlano(_anterior: EstadoEvolution, formData: FormData): Promise<EstadoEvolution> {
  const sessao = await exigirEvolution();
  const v = esquemaPlano.safeParse(Object.fromEntries(formData));
  if (!v.success) return { erro: v.error.issues[0]?.message ?? "Dados inválidos." };
  const d = v.data;
  const { error } = await sessao.supabase.rpc("evolution_salvar_plano", {
    p_id: d.id,
    p_nome: d.nome,
    p_limite_funcionarios: d.limFuncionarios,
    p_limite_filiais: d.limFiliais,
    p_limite_tablets: d.limTablets,
    p_whatsapp: d.whatsapp,
    p_aparencia: d.aparencia,
    p_ativo: d.ativo,
  });
  if (error) return { erro: mensagemDoBanco(error, "Não foi possível salvar o plano.") };
  revalidatePath("/evolution", "layout");
  return { sucesso: `Plano “${d.nome}” salvo.` };
}

const esquemaUazapi = z.object({
  servidor: z.string().trim().min(10, "Informe o endereço do servidor UAZAPI.").max(200),
  admintoken: z.string().trim().max(300).optional(),
});

/** Servidor e token principal da UAZAPI da Evolution (o token vai direto para o Vault). */
export async function salvarUazapi(_anterior: EstadoEvolution, formData: FormData): Promise<EstadoEvolution> {
  const sessao = await exigirEvolution();
  const v = esquemaUazapi.safeParse(Object.fromEntries(formData));
  if (!v.success) return { erro: v.error.issues[0]?.message ?? "Dados inválidos." };
  const servidor = v.data.servidor.replace(/\/+$/, "");
  if (!servidorPermitido(servidor, serverEnv.WHATSAPP_HOSTS_PERMITIDOS)) return { erro: "Use o endereço do servidor UAZAPI (https://<nome>.uazapi.com)." };
  const { error } = await sessao.supabase.rpc("evolution_salvar_uazapi", { p_servidor: servidor, p_admintoken: v.data.admintoken || null });
  if (error) return { erro: mensagemDoBanco(error, "Não foi possível salvar.") };
  revalidatePath("/evolution/configuracoes");
  return { sucesso: "Configuração da UAZAPI salva." };
}

/** Cria a instância de WhatsApp do cliente na UAZAPI da Evolution e já configura o aviso de entregue/lido. */
export async function criarInstanciaWhatsapp(_anterior: EstadoEvolution, formData: FormData): Promise<EstadoEvolution> {
  const sessao = await exigirEvolution();
  const empresa = z.uuid().safeParse(formData.get("empresa"));
  if (!empresa.success) return { erro: "Cliente inválido." };
  const { data: cred } = await sessao.supabase.rpc("evolution_uazapi_credenciais").maybeSingle<{ servidor: string | null; admintoken: string | null }>();
  if (!cred?.servidor || !cred.admintoken) return { erro: "Configure o servidor e o token principal da UAZAPI em Configurações." };
  if (!servidorPermitido(cred.servidor, serverEnv.WHATSAPP_HOSTS_PERMITIDOS)) return { erro: "Servidor da UAZAPI não permitido." };
  let token: string;
  try {
    token = await criarInstanciaUazapi(cred.servidor, cred.admintoken, `ponto-${empresa.data.slice(0, 8)}`);
  } catch (e) {
    return { erro: (e as Error).message };
  }
  const { error } = await sessao.supabase.rpc("evolution_salvar_instancia", { p_empresa: empresa.data, p_token: token });
  if (error) return { erro: mensagemDoBanco(error, "A instância foi criada, mas não foi possível guardá-la.") };
  try {
    const { data: segredo } = await sessao.supabase.rpc("evolution_whatsapp_webhook", { p_empresa: empresa.data });
    if (segredo) await new Uazapi(cred.servidor, token).configurarWebhook(`${await origemDoSite()}/api/whatsapp/webhook/${segredo}`);
  } catch {
    /* sem o webhook só não aparece "entregue/lido"; o envio funciona */
  }
  revalidatePath(`/evolution/clientes/${empresa.data}`);
  return { sucesso: "WhatsApp ativado. O cliente já pode ler o QR Code na tela WhatsApp do painel dele." };
}

// -----------------------------------------------------------------------------
// Etapa D: excluir de vez (só conta de teste sem batida)
// -----------------------------------------------------------------------------

const BUCKETS_DA_EMPRESA = ["branding", "fotos-cadastro", "selfies", "anexos-tratamentos", "fechamentos"] as const;

/** Remove os arquivos de uma pasta do Storage (com subpastas). */
async function apagarPasta(admin: ReturnType<typeof criarClienteAdmin>, bucket: string, pasta: string, nivel = 0): Promise<void> {
  if (nivel > 4) return;
  const { data } = await admin.storage.from(bucket).list(pasta, { limit: 1000 });
  if (!data?.length) return;
  const arquivos = data.filter((i) => i.id).map((i) => `${pasta}/${i.name}`);
  for (const sub of data.filter((i) => !i.id)) await apagarPasta(admin, bucket, `${pasta}/${sub.name}`, nivel + 1);
  if (arquivos.length) await admin.storage.from(bucket).remove(arquivos);
}

const esquemaExcluir = z.object({
  empresa: z.uuid(),
  cnpj: z.string().trim().min(14, "Digite o CNPJ do cliente para confirmar.").max(18),
  motivo: z.string().trim().min(3, "Informe o motivo.").max(300),
});

/** Exclui de vez uma conta de teste sem batidas (o banco confere todas as regras). */
export async function excluirCliente(_anterior: EstadoEvolution, formData: FormData): Promise<EstadoEvolution> {
  const sessao = await exigirEvolution();
  const v = esquemaExcluir.safeParse(Object.fromEntries(formData));
  if (!v.success) return { erro: v.error.issues[0]?.message ?? "Dados inválidos." };
  const { data, error } = await sessao.supabase.rpc("evolution_excluir_cliente", { p_empresa: v.data.empresa, p_cnpj: v.data.cnpj, p_motivo: v.data.motivo });
  if (error) return { erro: mensagemDoBanco(error, "Não foi possível excluir o cliente.") };

  // Arquivos e logins que ficaram sem empresa: só com a chave secreta (o usuário não pode apagar contas de outros).
  const admin = criarClienteAdmin();
  for (const bucket of BUCKETS_DA_EMPRESA) {
    try {
      await apagarPasta(admin, bucket, v.data.empresa);
    } catch {
      /* arquivo que sobrar não tem mais dono nem acesso: a pasta é da empresa apagada */
    }
  }
  const orfaos = ((data as { usuarios_sem_empresa?: string[] } | null)?.usuarios_sem_empresa ?? []).filter((id) => z.uuid().safeParse(id).success);
  for (const id of orfaos) await admin.auth.admin.deleteUser(id);

  revalidatePath("/evolution", "layout");
  redirect("/evolution/clientes?excluido=1");
}
