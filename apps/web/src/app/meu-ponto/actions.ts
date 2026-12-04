"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { obterSessao } from "@/lib/auth/dal";
import { detectarTipoImagem } from "@/lib/imagem";
import { instanteNoFuso } from "@/lib/ajustes";
import { notificarRh } from "@/lib/push";
import { captchaAtivo, hashEmail, obterIp, verificarCaptcha } from "@/lib/seguranca";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { criarClienteServidor } from "@/lib/supabase/server";
import { slugValido } from "@/lib/tenant";

/**
 * Portal do funcionário: login por CPF + senha e criação da senha pelo link do RH.
 * A conta é um usuário do Supabase Auth com e-mail interno; o banco decide quem pode.
 */

export type EstadoPortal = { erro?: string; exigeCaptcha?: boolean; cpf?: string };

const soDigitos = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.replace(/\D/g, "") : "");
const ERRO_LOGIN = "CPF ou senha incorretos.";

/** Mesma regra de senha do Supabase Auth do projeto (10+ caracteres, letras e números). */
const senhaForte = z
  .string()
  .min(10, "A senha precisa ter pelo menos 10 caracteres.")
  .max(72, "Senha longa demais.")
  .regex(/[A-Za-z]/, "Use letras e números na senha.")
  .regex(/\d/, "Use letras e números na senha.");

/** Empresa do endereço (subdomínio ou ?empresa=), nunca do cookie: só serve para filtrar. */
async function slugDoEndereco(formData: FormData): Promise<string | null> {
  const doHost = (await headers()).get("x-empresa-slug");
  const doForm = formData.get("slug");
  const s = (doHost || (typeof doForm === "string" ? doForm : "")).toLowerCase();
  return slugValido(s) ? s : null;
}

export async function entrarPortal(_anterior: EstadoPortal, formData: FormData): Promise<EstadoPortal> {
  const cpf = soDigitos(formData.get("cpf"));
  const senha = formData.get("senha");
  if (cpf.length !== 11 || typeof senha !== "string" || !senha || senha.length > 200) {
    return { erro: "Informe o CPF (11 números) e a senha.", cpf };
  }

  const ip = await obterIp();
  const chave = hashEmail(`portal:${cpf}`);
  const admin = criarClienteAdmin();

  const { data: status } = await admin
    .rpc("login_status", { p_email_hash: chave, p_ip: ip || null })
    .single<{ bloqueado: boolean; exige_captcha: boolean; falhas: number }>();
  if (status?.bloqueado) return { erro: "Muitas tentativas. Aguarde 15 minutos ou peça um novo link ao RH.", cpf };
  if (status?.exige_captcha && captchaAtivo()) {
    const token = formData.get("cf-turnstile-response");
    if (!(await verificarCaptcha(typeof token === "string" ? token : null, ip))) {
      return { erro: "Confirme que você não é um robô.", exigeCaptcha: true, cpf };
    }
  }

  const { data: contas } = await admin.rpc("portal_contas_por_cpf", { p_cpf: cpf, p_slug: await slugDoEndereco(formData) });
  const supabase = await criarClienteServidor();
  let usuarioId: string | null = null;
  for (const c of (contas ?? []) as { funcionario_id: string; email: string }[]) {
    const { data, error } = await supabase.auth.signInWithPassword({ email: c.email, password: senha });
    if (!error && data.user) {
      usuarioId = data.user.id;
      break;
    }
  }
  await admin.rpc("registrar_tentativa_login", { p_email_hash: chave, p_ip: ip || null, p_sucesso: !!usuarioId });
  if (!usuarioId) {
    const falhas = (status?.falhas ?? 0) + 1;
    return { erro: ERRO_LOGIN, exigeCaptcha: captchaAtivo() && falhas >= 3, cpf };
  }
  await admin.rpc("portal_registrar_acesso", { p_usuario: usuarioId });
  redirect("/meu-ponto");
}

export type EstadoSenha = { erro?: string };

