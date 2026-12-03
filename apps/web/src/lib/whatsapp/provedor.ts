/**
 * Adaptador de WhatsApp: o sistema só conhece esta interface. Hoje a única implementação é a UAZAPI
 * (não é a API oficial da Meta — risco de bloqueio do número). Trocar pela API oficial = nova classe aqui.
 * Documentação seguida: docs.uazapi.com (v3.0.2) — cabeçalho `token`, /instance/connect, /instance/status,
 * /instance/disconnect, /send/text, /webhook.
 */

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

  private interpretar(d: RespostaUazapi): StatusConexao {
    const conectado = d.status?.connected ?? d.connected ?? d.instance?.status === "connected";
    const jid = d.status?.jid ?? d.jid;
    const st = d.instance?.status === "connecting" ? "conectando" : conectado && (d.status?.loggedIn ?? d.loggedIn ?? true) ? "conectado" : d.instance?.qrcode ? "conectando" : "desconectado";
    return { status: st, numero: st === "conectado" && jid?.user && /^\d{10,15}$/.test(jid.user) ? jid.user : null, qrcode: d.instance?.qrcode || null, paircode: d.instance?.paircode || null };
  }

  async conectar() {
    const { http, dados } = await this.chamar("POST", "/instance/connect", {});
    if (http === 401) throw new Error("Token da instância recusado pela UAZAPI.");
    if (http >= 400 && http !== 409) throw new Error(`A UAZAPI respondeu ${http}.`);
    // 409 = já está conectando: consulta o status (a documentação pede para não repetir o connect).
    return http === 409 ? this.status() : this.interpretar(dados);
  }

  async status() {
    const { http, dados } = await this.chamar("GET", "/instance/status");
    if (http === 401) throw new Error("Token da instância recusado pela UAZAPI.");
    if (http >= 400) throw new Error(`A UAZAPI respondeu ${http}.`);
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
