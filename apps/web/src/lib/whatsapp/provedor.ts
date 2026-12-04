/**
 * Adaptador de WhatsApp: o sistema só conhece esta interface. Hoje a única implementação é a UAZAPI
 * (não é a API oficial da Meta — risco de bloqueio do número). Trocar pela API oficial = nova classe aqui.
 * Documentação seguida: docs.uazapi.com (v3.0.2) — cabeçalho `token`, /instance/connect, /instance/status,
 * /instance/disconnect, /send/text, /webhook.
 */

import QRCode from "qrcode";

export type StatusConexao = { status: "desconectado" | "conectando" | "conectado"; numero: string | null; qrcode: string | null; paircode: string | null };
export type ResultadoEnvio = { ok: true; id: string } | { ok: false; erro: string; definitivo: boolean };

export interface ProvedorWhatsApp {
  conectar(): Promise<StatusConexao>;
  status(): Promise<StatusConexao>;
  desconectar(): Promise<void>;
  configurarWebhook(url: string): Promise<void>;
  enviarTexto(numero: string, texto: string): Promise<ResultadoEnvio>;
}

/** Confere se o servidor está na lista permitida (só https e sufixos autorizados). */
export function servidorPermitido(url: string, permitidos: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.pathname.replace(/\/$/, "") !== "") return false;
  const host = u.port ? `${u.hostname}:${u.port}` : u.hostname;
  return permitidos
    .split(",")
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean)
    .some((p) => (p.startsWith(".") ? u.hostname.toLowerCase().endsWith(p) && u.hostname.length > p.length : host.toLowerCase() === p));
}

/** "5585987654321" → "+55 85 •••••-4321" (para telas e registros). */
export function mascararNumero(n: string): string {
  return n.length >= 12 ? `+${n.slice(0, 2)} ${n.slice(2, 4)} ${"•".repeat(n.length - 8)}-${n.slice(-4)}` : "•••";
}

type RespostaUazapi = {
  response?: string;
  instance?: { status?: string; qrcode?: string; paircode?: string };
  status?: { connected?: boolean; loggedIn?: boolean; jid?: { user?: string } | null };
  connected?: boolean;
  loggedIn?: boolean;
  jid?: { user?: string } | null;
  id?: string;
  messageid?: string;
  error?: string;
};

export class Uazapi implements ProvedorWhatsApp {
  constructor(
    private servidor: string,
    private token: string,
    private tempoLimiteMs = 15000,
    /** Intervalo entre as consultas enquanto a UAZAPI ainda prepara o QR Code. */
    private esperaQrMs = 1500,
  ) {}

  private async chamar(metodo: "GET" | "POST", caminho: string, corpo?: unknown): Promise<{ http: number; dados: RespostaUazapi }> {
    const r = await fetch(`${this.servidor}${caminho}`, {
      method: metodo,
      headers: { token: this.token, "Content-Type": "application/json", Accept: "application/json" },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: AbortSignal.timeout(this.tempoLimiteMs),
      cache: "no-store",
      redirect: "error",
    });
    const dados = (await r.json().catch(() => ({}))) as RespostaUazapi;
    return { http: r.status, dados };
  }

  private async interpretar(d: RespostaUazapi): Promise<StatusConexao> {
    const conectado = d.status?.connected ?? d.connected ?? d.instance?.status === "connected";
    const logado = d.status?.loggedIn ?? d.loggedIn ?? true;
    const jid = d.status?.jid ?? d.jid;
    const qrcode = await normalizarQrCode(d.instance?.qrcode);
    const paircode = d.instance?.paircode?.trim() || null;
    const st =
      conectado && logado
        ? "conectado"
        : d.instance?.status === "connecting" || /^connecting$/i.test(d.response ?? "") || qrcode || paircode
          ? "conectando"
          : "desconectado";
    return { status: st, numero: st === "conectado" && jid?.user && /^\d{10,15}$/.test(jid.user) ? jid.user : null, qrcode: st === "conectado" ? null : qrcode, paircode: st === "conectado" ? null : paircode };
  }

  private erroHttp(http: number): Error {
    if (http === 401) return new Error("Token da instância recusado pela UAZAPI. Use o token da instância (não o token de administrador).");
    if (http === 404) return new Error("A UAZAPI não encontrou a instância deste token. Confira o token.");
    if (http === 429 || http === 503) return new Error("A UAZAPI está ocupada agora. Espere alguns segundos e tente de novo.");
    return new Error(`A UAZAPI respondeu ${http}.`);
  }