export async function criarSenhaPortal(_anterior: EstadoSenha, formData: FormData): Promise<EstadoSenha> {
  const token = formData.get("token");
  if (typeof token !== "string" || !/^[0-9a-f]{48}$/.test(token)) return { erro: "Link inválido. Peça um novo ao RH." };
  const cpf = soDigitos(formData.get("cpf"));
  if (cpf.length !== 11) return { erro: "Informe o seu CPF (11 números)." };
  const senha = senhaForte.safeParse(formData.get("senha"));
  if (!senha.success) return { erro: senha.error.issues[0]?.message ?? "Senha inválida." };
  if (formData.get("confirmar") !== senha.data) return { erro: "As duas senhas não são iguais." };

  const admin = criarClienteAdmin();
  const { data: conta, error: erroLink } = await admin
    .rpc("portal_validar_convite", { p_token: token, p_cpf: cpf })
    .maybeSingle<{ funcionario_id: string; empresa_id: string; usuario_id: string | null; email: string }>();
  if (erroLink) return { erro: "Este link venceu ou já foi usado. Peça um novo ao RH." };
  if (!conta) return { erro: "O CPF não confere com o cadastro. Depois de 5 tentativas o link deixa de valer." };

  const appMetadata = { tipo: "funcionario", funcionario_id: conta.funcionario_id };
  let usuarioId = conta.usuario_id;
  if (usuarioId) {
    const { error } = await admin.auth.admin.updateUserById(usuarioId, { password: senha.data, app_metadata: appMetadata });
    if (error) return { erro: mensagemSenha(error.message) };
  } else {
    const { data, error } = await admin.auth.admin.createUser({ email: conta.email, password: senha.data, email_confirm: true, app_metadata: appMetadata });
    if (error || !data.user) return { erro: mensagemSenha(error?.message) };
    usuarioId = data.user.id;
  }

  const { error: erroConcluir } = await admin.rpc("portal_concluir_convite", { p_token: token, p_usuario: usuarioId });
  if (erroConcluir) return { erro: "Este link venceu ou já foi usado. Peça um novo ao RH." };

  const supabase = await criarClienteServidor();
  const { error: erroEntrar } = await supabase.auth.signInWithPassword({ email: conta.email, password: senha.data });
  if (erroEntrar) redirect("/meu-ponto/entrar");
  await admin.rpc("portal_registrar_acesso", { p_usuario: usuarioId });
  redirect("/meu-ponto");
}

function mensagemSenha(msg?: string): string {
  return /password|senha|weak|short|characters/i.test(msg ?? "")
    ? "Senha fraca: use pelo menos 10 caracteres, com letras e números."
    : "Não foi possível criar o acesso agora. Tente de novo em instantes.";
}

export async function sairPortal(formData: FormData) {
  const supabase = await criarClienteServidor();
  await supabase.auth.signOut({ scope: "local" });
  const slug = formData.get("slug");
  redirect(typeof slug === "string" && slugValido(slug) ? `/meu-ponto/entrar?empresa=${slug}` : "/meu-ponto/entrar");
}

// ---------------------------------------------------------------------------
// Logado no portal: assinatura do espelho e envio de atestado
// ---------------------------------------------------------------------------

/** Funcionário da sessão (id e nome), pela função do banco que só devolve os próprios dados. */
async function funcionarioDaSessao() {
  const sessao = await obterSessao();
  if (!sessao?.portal) redirect("/meu-ponto/entrar");
  const hoje = new Date().toISOString().slice(0, 10);
  const { data } = await sessao.supabase.rpc("meu_ponto", { p_de: hoje, p_ate: hoje });
  const f = (data as { funcionario?: { id: string; nome: string } } | null)?.funcionario;
  return { supabase: sessao.supabase, funcionario: f ?? null };
}

function mensagemDoBanco(e: { code?: string; message: string } | null, padrao: string) {
  if (e?.code === "P0001") return e.message;
  if (e?.code === "42501") return "O seu acesso está bloqueado. Fale com o RH.";
  if (e?.code === "23514") return "Confira as informações enviadas.";
  return padrao;
}

export type EstadoAssinatura = { erro?: string; sucesso?: string };

