import { describe, expect, it } from "vitest";
import { instanteOffline, podeGuardar, proximaOffline } from "../offline-regras";

const SERV = Date.UTC(2026, 11, 4, 11, 0, 0); // 08:00 em São Paulo

describe("relógio das batidas sem internet", () => {
  it("conta o tempo pelo relógio monotônico, mesmo que o relógio do tablet esteja errado", () => {
    const base = { servidor: SERV, monotonico: 1_000, dispositivo: SERV - 3 * 3600_000 }; // tablet 3h atrasado
    const r = instanteOffline(base, 1_000 + 90 * 60_000, SERV - 3 * 3600_000 + 90 * 60_000);
    expect(r).toEqual({ instante: SERV + 90 * 60_000, fonte: "monotonico" });
  });
  it("app reaberto sem internet: usa a diferença do relógio do aparelho e avisa", () => {
    const base = { servidor: SERV, monotonico: null, dispositivo: SERV + 60_000 };
    expect(instanteOffline(base, 50, SERV + 60_000 + 3600_000)).toEqual({ instante: SERV + 3600_000, fonte: "dispositivo" });
  });
  it("relógio do aparelho voltou para trás: não gera hora anterior à última batida", () => {
    const base = { servidor: SERV, monotonico: null, dispositivo: SERV };
    expect(instanteOffline(base, 0, SERV - 7200_000, SERV + 600_000).instante).toBe(SERV + 601_000);
  });
});

describe("limites sem internet (7 dias / 500 batidas)", () => {
  it("aceita dentro dos limites", () => expect(podeGuardar(10, SERV, SERV + 86_400_000).ok).toBe(true));
  it("para em 500 batidas", () => expect(podeGuardar(500, SERV, SERV).ok).toBe(false));
  it("para com 7 dias desde a mais antiga", () => expect(podeGuardar(3, SERV, SERV + 7 * 86_400_000).ok).toBe(false));
});

describe("próxima batida sem servidor", () => {
  it("segue a ordem do dia", () => {
    expect(proximaOffline(null)).toBe("entrada");
    expect(proximaOffline("entrada")).toBe("saida_almoco");
    expect(proximaOffline("volta_almoco")).toBe("saida");
    expect(proximaOffline("saida")).toBe("entrada");
  });
});