  async conectar() {
    const { http, dados } = await this.chamar("POST", "/instance/connect", {});
    // 409 = já existe uma conexão em andamento: segue consultando o status (a documentação pede para não repetir o connect).
    if (http >= 400 && http !== 409) throw this.erroHttp(http);
    let s = http === 409 ? await this.status() : await this.interpretar(dados);
    // O connect só inicia a conexão: o QR Code costuma aparecer alguns segundos depois, no /instance/status.
    for (let i = 0; i < 5 && s.status !== "conectado" && !s.qrcode && !s.paircode; i++) {
      await new Promise((r) => setTimeout(r, this.esperaQrMs));
      s = await this.status();
    }
    // O pedido foi aceito: se o QR ainda não veio, a tela continua consultando.
    return s.status === "desconectado" ? { ...s, status: "conectando" as const } : s;
  }

  async status() {
    const { http, dados } = await this.chamar("GET", "/instance/status");
    if (http >= 400) throw this.erroHttp(http);
    return this.interpretar(dados);
  }

  async desconectar() {
    await this.chamar("POST", "/instance/disconnect");
  }

  async configurarWebhook(url: string) {
    const { http } = await this.chamar("POST", "/webhook", { enabled: true, url, events: ["messages_update"], excludeMessages: ["wasSentByApi"] });
    if (http >= 400) throw new Error(`Não foi possível configurar o webhook (${http}).`);
  }

  async enviarTexto(numero: string, texto: string): Promise<ResultadoEnvio> {
    try {
      const { http, dados } = await this.chamar("POST", "/send/text", { number: numero, text: texto, linkPreview: false });
      if (http >= 200 && http < 300 && (dados.messageid || dados.id)) return { ok: true, id: String(dados.messageid ?? dados.id) };
      // 400/401/404: não adianta repetir. 429/5xx: tenta de novo mais tarde.
      return { ok: false, erro: `HTTP ${http}${dados.error ? `: ${String(dados.error).slice(0, 200)}` : ""}`, definitivo: http === 400 || http === 401 || http === 404 };
    } catch (e) {
      // Tempo esgotado pode ter sido processado; a fila só reenvia depois de esperar (não em seguida).
      return { ok: false, erro: (e as Error).name === "TimeoutError" ? "Tempo esgotado" : "Falha de rede", definitivo: false };
    }
  }
}

/**
 * A UAZAPI documenta o QR como "base64", às vezes já com o prefixo `data:`. Aceita os dois formatos e,
 * se vier o texto puro do QR, desenha a imagem aqui (a tela só aceita imagens `data:` pela política de segurança).
 */
export async function normalizarQrCode(v: string | null | undefined): Promise<string | null> {
  const t = v?.replace(/\s+/g, "");
  if (!t) return null;
  if (/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(t)) return t;
  if (/^(iVBORw0KGgo|\/9j\/|R0lGOD)[A-Za-z0-9+/=]+$/.test(t)) return `data:image/${t.startsWith("/9j/") ? "jpeg" : t.startsWith("R0lGOD") ? "gif" : "png"};base64,${t}`;
  if (/^https?:/i.test(t) || t.length > 2000) return null;
  return QRCode.toDataURL(t, { margin: 1, width: 320 });
}

/**
 * Cria uma instância na UAZAPI com o token principal da conta da Evolution (docs v3.0.2: POST /instance/create,
 * cabeçalho `admintoken`, corpo `{ name, systemName }`). Devolve o token da nova instância.
 */
export async function criarInstanciaUazapi(servidor: string, admintoken: string, nome: string, tempoLimiteMs = 15000): Promise<string> {
  const r = await fetch(`${servidor}/instance/create`, {
    method: "POST",
    headers: { admintoken, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ name: nome, systemName: "Ponto.IA" }),
    signal: AbortSignal.timeout(tempoLimiteMs),
    cache: "no-store",
    redirect: "error",
  });
  const dados = (await r.json().catch(() => ({}))) as { token?: string; instance?: { token?: string }; error?: string };
  if (r.status === 401 || r.status === 403) throw new Error("Token principal da UAZAPI recusado. Confira em Configurações.");
  if (r.status === 429) throw new Error("A conta da UAZAPI chegou ao limite de instâncias.");
  const token = dados.token ?? dados.instance?.token;
  if (!r.ok || !token) throw new Error("A UAZAPI não criou a instância. Tente de novo em instantes.");
  return token;
}
