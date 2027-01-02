import { describe, expect, it } from "vitest";
import { nomeDoAparelho } from "../aparelho";

describe("nomeDoAparelho", () => {
  it("reconhece os celulares mais comuns", () => {
    expect(nomeDoAparelho("Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36")).toBe("Android · Chrome");
    expect(nomeDoAparelho("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0 Mobile Safari/537.36")).toBe("Android · Samsung Internet");
    expect(nomeDoAparelho("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1")).toBe("iPhone · Safari");
    expect(nomeDoAparelho("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1")).toBe("iPhone · Chrome");
  });
  it("sem navegador conhecido devolve só o sistema", () => {
    expect(nomeDoAparelho("")).toBe("Aparelho");
    expect(nomeDoAparelho(null)).toBe("Aparelho");
  });
});
