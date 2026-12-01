import { describe, expect, it } from "vitest";
import { cargaSemanal, MODELOS, minutosDoDia, problemasDeHorario, type Dias } from "../jornada";
import { horaParaMinutos, horaValida } from "../regras";

describe("horários (nunca podem quebrar o formulário)", () => {
  it("converte HH:MM", () => {
    expect(horaParaMinutos("08:30")).toBe(510);
    expect(horaParaMinutos("23:59")).toBe(1439);
    expect(horaValida("00:00")).toBe(true);
  });
  it("vazio ou inválido vira NaN, sem lançar erro", () => {
    for (const v of ["", null, undefined, "8h", "25:00", "aa:bb"]) {
      expect(() => horaParaMinutos(v)).not.toThrow();
      expect(horaValida(v)).toBe(false);
    }
  });
  it("dia com entrada vazia conta 0 (em vez de travar)", () => {
    expect(minutosDoDia({ entrada: "", saida_intervalo: "12:00", volta_intervalo: "13:00", saida: "17:00" })).toBe(0);
    expect(minutosDoDia({ entrada: "08:00", saida: "" })).toBe(0);
  });
  it("intervalo incompleto é ignorado no cálculo", () => {
    expect(minutosDoDia({ entrada: "08:00", saida_intervalo: "12:00", volta_intervalo: null, saida: "17:00" })).toBe(540);
  });
  it("jornada noturna atravessando a meia-noite", () => {
    expect(minutosDoDia({ entrada: "22:00", saida_intervalo: "01:00", volta_intervalo: "02:00", saida: "05:00" })).toBe(360);
  });
});

describe("modelos e carga semanal", () => {
  it("5x2 de 8h = 40h; 8h24 = 42h; 6x1 antiga = 44h", () => {
    const carga = (id: string) => cargaSemanal(MODELOS.find((m) => m.id === id)!.dias);
    expect(carga("5x2-8h")).toBe(2400);
    expect(carga("5x2-8h24")).toBe(2520);
    expect(carga("5x2-ter-sab")).toBe(2400);
    expect(carga("6x1-44h")).toBe(2640);
  });
});

describe("avisos antes de salvar", () => {
  const base = MODELOS[0].dias;
  it("jornada completa: sem problemas", () => expect(problemasDeHorario(base)).toEqual([]));
  it("entrada vazia na segunda", () => {
    const dias = [{ ...base[0]!, entrada: "" }, ...base.slice(1)] as Dias;
    expect(problemasDeHorario(dias)).toEqual(["Preencha a entrada e a saída de segunda."]);
  });
  it("só um lado do intervalo na quarta", () => {
    const dias = [...base] as Dias;
    dias[2] = { ...base[2]!, volta_intervalo: null };
    expect(problemasDeHorario(dias)).toEqual(["Preencha a saída e a volta do intervalo de quarta (ou deixe as duas em branco)."]);
  });
});
