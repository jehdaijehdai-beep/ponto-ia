import { describe, expect, it } from "vitest";
import { contraste, corTextoSobre } from "../cor";
import { detectarTipoImagem } from "../imagem";

describe("corTextoSobre (igual à regra do banco)", () => {
  it("texto escuro sobre cores claras", () => {
    expect(corTextoSobre("#FFFF00")).toBe("#0F172A");
    expect(corTextoSobre("#FFFFFF")).toBe("#0F172A");
  });
  it("texto branco sobre cores escuras", () => {
    expect(corTextoSobre("#1E3A8A")).toBe("#FFFFFF");
    expect(corTextoSobre("#B45309")).toBe("#FFFFFF");
  });
  it("cor inválida cai no branco", () => {
    expect(corTextoSobre("vermelho")).toBe("#FFFFFF");
  });
  it("contraste entre preto e branco é 21:1", () => {
    expect(contraste("#000000", "#FFFFFF")).toBeCloseTo(21, 0);
  });
});

describe("detectarTipoImagem (magic bytes)", () => {
  it("reconhece PNG, JPG e WEBP pelos bytes", () => {
    expect(detectarTipoImagem(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))?.ext).toBe("png");
    expect(detectarTipoImagem(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))?.ext).toBe("jpg");
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    expect(detectarTipoImagem(webp)?.ext).toBe("webp");
  });
  it("recusa SVG, HTML e arquivos disfarçados", () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect(detectarTipoImagem(svg)).toBeNull();
    expect(detectarTipoImagem(new TextEncoder().encode("<html>"))).toBeNull();
    expect(detectarTipoImagem(new Uint8Array([0x4d, 0x5a]))).toBeNull(); // executável .exe
  });
});
