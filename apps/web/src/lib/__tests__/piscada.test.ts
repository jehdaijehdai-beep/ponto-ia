import { describe, expect, it } from "vitest";
import { aberturaNormal, criarDetectorPiscada } from "../facial/piscada";

/** Passa uma sequência de aberturas e diz em qual quadro a piscada foi aceita (-1 = nunca). */
function piscouEm(aberturas: number[]): number {
  const d = criarDetectorPiscada();
  return aberturas.findIndex((a) => d.registrar(a));
}

describe("prova de vida por piscada", () => {
  it("abertura normal ignora os quadros de olho fechado", () => {
    expect(aberturaNormal([0.5, 0.5])).toBeNull();
    expect(aberturaNormal([0.5, 0.52, 0.1, 0.49, 0.51])).toBeCloseTo(0.52);
  });

  it("aceita a piscada com UM quadro fechado (tablet lento)", () => {
    expect(piscouEm([0.5, 0.52, 0.49, 0.25, 0.5])).toBe(4);
  });

  it("aceita olho de quem tem a abertura normal pequena (acima do limite fixo da biblioteca)", () => {
    // Olho mais estreito: aberto ~0,3, "fechado" ~0,15. Com o limite fixo de 0,2 da biblioteca
    // passaria; aqui o que conta é a queda em relação ao normal da pessoa.
    expect(piscouEm([0.3, 0.31, 0.29, 0.16, 0.3])).toBe(4);
    // E câmera que nunca chega a 0,2 com o olho fechado, mas cai bem em relação ao normal.
    expect(piscouEm([0.7, 0.72, 0.71, 0.35, 0.7])).toBe(4);
  });

  it("aceita a queda medida no teste com olho fechado (0,357 aberto → 0,220 fechado)", () => {
    expect(piscouEm([0.357, 0.355, 0.358, 0.22, 0.356])).toBe(4);
  });

  it("aceita olho só meio fechado no quadro do tablet (queda de 25%)", () => {
    expect(piscouEm([0.5, 0.52, 0.49, 0.37, 0.5])).toBe(4);
  });

  it("vale o olho fechado visto pela biblioteca, mesmo com pouca queda na medida", () => {
    const d = criarDetectorPiscada();
    const quadros: [number, boolean][] = [[0.5, false], [0.5, false], [0.5, false], [0.45, true], [0.5, false]];
    expect(quadros.findIndex(([a, f]) => d.registrar(a, f))).toBe(4);
  });

  it("não aceita oscilação normal da leitura (foto parada)", () => {
    expect(piscouEm([0.5, 0.47, 0.53, 0.46, 0.5, 0.44, 0.52, 0.48, 0.51])).toBe(-1);
  });

  it("não aceita olho que fecha e não abre de novo", () => {
    expect(piscouEm([0.5, 0.5, 0.5, 0.2, 0.15, 0.18])).toBe(-1);
  });

  it("precisa de leituras antes para saber o normal", () => {
    expect(piscouEm([0.1, 0.5, 0.5])).toBe(-1);
  });

  it("ignora valores inválidos", () => {
    expect(piscouEm([0.5, Number.NaN, 0.5, -1, 0.5, 0.2, 0.5])).toBe(6);
  });
});
