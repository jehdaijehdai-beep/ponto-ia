"use server";

import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  type AuthenticatorTransport,
  type PublicKeyCredentialCreationOptionsJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { obterSessao } from "@/lib/auth/dal";
import { nomeDoAparelho } from "@/lib/portal/aparelho";
import { conferirSenhaDaBatida, siteDaChave } from "@/lib/portal/batida-celular";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import type { ContextoBatida } from "./actions";

type Resultado = { ok: true } | { ok: false; erro: string };

const esquemaCadastro = z.object({
  id: z.string().min(16).max(1400),
  rawId: z.string().min(16).max(1400),
  type: z.literal("public-key"),
  response: z.object({
    clientDataJSON: z.string().max(5000),
    attestationObject: z.string().max(20_000),
    transports: z.array(z.string().max(20)).max(10).optional(),
    authenticatorData: z.string().max(20_000).optional(),
    publicKey: z.string().max(5000).optional(),
    publicKeyAlgorithm: z.number().optional(),
  }),
  clientExtensionResults: z.record(z.string(), z.unknown()).default({}),
  authenticatorAttachment: z.enum(["platform", "cross-platform"]).optional(),
});

async function contexto() {
  const sessao = await obterSessao();
  if (!sessao?.portal) redirect("/meu-ponto/entrar");
  const { data } = await sessao.supabase.rpc("portal_batida_contexto");
  return { sessao, ctx: data as ContextoBatida | null };
}

/**
 * Ativar a digital, passo 1: confere a senha do Meu ponto (quem pegar o celular destravado não ativa a própria
 * digital na conta de outro) e devolve o pedido que o celular vai assinar. O pedido vale 2 minutos.
 */
export async function iniciarCadastroDigital(senha: string): Promise<{ ok: true; opcoes: PublicKeyCredentialCreationOptionsJSON } | { ok: false; erro: string }> {
  const { sessao, ctx } = await contexto();
  if (!ctx) return { ok: false, erro: "O seu acesso está bloqueado. Fale com o RH." };
  if (!ctx.liberada) return { ok: false, erro: "A batida pelo celular não está liberada para você. Fale com o RH." };
  if (typeof senha !== "string" || senha.length === 0 || senha.length > 200) return { ok: false, erro: "Digite a sua senha do Meu ponto." };
  const s = await conferirSenhaDaBatida(ctx.funcionario_id, senha);
  if (!s.ok) return s;

  const { data: chaves } = await sessao.supabase.rpc("portal_chaves_acesso");
  const lista = (chaves ?? []) as { credencial_id: string; transportes: string[] }[];
  const { rpID } = await siteDaChave();
  const opcoes = await generateRegistrationOptions({
    rpName: "Ponto.IA",
    rpID,
    userName: ctx.nome,
    userDisplayName: ctx.nome,
    userID: new TextEncoder().encode(ctx.funcionario_id),
    attestationType: "none",
    timeout: 60_000,
    excludeCredentials: lista.map((c) => ({ id: c.credencial_id, transports: c.transportes as AuthenticatorTransport[] })),
    // Leitor do próprio aparelho (digital, rosto ou PIN da tela), sempre conferindo quem é.
    authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "preferred", userVerification: "required" },
  });
  const { error } = await sessao.supabase.rpc("portal_guardar_desafio", { p_tipo: "cadastro", p_desafio: opcoes.challenge });
  if (error) return { ok: false, erro: error.code === "P0001" ? error.message : "Não foi possível agora. Tente de novo." };
  return { ok: true, opcoes };
}

/** Ativar a digital, passo 2: confere a resposta do celular e guarda só a chave pública. */
export async function concluirCadastroDigital(resposta: unknown): Promise<Resultado> {
  const { sessao, ctx } = await contexto();
  if (!ctx?.liberada) return { ok: false, erro: "A batida pelo celular não está liberada para você. Fale com o RH." };
  const a = esquemaCadastro.safeParse(resposta);
  if (!a.success) return { ok: false, erro: "Não foi possível ativar a digital. Tente de novo." };

  const { data: desafio } = await sessao.supabase.rpc("portal_consumir_desafio", { p_tipo: "cadastro" });
  if (typeof desafio !== "string") return { ok: false, erro: "O tempo para encostar o dedo acabou. Comece de novo." };

  const { rpID, origem } = await siteDaChave();
  let credencial: { id: string; publicKey: Uint8Array<ArrayBuffer>; counter: number; transports?: string[] };
  try {
    const r = await verifyRegistrationResponse({
      response: a.data as RegistrationResponseJSON,
      expectedChallenge: desafio,
      expectedOrigin: origem,
      expectedRPID: rpID,
      requireUserVerification: true,
    });
    if (!r.verified) return { ok: false, erro: "Não foi possível ativar a digital. Tente de novo." };
    credencial = r.registrationInfo.credential;
  } catch {
    return { ok: false, erro: "Não foi possível ativar a digital. Tente de novo." };
  }

  const { error } = await criarClienteAdmin().rpc("salvar_chave_acesso", {
    p_funcionario: ctx.funcionario_id,
    p_credencial: credencial.id,
    p_chave_publica: isoBase64URL.fromBuffer(credencial.publicKey),
    p_contador: credencial.counter,
    p_transportes: credencial.transports ?? [],
    p_aparelho: nomeDoAparelho((await headers()).get("user-agent")),
  });
  if (error) return { ok: false, erro: error.code === "P0001" ? error.message : "Não foi possível ativar a digital. Tente de novo." };
  revalidatePath("/meu-ponto/bater");
  return { ok: true };
}

/** O funcionário desliga a digital de um celular dele (trocou ou perdeu o aparelho). */
export async function desligarMinhaDigital(id: string): Promise<Resultado> {
  const sessao = await obterSessao();
  if (!sessao?.portal) redirect("/meu-ponto/entrar");
  if (!z.uuid().safeParse(id).success) return { ok: false, erro: "Celular não encontrado." };
  const { error } = await sessao.supabase.rpc("portal_desligar_chave", { p_id: id });
  if (error) return { ok: false, erro: error.code === "P0001" ? error.message : "Não foi possível desligar agora. Tente de novo." };
  revalidatePath("/meu-ponto/bater");
  return { ok: true };
}
