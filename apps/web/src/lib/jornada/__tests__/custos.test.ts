/** Exemplos de docs/DIFERENCIAIS-ANALISE.md: salário R$ 2.100, divisor 210 → R$ 10,00/h. */
import { describe, expect, it } from "vitest";
import { calendarioDsr, custoPeriodo, salarioVigente, type RegrasCusto } from "../custos";

const regras: RegrasCusto = { perc_extra_util: 50, perc_extra_repouso: 100, divisor_convencao: null, destino_saldo: "pagar" };
const sal = [{ vigente_desde: "2026-01-01", salario_mensal: 2100 }];
const dia = (data: string, extraMin = 0, extraRepousoMin = 0, noturnoMin = 0) => ({ data, extraMin, extraRepousoMin, noturnoMin });

describe("custo das horas extras", () => {
  it("Ex. 2 — 1h32 de extra a 50% = R$ 23,00", () => {
    expect(custoPeriodo([dia("2027-01-12", 92)], [], sal, regras).valorExtra50).toBe(23);
  });
  it("Ex. 4 — domingo de 6h em dobro = R$ 120,00", () => {
    expect(custoPeriodo([dia("2027-01-10", 0, 360)], [], sal, regras).valorExtra100).toBe(120);
  });
  it("Ex. 7 — extras de 2h12 a 50% = R$ 33,00 → reflexo no DSR (1/6) = R$ 5,50", () => {
    const c = custoPeriodo([dia("2027-01-12", 92), dia("2027-01-14", 40)], [], sal, regras);
    expect([c.valorExtras, c.reflexoDsr, c.valorFolha]).toEqual([33, 5.5, 38.5]);
  });
  it("DSR pela conta dos dias úteis: R$ 33,00 ÷ 25 dias úteis × 6 domingos e feriados = R$ 7,92", () => {
    const cal = calendarioDsr("2027-01", ["2027-01-01", "2027-02-09"]);
    expect(cal).toEqual({ diasUteis: 25, repousos: 6 }); // 5 domingos + 1º de janeiro
    const c = custoPeriodo([dia("2027-01-12", 92), dia("2027-01-14", 40)], [], sal, { ...regras, calculo_dsr: "dias_uteis" }, cal);
    expect([c.reflexoDsr, c.valorFolha]).toEqual([7.92, 40.92]);
    // Sem a opção, continua 1/6 (Portaria 2.041).
    expect(custoPeriodo([dia("2027-01-12", 92), dia("2027-01-14", 40)], [], sal, { ...regras, calculo_dsr: "portaria" }, cal).reflexoDsr).toBe(5.5);
  });
  it("divisor muda com a data: 220 até 15/12/2026, 200 a partir de 16/12/2027", () => {
    expect(custoPeriodo([dia("2026-12-01", 60)], [], sal, regras).valorExtra50).toBe(14.32); // 2100/220 × 1,5
    expect(custoPeriodo([dia("2027-12-20", 60)], [], sal, regras).valorExtra50).toBe(15.75); // 2100/200 × 1,5
  });
  it("adicional noturno de 20% sobre as horas reduzidas", () => {
    expect(custoPeriodo([dia("2027-01-12", 0, 0, 411)], [], sal, regras).valorNoturno).toBe(13.7); // 6,85h × 10 × 0,2
  });
  it("banco de horas: na folha entra só o que venceu ou foi pago do banco", () => {
    const c = custoPeriodo([dia("2027-01-12", 120)], [{ data: "2027-01-31", minutos: -60, tipo: "vencimento" }, { data: "2027-01-20", minutos: -480, tipo: "debito" }], sal, {
      ...regras,
      destino_saldo: "banco",
    });
    expect([c.valorExtras, c.bancoPagoMin, c.valorBancoPago, c.valorFolha]).toEqual([30, 60, 15, 17.5]);
  });
  it("sem salário cadastrado: conta os dias para avisar e não inventa valor", () => {
    const c = custoPeriodo([dia("2025-06-01", 60)], [], sal, regras);
    expect([c.valorExtras, c.diasSemSalario]).toEqual([0, 1]);
  });
  it("reajuste vale a partir da data", () => {
    const lista = [...sal, { vigente_desde: "2027-03-01", salario_mensal: 2520 }];
    expect([salarioVigente(lista, "2027-02-28"), salarioVigente(lista, "2027-03-01")]).toEqual([2100, 2520]);
  });
});

describe("leitura do salário digitado", () => {
  it("aceita os formatos comuns sem multiplicar o valor", async () => {
    const { lerReais } = await import("../custos");
    expect(["2.100,00", "2100,5", "2100.50", "2100", "R$ 2.100,00", "2.100"].map(lerReais)).toEqual([2100, 2100.5, 2100.5, 2100, 2100, 2100]);
  });
});
