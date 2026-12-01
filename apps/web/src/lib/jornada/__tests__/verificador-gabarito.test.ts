/**
 * Gabarito: resultados do script `verificar_escala.py` da skill "escala-5x2-ec141"
 * (rodado em 30/11/2026). O motor do Ponto.IA precisa dar as mesmas respostas.
 */
import { describe, expect, it } from "vitest";
import { faseNaData, formatarMinutos, LIMITE_ALTA_RENDA, salarioHora } from "../regras";
import { verificarMes, verificarSemana } from "../verificador";

const h = (...horas: number[]) => horas.map((x) => Math.round(x * 60));

describe("fases legais (EC 141 / Portaria 2.041 art. 16)", () => {
  it("troca de regra em 16/12/2026 e 16/12/2027", () => {
    expect(faseNaData("2026-12-15").limiteSemanalMin).toBe(44 * 60);
    expect(faseNaData("2026-12-16").limiteSemanalMin).toBe(42 * 60);
    expect(faseNaData("2026-12-16").repousosSemana).toBe(2);
    expect(faseNaData("2027-12-15").limiteSemanalMin).toBe(42 * 60);
    expect(faseNaData("2027-12-16").limiteSemanalMin).toBe(40 * 60);
  });
  it("alta renda 2026 = 2,5 × R$ 8.475,55", () => expect(LIMITE_ALTA_RENDA).toBe(21188.88));
});

describe("semana — gabarito da skill", () => {
  it("5x2 de 8h (40h) em jan/2027: CONFORME", () => {
    const r = verificarSemana({ minutosPorDia: h(8, 8, 8, 8, 8, 0, 0), data: "2027-01-10" });
    expect(r.conforme).toBe(true);
    expect(r.escala).toBe("5x2");
    expect(r.erros).toHaveLength(0);
  });
  it("6x1 de 44h em jan/2027: NÃO CONFORME (folgas + jornada)", () => {
    const r = verificarSemana({ minutosPorDia: h(8, 8, 8, 8, 8, 4, 0), data: "2027-01-10" });
    expect(r.conforme).toBe(false);
    expect(r.erros).toHaveLength(2);
    expect(r.erros[0]).toMatch(/^Folgas insuficientes: 1 na semana, exigidas 2/);
    expect(r.erros[1]).toMatch(/44h00 > 42h\. Excesso de 2h00/);
  });
  it("6x1 de 44h ANTES de 16/12/2026: CONFORME (regra anterior) + aviso de migração", () => {
    const r = verificarSemana({ minutosPorDia: h(8, 8, 8, 8, 8, 4, 0), data: "2026-12-01" });
    expect(r.conforme).toBe(true);
    expect(r.alertas.some((a) => a.includes("16/12/2026"))).toBe(true);
  });
  it("42h em 5 dias (8h24) na 1ª etapa: CONFORME com alerta de norma coletiva", () => {
    const r = verificarSemana({ minutosPorDia: h(8.4, 8.4, 8.4, 8.4, 8.4, 0, 0), data: "2027-01-10" });
    expect(r.conforme).toBe(true);
    expect(formatarMinutos(r.totalMin)).toBe("42h00");
    expect(r.alertas.some((a) => a.startsWith("Dias acima de 8h") && a.includes("EC 141, art. 7º"))).toBe(true);
  });
  it("42h em 5 dias com norma coletiva 8h24: sem alerta de dias acima de 8h", () => {
    const r = verificarSemana({ minutosPorDia: h(8.4, 8.4, 8.4, 8.4, 8.4, 0, 0), data: "2027-01-10", normaColetiva8h24: true });
    expect(r.conforme).toBe(true);
    expect(r.alertas.some((a) => a.startsWith("Dias acima de 8h"))).toBe(false);
  });
  it("42h em 5 dias em 2028 (regra de 40h): NÃO CONFORME", () => {
    const r = verificarSemana({ minutosPorDia: h(8.4, 8.4, 8.4, 8.4, 8.4, 0, 0), data: "2028-01-10" });
    expect(r.conforme).toBe(false);
    expect(r.erros).toHaveLength(1);
    expect(r.erros[0]).toMatch(/42h00 > 40h\. Excesso de 2h00/);
    expect(r.alertas.some((a) => a.includes("limite de 10h/dia"))).toBe(true);
  });
  it("6x1 de 7h sem norma coletiva: NÃO CONFORME (só folgas)", () => {
    const r = verificarSemana({ minutosPorDia: h(7, 7, 7, 7, 7, 7, 0), data: "2027-01-10" });
    expect(r.conforme).toBe(false);
    expect(r.erros).toHaveLength(1);
    expect(r.erros[0]).toMatch(/^Folgas insuficientes/);
  });
  it("6x1 de 7h COM regime compensatório (CCT): CONFORME com alerta", () => {
    const r = verificarSemana({ minutosPorDia: h(7, 7, 7, 7, 7, 7, 0), data: "2027-01-10", regimeCompensatorioCct: true });
    expect(r.conforme).toBe(true);
    expect(r.alertas.some((a) => a.includes("regime compensatório excepcional"))).toBe(true);
  });
  it("alta renda (R$ 25.000 + diploma) com 50h: CONFORME (sem controle de jornada), mantém 2 folgas", () => {
    const r = verificarSemana({ minutosPorDia: h(10, 10, 10, 10, 10, 0, 0), data: "2027-01-10", salarioMensal: 25000, diploma: true });
    expect(r.conforme).toBe(true);
    expect(r.alertas.some((a) => a.startsWith("Alta renda") && a.includes("R$ 21.188,88"))).toBe(true);
  });
  it("folgas em seg+dom e em sex+dom: CONFORME", () => {
    expect(verificarSemana({ minutosPorDia: h(0, 8, 8, 8, 8, 8, 0), data: "2027-01-10" }).conforme).toBe(true);
    expect(verificarSemana({ minutosPorDia: h(8, 8, 8, 8, 0, 8, 0), data: "2027-01-10" }).conforme).toBe(true);
  });
  it("domingo trabalhado: alerta de folga dominical (Portaria art. 5º)", () => {
    const r = verificarSemana({ minutosPorDia: h(8, 8, 8, 8, 0, 0, 8), data: "2027-01-10" });
    expect(r.conforme).toBe(true);
    expect(r.alertas.some((a) => a.startsWith("Domingo não é folga"))).toBe(true);
  });
});

