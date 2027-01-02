import "server-only";
import { createClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { publicEnv } from "@/lib/env";
import { hashEmail, obterIp } from "@/lib/seguranca";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { emailDoPortal } from "./servidor";

/**
 * Site que a digital (chave de acesso) fica ligada. A chave criada num endereço só vale nele:
 * quem ativou em ponto.jehdai.com.br precisa bater por esse endereço.
 */
export async function siteDaChave(): Promise<{ rpID: string; origem: string }> {
  const h = await headers();
  const host = h.get("host") ?? "";
  const rpID = host.split(":")[0].toLowerCase();
  const local = rpID === "localhost";
  return { rpID, origem: `${local ? "http" : "https"}://${host}` };
}

/**
 * Confere a senha do Meu ponto do funcionário, com o mesmo freio de tentativas do login
 * (numa chave só da batida desta pessoa). Usado na batida com senha e para ativar a digital.
 */
export async function conferirSenhaDaBatida(funcionarioId: string, senha: string): Promise<{ ok: true } | { ok: false; erro: string }> {
  const ip = await obterIp();
  const chave = hashEmail(`batida:${funcionarioId}`);
  const admin = criarClienteAdmin();
  const { data: status } = await admin.rpc("login_status", { p_email_hash: chave, p_ip: ip || null }).single<{ bloqueado: boolean }>();
  if (status?.bloqueado) return { ok: false, erro: "Muitas tentativas com a senha errada. Aguarde 15 minutos." };
  const ok = await conferirSenha(emailDoPortal(funcionarioId), senha);
  await admin.rpc("registrar_tentativa_login", { p_email_hash: chave, p_ip: ip || null, p_sucesso: ok });
  if (!ok) return { ok: false, erro: "Senha incorreta. É a mesma senha que você usa para entrar no Meu ponto." };
  return { ok: true };
}

/** Confere a senha num cliente à parte (não mexe na sessão do navegador) e encerra só essa sessão de teste. */
async function conferirSenha(email: string, senha: string): Promise<boolean> {
  const cliente = createClient(publicEnv.NEXT_PUBLIC_SUPABASE_URL, publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await cliente.auth.signInWithPassword({ email, password: senha });
  if (error || !data.session) return false;
  await cliente.auth.signOut({ scope: "local" }).catch(() => undefined);
  return true;
}
