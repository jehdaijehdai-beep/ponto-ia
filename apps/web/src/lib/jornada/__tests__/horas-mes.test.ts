import { describe, expect, it } from "vitest";
import { fraseDaConta, resumirHoras, type DiaApurado } from "../horas-mes";

const dia = (data: string, p: Partial<DiaApurado>): DiaApurado => ({
  data, previsto_min: 480, trabalhado_min: 480, saldo_min: 0, extra_min: 0, extra_repouso_min: 0, atraso_min: 0, devido_min: 0,
  abonado_min: 0, compensado_min: 0, falta: "nao", situacao: "normal", ...p,
});

describe("horas do mês (a mesma conta em todas as telas)", () => {
  const dias: DiaApurado[] = [
    dia("2026-12-01", { trabalhado_min: 994, saldo_min: 514, extra_min: 514 }), // +8h34
    dia("2026-12-02", { trabalhado_min: 420, saldo_min: -60, devido_min: 60, atraso_min: 60 }), // atraso 1h
    dia("2026-12-03", { trabalhado_min: 0, saldo_min: -480, devido_min: 480, falta: "injustificada", situacao: "falta" }),
    dia("2026-12-04", { trabalhado_min: 0, saldo_min: -480, devido_min: 480, compensado_min: 480, falta: "justificada", situacao: "falta" }), // folga do banco
    dia("2026-12-05", { trabalhado_min: 0, abonado_min: 480, falta: "justificada", situacao: "falta" }), // atestado
    dia("2026-12-06", { previsto_min: 0, trabalhado_min: 240, saldo_min: 240, extra_repouso_min: 240, situacao: "repouso" }),
    dia("2026-12-07", { trabalhado_min: 300, saldo_min: -180, situacao: "incompleto" }), // fica de fora
    dia("2026-12-08", { trabalhado_min: 600, saldo_min: 120, extra_min: 120 }), // hoje: ainda não entra
  ];

  it("divide as horas devidas em atraso, falta e folga do banco e fecha com o saldo", () => {
    const h = resumirHoras(dias, "2026-12-08");
    expect(h.extraMin).toBe(514);
    expect(h.extraRepousoMin).toBe(240);
    expect(h.atrasoMin).toBe(60);
    expect(h.faltaMin).toBe(480);
    expect(h.faltas).toBe(1);
    expect(h.faltasJustificadas).toBe(2);
    expect(h.folgaBancoMin).toBe(480);
    expect(h.abonadoMin).toBe(480);
    expect(h.diasIncompletos).toBe(1);
    expect(h.trabalhadoIncompletoMin).toBe(300);
    expect(h.saldoMin).toBe(514 + 240 - 60 - 480 - 480);
    expect(h.saldoMin).toBe(h.extraMin + h.extraRepousoMin - h.atrasoMin - h.faltaMin - h.folgaBancoMin);
  });

  it("escreve a conta por extenso", () => {
    expect(fraseDaConta(resumirHoras(dias.slice(0, 3)))).toBe("8h34 de extras − 1h00 de atrasos − 8h00 de faltas = −0h26");
    expect(fraseDaConta(resumirHoras([]))).toBe("0h00 de extras = 0h00");
  });
});
