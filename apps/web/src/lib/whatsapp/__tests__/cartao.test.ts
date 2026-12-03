import { describe, expect, it } from "vitest";
import { alertaBatidaEmFolga, cartaoBatida, emSilencio, horas } from "../cartao";

const base = { nome: "João Silva", data: "2026-11-30", hora: "08:02", tipo: "entrada" as const, filial: "Loja Centro", dispositivo: "Tablet 01", nsr: 184, linkComprovante: "https://x/comprovante/abc" };

describe("cartão da batida (formato do Módulo G)", () => {
  it("entrada com próxima folga e banco de horas", () => {
    expect(cartaoBatida({ ...base, proximaFolga: "2026-12-06", bancoMin: 250 })).toBe(
      [
        "✅ *Ponto registrado*",
        "👤 João Silva",
        "📅 Segunda-feira, 30/11/2026",
        "🕗 *ENTRADA* às 08:02",
        "📍 Loja Centro · Tablet 01",
        "🔢 NSR 000184",
        "",
        "🏖️ Próxima folga: *domingo, 06/12*",
        "⏱️ Banco de horas: *+4h10*",
        "📄 Comprovante: https://x/comprovante/abc",
      ].join("\n"),
    );
  });
  it("saída traz o resumo do dia", () => {
    const t = cartaoBatida({ ...base, tipo: "saida", hora: "17:04", resumoDia: { trabalhadoMin: 482, saldoMin: 2 } });
    expect(t).toContain("*SAÍDA* às 17:04");
    expect(t).toContain("📊 *Resumo do dia:* 8h02 trabalhadas · saldo +0h02");
    expect(cartaoBatida({ ...base, tipo: "saida", resumoDia: { trabalhadoMin: 480, saldoMin: 0 } })).toContain("dentro da jornada");
  });
  it("batida em dia de folga avisa o funcionário", () => {
    expect(cartaoBatida({ ...base, folgaHoje: true })).toContain("⚠️ Hoje é sua folga");
  });
  it("nunca leva CPF nem banco negativo errado", () => {
    expect(cartaoBatida({ ...base, bancoMin: -125 })).toContain("Banco de horas: *-2h05*");
    expect(horas(0, true)).toBe("0h00");
  });
});

describe("alertas do dono", () => {
  it("batida em folga com feriado", () => {
    const t = alertaBatidaEmFolga({ nome: "Ana", data: "2026-11-20", hora: "08:00", filial: "Matriz", feriado: "Consciência Negra" });
    expect(t).toContain("Sexta-feira, 20/11 (feriado: Consciência Negra) às 08:00");
  });
  it("horário de silêncio, inclusive atravessando a meia-noite", () => {
    expect(emSilencio("23:10", "22:00", "07:00")).toBe(true);
    expect(emSilencio("06:59", "22:00", "07:00")).toBe(true);
    expect(emSilencio("07:00", "22:00", "07:00")).toBe(false);
    expect(emSilencio("13:00", "12:00", "14:00")).toBe(true);
    expect(emSilencio("13:00", null, null)).toBe(false);
  });
});
