/**
 * Fila das batidas feitas sem internet, guardada no próprio tablet (IndexedDB).
 * - Cada batida é cifrada (AES-GCM 256) com uma chave que o navegador cria e não deixa exportar.
 * - O PIN vai trancado com a chave pública do servidor (RSA-OAEP): nem o tablet consegue abrir de volta.
 * - Também guarda o que o tablet precisa para funcionar sem internet: dados da empresa, lista de nomes e o relógio.
 * Só roda no navegador.
 */
import type { TipoMarcacao } from "@/components/quiosque/tipos";
import type { BaseRelogio } from "./offline-regras";

const BANCO = "ponto-ia-quiosque";
const VERSAO = 1;

export type ItemFila = {
  id: string;
  funcionario: string;
  nome: string;
  tipo: TipoMarcacao;
  /** Hora oficial (ms), contada a partir da hora do servidor. */
  instante: number;
  /** Relógio do aparelho no momento (ms), guardado só para auditoria. */
  instanteDispositivo: number;
  fonteRelogio: "monotonico" | "dispositivo";
  /** PIN trancado com a chave pública do servidor (base64). */
  pinCifrado: string;
  foto: Blob;
};

type Registro = { id: string; instante: number; iv: Uint8Array<ArrayBuffer>; dados: ArrayBuffer; ivFoto: Uint8Array<ArrayBuffer>; foto: ArrayBuffer; tipoFoto: string };

function abrir(): Promise<IDBDatabase> {
  return new Promise((ok, falha) => {
    const req = indexedDB.open(BANCO, VERSAO);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("fila")) db.createObjectStore("fila", { keyPath: "id" });
      if (!db.objectStoreNames.contains("geral")) db.createObjectStore("geral");
    };
    req.onsuccess = () => ok(req.result);
    req.onerror = () => falha(req.error);
  });
}

async function operar<T>(loja: "fila" | "geral", modo: IDBTransactionMode, fazer: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await abrir();
  try {
    return await new Promise<T>((ok, falha) => {
      const tx = db.transaction(loja, modo);
      const req = fazer(tx.objectStore(loja));
      tx.oncomplete = () => ok(req.result);
      tx.onerror = () => falha(tx.error);
      tx.onabort = () => falha(tx.error);
    });
  } finally {
    db.close();
  }
}

export const lerGeral = <T>(chave: string) => operar<T | undefined>("geral", "readonly", (s) => s.get(chave) as IDBRequest<T | undefined>);
export const gravarGeral = (chave: string, valor: unknown) => operar("geral", "readwrite", (s) => s.put(valor, chave));

/** Chave AES do tablet: criada uma vez, não exportável (o código da página usa, mas não consegue copiar). */
async function chaveLocal(): Promise<CryptoKey> {
  const existente = await lerGeral<CryptoKey>("chave");
  if (existente) return existente;
  const nova = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  await gravarGeral("chave", nova);
  return nova;
}

/** Tranca o PIN para o servidor. O pacote leva o id da batida: não serve para outra batida. */
export async function trancarPin(pin: string, idLocal: string, chavePublicaB64: string): Promise<string> {
  const spki = Uint8Array.from(atob(chavePublicaB64), (c) => c.charCodeAt(0));
  const chave = await crypto.subtle.importKey("spki", spki, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
  const cifrado = await crypto.subtle.encrypt({ name: "RSA-OAEP" }, chave, new TextEncoder().encode(JSON.stringify({ pin, id: idLocal })));
  return btoa(String.fromCharCode(...new Uint8Array(cifrado)));
}

export async function guardarNaFila(item: ItemFila): Promise<void> {
  const chave = await chaveLocal();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ivFoto = crypto.getRandomValues(new Uint8Array(12));
  const { foto, ...resto } = item;
  const dados = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, chave, new TextEncoder().encode(JSON.stringify(resto)));
  const fotoCifrada = await crypto.subtle.encrypt({ name: "AES-GCM", iv: ivFoto }, chave, await foto.arrayBuffer());
  const registro: Registro = { id: item.id, instante: item.instante, iv, dados, ivFoto, foto: fotoCifrada, tipoFoto: foto.type || "image/jpeg" };
  await operar("fila", "readwrite", (s) => s.add(registro));
}

/** Itens da fila na ordem em que as batidas foram feitas. */
export async function lerFila(): Promise<ItemFila[]> {
  const registros = await operar<Registro[]>("fila", "readonly", (s) => s.getAll() as IDBRequest<Registro[]>);
  if (!registros.length) return [];
  const chave = await chaveLocal();
  const itens: ItemFila[] = [];
  for (const r of registros.sort((a, b) => a.instante - b.instante)) {
    try {
      const dados = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: r.iv }, chave, r.dados))) as Omit<ItemFila, "foto">;
      const foto = new Blob([await crypto.subtle.decrypt({ name: "AES-GCM", iv: r.ivFoto }, chave, r.foto)], { type: r.tipoFoto });
      itens.push({ ...dados, foto });
    } catch {
      /* item ilegível (chave perdida): fica na fila e aparece na contagem */
    }
  }
  return itens;
}

/** Resumo sem abrir os dados: quantidade e hora da mais antiga. */
export async function resumoFila(): Promise<{ quantidade: number; maisAntiga: number | null; ultima: number }> {
  const registros = await operar<Registro[]>("fila", "readonly", (s) => s.getAll() as IDBRequest<Registro[]>);
  const instantes = registros.map((r) => r.instante);
  return { quantidade: registros.length, maisAntiga: instantes.length ? Math.min(...instantes) : null, ultima: instantes.length ? Math.max(...instantes) : 0 };
}

export const removerDaFila = (id: string) => operar("fila", "readwrite", (s) => s.delete(id));

export type CacheQuiosque = {
  base: BaseRelogio;
  funcionarios?: { id: string; nome: string }[];
};
