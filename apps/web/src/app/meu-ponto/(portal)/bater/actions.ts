"use server";

import { randomUUID } from "node:crypto";
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { obterSessao } from "@/lib/auth/dal";
import { detectarTipoImagem } from "@/lib/imagem";
import { conferirSenhaDaBatida, regiaoDaInternet, siteDaChave } from "@/lib/portal/batida-celular";
import { notificarBatida } from "@/lib/push";
import { obterIp } from "@/lib/seguranca";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { enfileirarMensagensDaBatida } from "@/lib/whatsapp/mensagens";
import { processarFila } from "@/lib/whatsapp/servidor";

export type ContextoBatida = {
  funcionario_id: string;
  empresa_id: string;
  filial_id: string;
  nome: string;
  liberada: boolean;
  /** Trabalho externo: não confere área, só registra o local. */
  externa: boolean;
  proxima: "entrada" | "saida_almoco" | "volta_almoco" | "saida";
  filial: string;
  fuso: string;
  tem_area: boolean;
  raio_m: number;
  /** Tem pelo menos um celular com a digital ativada. */
  tem_digital: boolean;
};

export type ResultadoBatida =
  | { status: "ok"; hash: string; tipo: string; dataHora: string; fuso: string; nsr: number; area: "dentro" | "fora" | "sem_localizacao" | "sem_area" | "externo" }
  /** Com a digital, devolve a confirmação já feita para o "registrar mesmo assim" não pedir o dedo de novo. */
  | { status: "recente"; segundos: number; confirmacao?: string }
  | { status: "erro"; erro: string };

const TAMANHO_MAXIMO_FOTO = 600 * 1024;
const numero = (min: number, max: number) => z.coerce.number().min(min).max(max).optional();

const esquema = z.object({
  tipo: z.enum(["entrada", "saida_almoco", "volta_almoco", "saida"]),
  latitude: numero(-90, 90),
  longitude: numero(-180, 180),
  precisao: numero(0, 100000),
  confirmar: z.enum(["sim", "nao"]).default("nao"),
  senha: z.string().max(200).optional(),
  assinatura: z.string().max(20_000).optional(),
  confirmacao: z.uuid().optional(),
});

