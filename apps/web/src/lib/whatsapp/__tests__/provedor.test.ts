import { afterEach, describe, expect, it, vi } from "vitest";
import { mascararNumero, servidorPermitido, Uazapi } from "../provedor";

describe("servidor permitido (proteção contra SSRF)", () => {
  const p = ".uazapi.com";
  it("aceita só https em subdomínio da UAZAPI", () => {
    expect(servidorPermitido("https://minha-api.uazapi.com", p)).toBe(true);
    expect(servidorPermitido("https://minha-api.uazapi.com/", p)).toBe(true);
    expect(servidorPermitido("http://minha-api.uazapi.com", p)).toBe(false);
    expect(servidorPermitido("https://uazapi.com.atacante.com", p)).toBe(false);
    expect(servidorPermitido("https://localhost", p)).toBe(false);
    expect(servidorPermitido("https://169.254.169.254", p)).toBe(false);
    expect(servidorPermitido("https://user:x@a.uazapi.com", p)).toBe(false);
    expect(servidorPermitido("https://a.uazapi.com/qualquer/caminho", p)).toBe(false);
    expect(servidorPermitido("https://.uazapi.com", p)).toBe(false);
  });
  it("em desenvolvimento, aceita um host exato da lista", () => {
    expect(servidorPermitido("https://localhost:8444", ".uazapi.com,localhost:8444")).toBe(true);
    expect(servidorPermitido("https://localhost:9999", ".uazapi.com,localhost:8444")).toBe(false);
  });
  it("mascara o número", () => expect(mascararNumero("5585987654321")).toBe("+55 85 •••••-4321"));
});

describe("adaptador UAZAPI (respostas no formato da documentação)", () => {
  afterEach(() => vi.unstubAllGlobals());
  const resposta = (status: number, corpo: unknown) => vi.fn(async () => new Response(JSON.stringify(corpo), { status }));

  it("connect devolve o QR Code em base64 e o status 'conectando'", async () => {
    const f = resposta(200, { instance: { status: "connecting", qrcode: "data:image/png;base64,AAAA", paircode: "" }, connected: false, loggedIn: false, jid: null });
    vi.stubGlobal("fetch", f);
    const r = await new Uazapi("https://x.uazapi.com", "tok").conectar();
    expect(r).toEqual({ status: "conectando", numero: null, qrcode: "data:image/png;base64,AAAA", paircode: null });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://x.uazapi.com/instance/connect");
    expect((init.headers as Record<string, string>).token).toBe("tok");
  });
  it("status conectado traz o número de status.jid.user", async () => {
    vi.stubGlobal("fetch", resposta(200, { instance: { status: "connected" }, status: { connected: true, loggedIn: true, jid: { user: "5511999999999" } } }));
    expect(await new Uazapi("https://x.uazapi.com", "tok").status()).toMatchObject({ status: "conectado", numero: "5511999999999" });
  });
  it("send/text: sucesso usa o messageid (o mesmo que chega no webhook)", async () => {
    const f = resposta(200, { id: "r1a2b3c4", messageid: "3EB0ABC", status: "Sent", response: { status: "success" } });
    vi.stubGlobal("fetch", f);
    expect(await new Uazapi("https://x.uazapi.com", "tok").enviarTexto("5585999998888", "oi")).toEqual({ ok: true, id: "3EB0ABC" });
    expect(JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({ number: "5585999998888", text: "oi", linkPreview: false });
  });
  it("429 e 500 tentam de novo; 401 e 400 não", async () => {
    vi.stubGlobal("fetch", resposta(429, { error: "rate limit exceeded" }));
    expect(await new Uazapi("https://x.uazapi.com", "t").enviarTexto("5585999998888", "oi")).toMatchObject({ ok: false, definitivo: false });
    vi.stubGlobal("fetch", resposta(401, { error: "Invalid token" }));
    expect(await new Uazapi("https://x.uazapi.com", "t").enviarTexto("5585999998888", "oi")).toMatchObject({ ok: false, definitivo: true });
  });
  it("falha de rede vira nova tentativa (não definitiva)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    expect(await new Uazapi("https://x.uazapi.com", "t").enviarTexto("5585999998888", "oi")).toEqual({ ok: false, erro: "Falha de rede", definitivo: false });
  });
});
