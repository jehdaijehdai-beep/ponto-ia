"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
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
