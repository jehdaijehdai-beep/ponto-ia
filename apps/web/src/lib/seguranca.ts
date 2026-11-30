import "server-only";
import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { serverEnv } from "@/lib/env.server";

/** HMAC do e-mail: permite contar tentativas sem gravar o e-mail em texto. */
export function hashEmail(email: string): string {
  return createHmac("sha256", serverEnv.LOGIN_HASH_SECRET).update(email.trim().toLowerCase()).digest("hex");
}

/** IP do cliente (primeiro da cadeia X-Forwarded-For, definido pela Vercel/proxy reverso). */
export async function obterIp(): Promise<string> {
  const h = await headers();
  const xff = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return (xff || h.get("x-real-ip") || "").slice(0, 64);
}

export function captchaAtivo(): boolean {
  return !!serverEnv.TURNSTILE_SECRET_KEY && !!process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
}

/** Valida o token do Cloudflare Turnstile no servidor. */
export async function verificarCaptcha(token: string | null, ip: string): Promise<boolean> {
  if (!captchaAtivo()) return true;
  if (!token) return false;
  const body = new URLSearchParams({ secret: serverEnv.TURNSTILE_SECRET_KEY, response: token });
  if (ip) body.set("remoteip", ip);
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(5000),
    });
    const json = (await res.json()) as { success?: boolean };
    return json.success === true;
  } catch {
    return false;
  }
}