const esquemaAssinatura = z.object({
  id: z.string().min(16).max(1400),
  rawId: z.string().min(16).max(1400),
  type: z.literal("public-key"),
  response: z.object({
    clientDataJSON: z.string().max(8000),
    authenticatorData: z.string().max(8000),
    signature: z.string().max(8000),
    userHandle: z.string().max(200).optional(),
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

/** Passo 1 da batida com a digital: o desafio que o celular vai assinar (vale 2 minutos, uma vez só). */
export async function iniciarBatidaDigital(): Promise<{ ok: true; opcoes: PublicKeyCredentialRequestOptionsJSON } | { ok: false; erro: string }> {
  const { sessao, ctx } = await contexto();
  if (!ctx) return { ok: false, erro: "O seu acesso está bloqueado. Fale com o RH." };
  if (!ctx.liberada) return { ok: false, erro: "A batida pelo celular não está liberada para você. Fale com o RH." };
  const { data: chaves } = await sessao.supabase.rpc("portal_chaves_acesso");
  const lista = (chaves ?? []) as { credencial_id: string; transportes: string[] }[];
  if (lista.length === 0) return { ok: false, erro: "Ative a digital neste celular primeiro." };
  const { rpID } = await siteDaChave();
  const opcoes = await generateAuthenticationOptions({
    rpID,
    userVerification: "required",
    timeout: 60_000,
    allowCredentials: lista.map((c) => ({ id: c.credencial_id, transports: c.transportes as AuthenticatorTransport[] })),
  });
  const { error } = await sessao.supabase.rpc("portal_guardar_desafio", { p_tipo: "batida", p_desafio: opcoes.challenge });
  if (error) return { ok: false, erro: error.code === "P0001" ? error.message : "Não foi possível agora. Tente de novo." };
  return { ok: true, opcoes };
}

/**
 * Batida pelo celular (Meu ponto). Três jeitos de confirmar que é a própria pessoa:
 *  - digital do celular (assinatura conferida aqui com a chave pública guardada);
 *  - senha do Meu ponto + selfie;
 *  - "registrar mesmo assim" depois de uma batida recente com a digital (reusa a confirmação, que vale 2 minutos).
 * Depois de conferir, o servidor emite uma confirmação de uso único e o banco só registra com ela.
 * Hora, NSR e hash vêm do banco; a localização só é enviada junto com a batida.
 */
export async function baterPontoCelular(formData: FormData): Promise<ResultadoBatida> {
  const { sessao, ctx } = await contexto();
  if (!ctx) return { status: "erro", erro: "O seu acesso está bloqueado. Fale com o RH." };
  if (!ctx.liberada) return { status: "erro", erro: "A batida pelo celular não está liberada para você. Fale com o RH." };

  const texto = (k: string) => {
    const v = formData.get(k);
    return typeof v === "string" && v !== "" ? v : undefined;
  };
  const v = esquema.safeParse({
    tipo: texto("tipo"), latitude: texto("latitude"), longitude: texto("longitude"), precisao: texto("precisao"),
    confirmar: texto("confirmar"), senha: texto("senha"), assinatura: texto("assinatura"), confirmacao: texto("confirmacao"),
  });
  if (!v.success) return { status: "erro", erro: "Dados inválidos. Tente de novo." };
  const d = v.data;
  const admin = criarClienteAdmin();

  let confirmacao: string;
  let caminho: string | null = null;
  let viaDigital = false;
  if (d.confirmacao) {
    if (d.confirmar !== "sim") return { status: "erro", erro: "Dados inválidos. Tente de novo." };
    confirmacao = d.confirmacao;
    viaDigital = true;
  } else if (d.assinatura) {
    const r = await conferirDigital(sessao.supabase, ctx.funcionario_id, d.assinatura);
    if (!r.ok) return { status: "erro", erro: r.erro };
    confirmacao = r.confirmacao;
    viaDigital = true;
  } else {
    if (!d.senha) return { status: "erro", erro: "Digite a sua senha do Meu ponto." };
    const s = await conferirSenhaDaBatida(ctx.funcionario_id, d.senha);
    if (!s.ok) return { status: "erro", erro: s.erro };

    // Selfie obrigatória (JPG ou WEBP, conferida pelos bytes), na pasta da filial com o id do funcionário no nome.
    const foto = formData.get("foto");
    if (!foto || typeof foto === "string" || foto.size === 0) return { status: "erro", erro: "Tire a selfie para registrar." };
    if (foto.size > TAMANHO_MAXIMO_FOTO) return { status: "erro", erro: "Foto muito grande. Tente de novo." };
    const bytes = new Uint8Array(await foto.arrayBuffer());
    const tipo = detectarTipoImagem(bytes);
    if (!tipo || tipo.ext === "png") return { status: "erro", erro: "Foto inválida. Tente de novo." };
    const dia = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.fuso }).format(new Date());
    caminho = `${ctx.empresa_id}/${ctx.filial_id}/${dia}/c${ctx.funcionario_id}-${randomUUID()}.${tipo.ext}`;
    const { error: erroFoto } = await admin.storage.from("selfies").upload(caminho, bytes, { contentType: tipo.contentType, upsert: false });
    if (erroFoto) return { status: "erro", erro: "Não foi possível salvar a foto. Tente de novo." };

    const { data: token, error: erroToken } = await admin.rpc("emitir_confirmacao_batida", { p_funcionario: ctx.funcionario_id, p_metodo: "senha" });
    if (erroToken || typeof token !== "string") {
      await admin.storage.from("selfies").remove([caminho]);
      return { status: "erro", erro: erroToken?.code === "P0001" ? erroToken.message : "Não foi possível registrar agora. Tente de novo." };
    }
    confirmacao = token;
  }

  const temLocal = d.latitude !== undefined && d.longitude !== undefined;
  const rede = regiaoDaInternet(await headers());
  const { data, error } = await sessao.supabase.rpc("portal_registrar_batida", {
    p_tipo: d.tipo,
    p_confirmacao: confirmacao,
    p_foto_path: caminho,
    p_latitude: temLocal ? d.latitude : null,
    p_longitude: temLocal ? d.longitude : null,
    p_precisao_m: temLocal && d.precisao !== undefined ? Math.round(d.precisao) : null,
    p_ip: (await obterIp()) || null,
    p_aparelho: (await headers()).get("user-agent")?.slice(0, 300) ?? null,
    p_confirmar: d.confirmar === "sim",
    p_ip_cidade: rede.cidade,
    p_ip_latitude: rede.latitude,
    p_ip_longitude: rede.longitude,
  });
  const r = data as { status?: string; segundos?: number; area?: string; marcacao?: { id: string; hash: string; tipo: string; data_hora: string; fuso: string; nsr: number } } | null;
  if (caminho && (error || r?.status !== "ok")) await admin.storage.from("selfies").remove([caminho]); // não deixa foto sem batida
  if (error) {
    if (error.code === "P0001") return { status: "erro", erro: error.message };
    if (error.code === "42501") return { status: "erro", erro: "O seu acesso está bloqueado. Fale com o RH." };
    return { status: "erro", erro: "Não foi possível registrar agora. Tente de novo." };
  }
  if (r?.status === "recente") return { status: "recente", segundos: r.segundos ?? 0, confirmacao: viaDigital ? confirmacao : undefined };
  if (r?.status !== "ok" || !r.marcacao) return { status: "erro", erro: "Não foi possível registrar agora. Tente de novo." };

  const m = r.marcacao;
  const origem = `https://${(await headers()).get("host")}`;
  after(() => notificarBatida(m.id));
  after(async () => {
    await enfileirarMensagensDaBatida(m.id, origem);
    await processarFila().catch(() => undefined);
  });
  revalidatePath("/meu-ponto", "layout");
  return { status: "ok", hash: m.hash, tipo: m.tipo, dataHora: m.data_hora, fuso: m.fuso, nsr: m.nsr, area: r.area as "dentro" };
}

type ClienteSessao = NonNullable<Awaited<ReturnType<typeof obterSessao>>>["supabase"];

/** Confere a assinatura do celular (desafio de uso único + chave pública ativa da própria pessoa) e emite a confirmação. */
async function conferirDigital(supabase: ClienteSessao, funcionarioId: string, bruto: string): Promise<{ ok: true; confirmacao: string } | { ok: false; erro: string }> {
  const falhou = { ok: false as const, erro: "Não foi possível confirmar a digital. Tente de novo ou use a senha e a selfie." };
  let json: unknown;
  try {
    json = JSON.parse(bruto);
  } catch {
    return falhou;
  }
  const a = esquemaAssinatura.safeParse(json);
  if (!a.success) return falhou;
  const resposta = a.data as AuthenticationResponseJSON;

  const { data: desafio } = await supabase.rpc("portal_consumir_desafio", { p_tipo: "batida" });
  if (typeof desafio !== "string") return { ok: false, erro: "O tempo para encostar o dedo acabou. Tente de novo." };
  const { data: chave } = await supabase.rpc("portal_chave_para_conferir", { p_credencial: resposta.id });
  const c = chave as { chave_publica: string; contador: number; transportes: string[] } | null;
  if (!c) return { ok: false, erro: "A digital deste celular não está ativada. Ative de novo ou use a senha e a selfie." };

  const { rpID, origem } = await siteDaChave();
  let novoContador: number;
  try {
    const r = await verifyAuthenticationResponse({
      response: resposta,
      expectedChallenge: desafio,
      expectedOrigin: origem,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: { id: resposta.id, publicKey: isoBase64URL.toBuffer(c.chave_publica), counter: Number(c.contador), transports: c.transportes as AuthenticatorTransport[] },
    });
    if (!r.verified) return falhou;
    novoContador = r.authenticationInfo.newCounter;
  } catch {
    return falhou;
  }

  const { data: token, error } = await criarClienteAdmin().rpc("usar_chave_acesso", { p_funcionario: funcionarioId, p_credencial: resposta.id, p_contador: novoContador });
  if (error || typeof token !== "string") return { ok: false, erro: error?.code === "P0001" ? error.message : falhou.erro };
  return { ok: true, confirmacao: token };
}
