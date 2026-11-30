"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { COOKIE_EMPRESA, destinoAposLogin } from "@/lib/auth/dal";
import { COOKIE_MARCA } from "@/lib/branding";
import { slugValido } from "@/lib/tenant";
import { captchaAtivo, hashEmail, obterIp, verificarCaptcha } from "@/lib/seguranca";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { criarClienteServidor } from "@/lib/supabase/server";

export type EstadoLogin = { erro?: string; exigeCaptcha?: boolean; email?: string };

const esquema = z.object({
  email: z.email().max(254),
  senha: z.string().min(1).max(200),
});

const ERRO_GENERICO = "E-mail ou senha incorretos.";

export async function entrar(_anterior: EstadoLogin, formData: FormData): Promise<EstadoLogin> {
  const dados = esquema.safeParse({ email: formData.get("email"), senha: formData.get("senha") });
  if (!dados.success) return { erro: "Informe um e-mail válido e a senha." };

  const { email, senha } = dados.data;
  const ip = await obterIp();
  const emailHash = hashEmail(email);
  const admin = criarClienteAdmin();

  // 1) Bloqueio por excesso de tentativas (conta e IP)
  const { data: status } = await admin
    .rpc("login_status", { p_email_hash: emailHash, p_ip: ip || null })
    .single<{ bloqueado: boolean; exige_captcha: boolean; falhas: number }>();

  if (status?.bloqueado) {
    return { erro: "Muitas tentativas. Aguarde 15 minutos ou use “Esqueci minha senha”.", email };
  }

  // 2) Captcha depois de 3 falhas (quando configurado)
  if (status?.exige_captcha && captchaAtivo()) {
    const token = formData.get("cf-turnstile-response");
    if (!(await verificarCaptcha(typeof token === "string" ? token : null, ip))) {
      return { erro: "Confirme que você não é um robô.", exigeCaptcha: true, email };
    }
  }

  // 3) Autenticação
  const supabase = await criarClienteServidor();
  const { error } = await supabase.auth.signInWithPassword({ email, password: senha });
  await admin.rpc("registrar_tentativa_login", { p_email_hash: emailHash, p_ip: ip || null, p_sucesso: !error });

  if (error) {
    const falhas = (status?.falhas ?? 0) + 1;
    return { erro: ERRO_GENERICO, exigeCaptcha: captchaAtivo() && falhas >= 3, email };
  }

  // Mantém a marca da empresa nas próximas telas (2FA, escolher empresa).
  const slug = formData.get("slug");
  const jar = await cookies();
  if (typeof slug === "string" && slugValido(slug)) {
    jar.set(COOKIE_MARCA, slug, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 90 });
  }

  redirect(await destinoAposLogin());
}

export async function sair() {
  const supabase = await criarClienteServidor();
  await supabase.auth.signOut({ scope: "local" });
  (await cookies()).delete(COOKIE_EMPRESA);
  redirect("/login");
}