describe("mês — gabarito da skill", () => {
  it("jan/2027, 9 folgas com CCT: CONFORME, maior sequência 3, 5 de 5 domingos", () => {
    const r = verificarMes({ ano: 2027, mes: 1, folgas: [3, 6, 10, 13, 17, 20, 24, 27, 31], regimeCompensatorioCct: true });
    expect(r.conforme).toBe(true);
    expect(r.folgasExigidas).toBe(9);
    expect(r.maiorSequencia).toBe(3);
    expect([r.domingosFolga, r.domingos]).toEqual([5, 5]);
  });
  it("jan/2027, sábado+domingo de folga sem CCT: CONFORME, maior sequência 5", () => {
    const r = verificarMes({ ano: 2027, mes: 1, folgas: [3, 10, 17, 24, 31, 9, 16, 23, 30] });
    expect(r.conforme).toBe(true);
    expect(r.maiorSequencia).toBe(5);
  });
  it("fev/2027 com 7 folgas: NÃO CONFORME (faltam 1), exigidas 8, maior sequência 6", () => {
    const r = verificarMes({ ano: 2027, mes: 2, folgas: [7, 14, 21, 28, 6, 13, 20], regimeCompensatorioCct: true });
    expect(r.conforme).toBe(false);
    expect(r.folgasExigidas).toBe(8);
    expect(r.maiorSequencia).toBe(6);
    expect(r.erros).toEqual(["Faltam 1 folga(s) no mês."]);
  });
  it("Portaria art. 4º §3º: mais de 6 dias seguidos é erro", () => {
    const r = verificarMes({ ano: 2027, mes: 1, folgas: [1, 2, 10, 11, 17, 18, 24, 25, 31], regimeCompensatorioCct: true });
    expect(r.maiorSequencia).toBe(7);
    expect(r.erros.some((e) => e.startsWith("7 dias seguidos"))).toBe(true);
  });
});

describe("salário-hora — gabarito da skill (Portaria art. 10)", () => {
  const c = (v: number) => Math.round(v * 100) / 100;
  it("R$ 2.100 em jan/2027 → R$ 10,00 (÷210) e HE 50% R$ 15,00", () => {
    expect(c(salarioHora(2100, "2027-01-10"))).toBe(10);
    expect(c(salarioHora(2100, "2027-01-10") * 1.5)).toBe(15);
  });
  it("R$ 2.100 em jan/2028 → R$ 10,50 (÷200) e HE R$ 15,75", () => {
    expect(c(salarioHora(2100, "2028-01-10"))).toBe(10.5);
    expect(c(salarioHora(2100, "2028-01-10") * 1.5)).toBe(15.75);
  });
  it("R$ 3.000 em dez/2026 (antes de 16/12) → R$ 13,64 (÷220) e HE R$ 20,45", () => {
    expect(c(salarioHora(3000, "2026-12-01"))).toBe(13.64);
    expect(c(salarioHora(3000, "2026-12-01") * 1.5)).toBe(20.45);
  });
  it("divisor da convenção só vale se for mais favorável ao trabalhador (§6º)", () => {
    expect(c(salarioHora(2100, "2027-01-10", 180))).toBe(11.67); // 180 < 210: usa 180
    expect(c(salarioHora(2100, "2027-01-10", 220))).toBe(10); // 220 > 210: ignora
  });
});