export async function assinarEspelho(_anterior: EstadoAssinatura, formData: FormData): Promise<EstadoAssinatura> {
  const { supabase, funcionario } = await funcionarioDaSessao();
  if (!funcionario) return { erro: "O seu acesso está bloqueado. Fale com o RH." };
  const competencia = String(formData.get("competencia") ?? "");
  if (!/^\d{4}-\d{2}$/.test(competencia)) return { erro: "Mês inválido." };
  const decisao = formData.get("decisao") === "discordo" ? "discordo" : "concordo";
  const comentario = String(formData.get("comentario") ?? "").trim().slice(0, 500);
  if (decisao === "concordo" && formData.get("conferi") !== "sim") return { erro: "Marque que você conferiu as batidas e os totais." };
  if (decisao === "discordo" && comentario.length < 10) return { erro: "Conte o que está errado (mínimo 10 letras)." };

  const h = await headers();
  const { error } = await supabase.rpc("assinar_espelho", {
    p_competencia: `${competencia}-01`,
    p_decisao: decisao,
    p_comentario: decisao === "discordo" ? comentario : null,
    p_ip: (await obterIp()) || null,
    p_user_agent: h.get("user-agent")?.slice(0, 300) ?? null,
  });
  if (error) return { erro: mensagemDoBanco(error, "Não foi possível registrar agora. Tente de novo.") };

  if (decisao === "discordo") {
    const mes = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" }).format(new Date(`${competencia}-15T12:00:00Z`));
    after(() =>
      notificarRh(funcionario.id, "espelho_contestado", {
        titulo: `${funcionario.nome} não concordou com o espelho`,
        tituloSemNome: "Um funcionário não concordou com o espelho",
        corpo: `Espelho de ${mes}: veja o motivo no fechamento.`,
        url: "/painel/fechamento",
      }),
    );
  }
  revalidatePath("/meu-ponto", "layout");
  return {
    sucesso: decisao === "concordo" ? "Pronto! Você assinou o espelho eletronicamente." : "Registrado. O RH vai analisar o que você apontou.",
  };
}

export type EstadoAtestado = { erro?: string; sucesso?: string };

const MAX_ANEXO = 2 * 1024 * 1024;
const ehPdf = (b: Uint8Array) => b.length > 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d;

const esquemaAtestado = z
  .object({
    tipo: z.enum(["atestado", "declaracao"], "Escolha o tipo do documento."),
    inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe as datas."),
    fim: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe as datas."),
    duracao: z.enum(["dia", "horas"]),
    horas: z.string().optional(),
    motivo: z.string().trim().max(300, "Observação muito longa (máx. 300 letras).").optional(),
  })
  .refine((d) => d.fim >= d.inicio, { message: "A data final não pode ser antes da inicial.", path: ["fim"] });

export async function enviarAtestadoPortal(_anterior: EstadoAtestado, formData: FormData): Promise<EstadoAtestado> {
  const { supabase, funcionario } = await funcionarioDaSessao();
  if (!funcionario) return { erro: "O seu acesso está bloqueado. Fale com o RH." };
  const v = esquemaAtestado.safeParse(Object.fromEntries([...formData.entries()].filter(([, x]) => typeof x === "string")));
  if (!v.success) return { erro: v.error.issues[0]?.message ?? "Dados inválidos." };
  const d = v.data;
  let minutos: number | null = null;
  if (d.duracao === "horas") {
    const m = /^(\d{1,2}):([0-5]\d)$/.exec(d.horas ?? "");
    minutos = m ? Number(m[1]) * 60 + Number(m[2]) : 0;
    if (!minutos || minutos > 1440) return { erro: "Informe quantas horas o documento cobre (ex.: 02:00)." };
    if (d.fim !== d.inicio) return { erro: "Documento em horas vale para um dia só." };
  }

  // Foto (JPG/PNG/WEBP) ou PDF, até 2 MB; o tipo é conferido pelos bytes. O funcionário só grava na própria pasta.
  const arquivo = formData.get("anexo");
  if (!arquivo || typeof arquivo === "string" || arquivo.size === 0) return { erro: "Tire uma foto do documento ou escolha o arquivo." };
  if (arquivo.size > MAX_ANEXO) return { erro: "Arquivo muito grande (máximo 2 MB)." };
  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  const tipo = detectarTipoImagem(bytes) ?? (ehPdf(bytes) ? { ext: "pdf", contentType: "application/pdf" } : null);
  if (!tipo) return { erro: "Formato não aceito. Envie foto (JPG, PNG) ou PDF." };
  // Só o id da empresa do próprio funcionário (para montar a pasta; o banco confere a pasta de novo).
  const { data: f } = await criarClienteAdmin().from("funcionarios").select("empresa_id").eq("id", funcionario.id).single();
  if (!f) return { erro: "Não foi possível enviar agora." };
  const caminho = `${f.empresa_id}/${funcionario.id}/${randomUUID()}.${tipo.ext}`;
  const { error: erroUpload } = await supabase.storage.from("anexos-tratamentos").upload(caminho, bytes, { contentType: tipo.contentType, upsert: false });
  if (erroUpload) return { erro: "Não foi possível enviar a foto. Tente de novo." };

  const { error } = await supabase.rpc("enviar_atestado", {
    p_tipo: d.tipo, p_inicio: d.inicio, p_fim: d.fim, p_minutos: minutos, p_motivo: d.motivo || null, p_anexo_path: caminho,
  });
  if (error) {
    await supabase.storage.from("anexos-tratamentos").remove([caminho]);
    return { erro: mensagemDoBanco(error, "Não foi possível enviar agora. Tente de novo.") };
  }
  after(() =>
    notificarRh(funcionario.id, "atestado_portal", {
      titulo: `${funcionario.nome} enviou ${d.tipo === "atestado" ? "um atestado" : "uma declaração"}`,
      tituloSemNome: "Novo documento enviado por um funcionário",
      corpo: "Aguardando a sua aprovação em Atestados.",
      url: "/painel/atestados",
    }),
  );
  revalidatePath("/meu-ponto/atestados");
  return { sucesso: "Documento enviado! O RH vai conferir e aprovar." };
}

