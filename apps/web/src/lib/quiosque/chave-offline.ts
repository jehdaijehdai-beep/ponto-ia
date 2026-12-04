import "server-only";
import { constants, createPrivateKey, createPublicKey, generateKeyPairSync, privateDecrypt, type KeyObject } from "node:crypto";
import { criarClienteAdmin } from "@/lib/supabase/admin";

/**
 * Chave do PIN das batidas offline (RSA-OAEP 2048, SHA-256).
 * O tablet recebe só a chave pública: tranca o PIN e não consegue abrir de volta.
 * A privada fica no Vault do banco; na primeira vez o servidor gera o par e guarda.
 */
let cache: Promise<{ privada: KeyObject; publica: string }> | null = null;

async function carregar() {
  const admin = criarClienteAdmin();
  const { data: existente, error } = await admin.rpc("quiosque_chave_offline");
  if (error) throw new Error("Chave offline indisponível.");
  let pem = existente as string | null;
  if (!pem) {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
    const { data, error: e2 } = await admin.rpc("quiosque_chave_offline", { p_nova: privateKey });
    if (e2 || !data) throw new Error("Chave offline indisponível.");
    pem = data as string;
  }
  const privada = { key: pem, format: "pem" as const };
  const publica = createPublicKey(privada).export({ type: "spki", format: "der" }).toString("base64");
  return { privada: createPrivateKey(privada), publica };
}

function chaves() {
  cache ??= carregar().catch((e) => {
    cache = null;
    throw e;
  });
  return cache;
}

/** Chave pública (SPKI em base64) que o tablet usa para trancar o PIN. */
export async function chavePublicaOffline(): Promise<string | null> {
  try {
    return (await chaves()).publica;
  } catch {
    return null;
  }
}

/**
 * Abre o PIN trancado pelo tablet (null = pacote inválido). O conteúdo é {"pin":"123456","id":"<id_local>"}: o PIN só vale
 * para a batida em que foi digitado (não dá para reaproveitar o pacote em outra batida).
 */
export async function abrirPinOffline(cifrado: string, idLocal: string): Promise<string | null> {
  // Falha ao carregar a chave sobe como erro (o tablet tenta de novo depois); pacote que não abre = PIN inválido.
  const { privada } = await chaves();
  try {
    const claro = privateDecrypt({ key: privada, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, Buffer.from(cifrado, "base64"));
    const dados = JSON.parse(claro.toString("utf8")) as { pin?: unknown; id?: unknown };
    if (dados.id !== idLocal || typeof dados.pin !== "string" || !/^\d{6}$/.test(dados.pin)) return null;
    return dados.pin;
  } catch {
    return null;
  }
}
