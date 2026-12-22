import { describe, expect, it } from "vitest";
import { batidasAMenos, textoAlerta } from "../jornada/alertas";

const alerta = (n: number, ne: number) => `Quantidade de batidas (${n}) diferente da jornada (${ne}): tolerância não aplicada.`;

describe("alertas do dia", () => {
  it("acha o dia com batidas a menos (esqueceu a tarde)", () => {
    expect(batidasAMenos([alerta(2, 4)])).toEqual({ feitas: 2, esperadas: 4 });
    expect(batidasAMenos(["Intervalo de 30 min, menor que 1h (CLT art. 71).", alerta(2, 4)])).toEqual({ feitas: 2, esperadas: 4 });
  });

  it("não confunde com batidas a mais, sem alerta ou sem batida", () => {
    expect(batidasAMenos([alerta(6, 4)])).toBeNull();
    expect(batidasAMenos([alerta(0, 4)])).toBeNull();
    expect(batidasAMenos([])).toBeNull();
    expect(batidasAMenos(null)).toBeNull();
  });

  it("explica o alerta em português simples", () => {
    expect(textoAlerta(alerta(2, 4))).toMatch(/^Só 2 de 4 batidas: confira se o funcionário esqueceu de bater/);
    expect(textoAlerta(alerta(6, 4))).toMatch(/^6 batidas, mais do que as 4 da jornada/);
    expect(textoAlerta("Mais de 10h trabalhadas no dia.")).toBe("Mais de 10h trabalhadas no dia.");
  });
});

import { resumirExtrato } from "../jornada/banco";

describe("extrato do banco para ler", () => {
  const l = (id: number, data: string, minutos: number, tipo = "debito", origem = "apuracao", regime = "novo") => ({ id, data, minutos, tipo, origem, regime, motivo: tipo === "recalculo" ? "Recálculo do dia" : "Saldo do dia" });

  it("junta o dia que foi recalculado numa linha só", () => {
    const r = resumirExtrato([l(1, "2026-12-15", -260), l(2, "2026-12-15", 260, "recalculo"), l(3, "2026-12-15", -20, "recalculo")]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ data: "2026-12-15", minutos: -20, tipo: "debito", partes: 3 });
  });

  it("tira o dia que ficou zerado depois da correção", () => {
    expect(resumirExtrato([l(1, "2026-12-17", -240), l(2, "2026-12-17", 240, "recalculo")])).toHaveLength(0);
  });

  it("mantém manual, pagamento e regras diferentes separados, na ordem", () => {
    const r = resumirExtrato([
      l(1, "2026-12-15", -20, "debito", "apuracao", "antigo"),
      l(2, "2026-12-16", 90, "credito"),
      l(3, "2026-12-16", -30, "ajuste", "manual"),
      l(4, "2026-12-16", -60, "pagamento", "manual"),
    ]);
    expect(r.map((x) => [x.id, x.minutos, x.tipo])).toEqual([[1, -20, "debito"], [2, 90, "credito"], [3, -30, "ajuste"], [4, -60, "pagamento"]]);
    expect(r.reduce((t, x) => t + x.minutos, 0)).toBe(-20);
  });
});
