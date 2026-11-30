import { describe, expect, it } from "vitest";
import { slugDoHost, slugValido } from "../tenant";
import { caminhoInterno } from "../url";

describe("slugDoHost", () => {
  const base = "pontoia.com.br";
  it("extrai a empresa do subdomínio", () => {
    expect(slugDoHost("padaria-aurora.pontoia.com.br", base)).toBe("padaria-aurora");
    expect(slugDoHost("Padaria-Aurora.PONTOIA.com.br", base)).toBe("padaria-aurora");
  });
  it("ignora domínio raiz, subdomínios reservados e domínios estranhos", () => {
    expect(slugDoHost("pontoia.com.br", base)).toBeNull();
    expect(slugDoHost("app.pontoia.com.br", base)).toBeNull();
    expect(slugDoHost("admin.pontoia.com.br", base)).toBeNull();
    expect(slugDoHost("a.b.pontoia.com.br", base)).toBeNull();
    expect(slugDoHost("evil-pontoia.com.br", base)).toBeNull();
    expect(slugDoHost("padaria.pontoia.com.br.evil.com", base)).toBeNull();
    expect(slugDoHost(null, base)).toBeNull();
  });
  it("funciona com porta em desenvolvimento", () => {
    expect(slugDoHost("clinica-vida.localhost:3000", "localhost:3000")).toBe("clinica-vida");
  });
});

describe("slugValido", () => {
  it("aceita apenas letras minúsculas, números e hífen", () => {
    expect(slugValido("padaria-aurora")).toBe(true);
    expect(slugValido("-x")).toBe(false);
    expect(slugValido("a")).toBe(false);
    expect(slugValido("Empresa")).toBe(false);
    expect(slugValido("../etc")).toBe(false);
  });
});

describe("caminhoInterno (anti open-redirect)", () => {
  it("aceita caminhos internos", () => {
    expect(caminhoInterno("/redefinir-senha")).toBe("/redefinir-senha");
  });
  it("bloqueia URLs externas", () => {
    expect(caminhoInterno("https://evil.com")).toBe("/painel");
    expect(caminhoInterno("//evil.com")).toBe("/painel");
    expect(caminhoInterno("/\\evil.com")).toBe("/painel");
    expect(caminhoInterno("/evil.com")).toBe("/evil.com"); // caminho interno comum continua aceito
    expect(caminhoInterno(null)).toBe("/painel");
  });
});
