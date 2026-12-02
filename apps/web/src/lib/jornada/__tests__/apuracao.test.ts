/**
 * Exemplos numéricos aprovados em docs/DIFERENCIAIS-ANALISE.md (seção 3):
 * jornada 5x2 de 40h — seg a sex 08:00–12:00 / 13:00–17:00.
 */
import { describe, expect, it } from "vitest";
import { apurarDia, totalizar, type MarcacaoDia } from "../apuracao";
import type { DiaJornada } from "../jornada";
import { horaParaMinutos, salarioHora } from "../regras";

const J: DiaJornada = { entrada: "08:00", saida_intervalo: "12:00", volta_intervalo: "13:00", saida: "17:00" };
const bat = (...horas: string[]): MarcacaoDia[] =>
  horas.map((h, i) => ({ tipo: (["entrada", "saida_almoco", "volta_almoco", "saida"] as const)[i % 4], minutos: horaParaMinutos(h) }));

describe("exemplos da análise (aprovados)", () => {
  it("Ex. 1 — dia normal 08:03 · 12:00 · 13:01 · 17:04 → 8h00, tolerância aplicada, saldo 0", () => {
    const r = apurarDia({ jornadaDia: J, marcacoes: bat("08:03", "12:00", "13:01", "17:04") });
    expect(r.trabalhadoMin).toBe(480);
    expect(r.toleranciaAplicada).toBe(true);
    expect(r.saldoMin).toBe(0);
    expect(r.atrasoMin).toBe(0);
    expect(r.intervaloMin).toBe(61);
    expect(r.alertas).toEqual([]);
  });

  it("Ex. 2 — extra: 07:58 · 12:00 · 13:00 · 18:30 → 9h32, extra 1h32 (Súmula 366: conta tudo)", () => {
    const r = apurarDia({ jornadaDia: J, marcacoes: bat("07:58", "12:00", "13:00", "18:30") });
    expect(r.trabalhadoMin).toBe(572);
    expect(r.extraMin).toBe(92);
    expect(r.toleranciaAplicada).toBe(false);
    expect(r.alertas).toEqual([]); // abaixo do limite de 2h
    const valor = (92 / 60) * salarioHora(2100, "2027-01-10") * 1.5;
    expect(Math.round(valor * 100) / 100).toBe(23);
  });

  it("Ex. 3 — atraso: 08:25 · 12:00 · 13:00 · 17:00 → 7h35, atraso 25, devido 25", () => {
    const r = apurarDia({ jornadaDia: J, marcacoes: bat("08:25", "12:00", "13:00", "17:00") });
    expect(r.trabalhadoMin).toBe(455);
    expect(r.atrasoMin).toBe(25);
    expect(r.devidoMin).toBe(25);
    expect(r.saldoMin).toBe(-25);
  });

  it("Ex. 4 — domingo (repouso) com 6h → extra em repouso (dobro) + alerta", () => {
    const r = apurarDia({ jornadaDia: null, marcacoes: bat("08:00", "12:00", "13:00", "15:00") });
    expect(r.trabalhadoMin).toBe(360);
    expect(r.extraRepousoMin).toBe(360);
    expect(r.situacao).toBe("repouso");
    expect(r.alertas[0]).toMatch(/dia de repouso: pago em dobro/);
    expect(6 * salarioHora(2100, "2027-01-10") * 2).toBe(120);
  });

  it("Ex. 5 — falta com atestado → justificada, abonado 8h, saldo 0", () => {
    const r = apurarDia({ jornadaDia: J, marcacoes: [], tratamento: { tipo: "atestado", diaInteiro: true } });
    expect(r.falta).toBe("justificada");
    expect(r.abonadoMin).toBe(480);
    expect(r.saldoMin).toBe(0);
    expect(r.devidoMin).toBe(0);
  });

  it("Ex. 5b — falta sem justificativa → injustificada, devido 8h", () => {
    const r = apurarDia({ jornadaDia: J, marcacoes: [] });
    expect(r.falta).toBe("injustificada");
    expect(r.devidoMin).toBe(480);
    expect(r.saldoMin).toBe(-480);
  });
});

