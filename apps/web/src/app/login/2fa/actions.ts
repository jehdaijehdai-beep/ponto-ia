"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { destinoAposLogin, exigirUsuario } from "@/lib/auth/dal";
import { caminhoInterno } from "@/lib/url";

export type EstadoCadastro2FA = { erro?: string; factorId?: string; qr?: string; segredo?: string };
export type EstadoVerificar2FA = { erro?: string };

const codigoSchema = z.string().regex(/^\d{6}$/, "O código tem 6 números.");
const uuidSchema = z.uuid();

/** Inicia o cadastro de um autenticador (TOTP): devolve QR Code e chave manual. */
export async function iniciarCadastro2FA(): Promise<EstadoCadastro2FA> {
  const { supabase } = await exigirUsuario();

  // Remove cadastros iniciados e não concluídos (evita acumular fatores pendentes).
  const { data: fatores } = await supabase.auth.mfa.listFactors();
  for (const f of fatores?.all ?? []) {
    if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  }

  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    issuer: "Ponto.IA",
    friendlyName: `Autenticador ${new Date().toISOString().slice(0, 10)}`,
  });
  if (error || !data) return { erro: "Não foi possível iniciar o cadastro. Tente novamente." };

  return { factorId: data.id, qr: data.totp.qr_code, segredo: data.totp.secret };
}

/** Confirma o código (cadastro ou login) e eleva a sessão para AAL2. */
export async function verificar2FA(_anterior: EstadoVerificar2FA, formData: FormData): Promise<EstadoVerificar2FA> {
  const { supabase } = await exigirUsuario();

  const codigo = codigoSchema.safeParse(String(formData.get("codigo") ?? "").replace(/\s/g, ""));
  if (!codigo.success) return { erro: "Digite os 6 números do aplicativo autenticador." };

  let factorId = String(formData.get("factorId") ?? "");
  if (!uuidSchema.safeParse(factorId).success) {
    const { data: fatores } = await supabase.auth.mfa.listFactors();
    factorId = fatores?.totp?.[0]?.id ?? "";
  }
  if (!factorId) return { erro: "Nenhum autenticador cadastrado." };

  const { data: desafio, error: erroDesafio } = await supabase.auth.mfa.challenge({ factorId });
  if (erroDesafio || !desafio) return { erro: "Muitas tentativas. Aguarde um instante e tente de novo." };

  const { error } = await supabase.auth.mfa.verify({ factorId, challengeId: desafio.id, code: codigo.data });
  if (error) return { erro: "Código inválido ou expirado. Confira o horário do celular e tente de novo." };

  const proximo = formData.get("next");
  if (typeof proximo === "string" && proximo) redirect(caminhoInterno(proximo));
  redirect(await destinoAposLogin());
}