export type EstadoPedidoAjuste = { erro?: string; sucesso?: string };

const motivoPedido = z.string().trim().min(10, "Explique o que aconteceu (mínimo de 10 letras).").max(300, "Motivo muito longo.");
const esquemaPedido = z.discriminatedUnion("tipo", [
  z.object({
    tipo: z.literal("incluir"),
    dia: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Informe o horário em que você chegou ou saiu."),
    tipo_marcacao: z.enum(["entrada", "saida_almoco", "volta_almoco", "saida"], { error: "Escolha o tipo da batida." }),
    motivo: motivoPedido,
  }),
  z.object({
    tipo: z.literal("desconsiderar"),
    nsr: z.coerce.number().int().positive({ error: "Escolha a batida errada." }),
    motivo: motivoPedido,
  }),
]);

/** Pedido de correção de batida pelo Meu ponto: fica pendente até o RH aprovar. */
export async function pedirAjustePortal(_anterior: EstadoPedidoAjuste, formData: FormData): Promise<EstadoPedidoAjuste> {
  const sessao = await obterSessao();
  if (!sessao?.portal) redirect("/meu-ponto/entrar");
  const v = esquemaPedido.safeParse(Object.fromEntries(formData));
  if (!v.success) return { erro: v.error.issues[0]?.message ?? "Confira os campos." };
  const d = v.data;
  const hoje = new Date().toISOString().slice(0, 10);
  const { data } = await sessao.supabase.rpc("meu_ponto", { p_de: hoje, p_ate: hoje });
  const funcionario = (data as { funcionario?: { id: string; nome: string; fuso: string } } | null)?.funcionario;
  if (!funcionario) return { erro: "O seu acesso está bloqueado. Fale com o RH." };

  const { error } = await sessao.supabase.rpc("solicitar_ajuste", {
    p_tipo: d.tipo,
    p_nsr: d.tipo === "desconsiderar" ? d.nsr : null,
    p_data_hora: d.tipo === "incluir" ? instanteNoFuso(d.dia, d.hora, funcionario.fuso) : null,
    p_tipo_marcacao: d.tipo === "incluir" ? d.tipo_marcacao : null,
    p_motivo: d.motivo,
  });
  if (error) return { erro: mensagemDoBanco(error, "Não foi possível enviar agora. Tente de novo.") };
  after(() =>
    notificarRh(funcionario.id, "ajuste_portal", {
      titulo: `${funcionario.nome} pediu correção de batida`,
      tituloSemNome: "Um funcionário pediu correção de batida",
      corpo: "Aguardando a sua aprovação em Atestados.",
      url: "/painel/atestados",
    }),
  );
  revalidatePath("/meu-ponto", "layout");
  return { sucesso: "Pedido enviado! Vale depois que o RH aprovar." };
}