describe("casos de borda", () => {
  it("tolerância: cada desvio ≤ 5 mas soma > 10 → conta tudo", () => {
    const r = apurarDia({ jornadaDia: J, marcacoes: bat("08:05", "11:56", "13:04", "17:00") }); // 5+4+4 = 13
    expect(r.toleranciaAplicada).toBe(false);
    expect(r.saldoMin).toBe(-13);
  });
  it("número ímpar de batidas em dia encerrado → incompleto, sem saldo", () => {
    const r = apurarDia({ jornadaDia: J, marcacoes: bat("08:00", "12:00", "13:00") });
    expect(r.situacao).toBe("incompleto");
    expect(r.saldoMin).toBe(0);
    expect(r.alertas[0]).toMatch(/Marcação faltando/);
  });
  it("hoje sem batidas ou com batida aberta → em andamento (não é falta)", () => {
    expect(apurarDia({ jornadaDia: J, marcacoes: [], momento: "hoje" }).situacao).toBe("em_andamento");
    expect(apurarDia({ jornadaDia: J, marcacoes: bat("08:00"), momento: "hoje" }).situacao).toBe("em_andamento");
  });
  it("dia futuro não é apurado", () => expect(apurarDia({ jornadaDia: J, marcacoes: [], momento: "futuro" }).situacao).toBe("futuro"));
  it("intervalo de 30 min em jornada > 6h gera alerta (art. 71)", () => {
    const r = apurarDia({ jornadaDia: J, marcacoes: bat("08:00", "12:00", "12:30", "17:00") });
    expect(r.alertas.some((a) => a.includes("menor que 1h"))).toBe(true);
  });
  it("mais de 2h extras gera alerta (art. 59)", () => {
    const r = apurarDia({ jornadaDia: J, marcacoes: bat("08:00", "12:00", "13:00", "19:30") });
    expect(r.extraMin).toBe(150);
    expect(r.alertas.some((a) => a.includes("limite de 2h"))).toBe(true);
  });
  it("abono parcial (consulta de 2h) cobre a saída antecipada", () => {
    const r = apurarDia({ jornadaDia: J, marcacoes: bat("08:00", "12:00", "13:00", "15:00"), tratamento: { tipo: "abono", diaInteiro: false, minutos: 120 } });
    expect(r.abonadoMin).toBe(120);
    expect(r.saldoMin).toBe(0);
  });
  it("feriado trabalhado vira extra em repouso", () => {
    const r = apurarDia({ jornadaDia: J, ehFeriado: true, marcacoes: bat("08:00", "12:00") });
    expect(r.previstoMin).toBe(0);
    expect(r.extraRepousoMin).toBe(240);
    expect(r.alertas[0]).toMatch(/feriado/);
  });
  it("noturno: 22:00–01:00 / 02:00–05:00 = 6h de relógio → 6h51 reduzidas", () => {
    const N: DiaJornada = { entrada: "22:00", saida_intervalo: "01:00", volta_intervalo: "02:00", saida: "05:00" };
    const r = apurarDia({ jornadaDia: N, marcacoes: bat("22:00", "01:00", "02:00", "05:00") });
    expect(r.trabalhadoMin).toBe(360);
    expect(r.noturnoMin).toBe(411); // 360 × 60 / 52,5
  });
});

describe("totais do período", () => {
  it("soma a semana dos exemplos", () => {
    const t = totalizar([
      apurarDia({ jornadaDia: J, marcacoes: bat("08:03", "12:00", "13:01", "17:04") }),
      apurarDia({ jornadaDia: J, marcacoes: bat("07:58", "12:00", "13:00", "18:30") }),
      apurarDia({ jornadaDia: J, marcacoes: bat("08:25", "12:00", "13:00", "17:00") }),
      apurarDia({ jornadaDia: J, marcacoes: [], tratamento: { tipo: "atestado", diaInteiro: true } }),
      apurarDia({ jornadaDia: J, marcacoes: [] }),
    ]);
    expect(t.previstoMin).toBe(2400);
    expect(t.extraMin).toBe(92);
    expect(t.devidoMin).toBe(25 + 480);
    expect(t.saldoMin).toBe(92 - 25 - 480);
    expect([t.atrasos, t.faltasJustificadas, t.faltasInjustificadas]).toEqual([1, 1, 1]);
  });
});
