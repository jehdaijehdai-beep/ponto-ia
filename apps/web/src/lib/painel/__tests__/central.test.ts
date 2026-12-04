import { describe, expect, it } from "vitest";
import type { DiaApurado } from "../../jornada/horas-mes";
import { destaquesDoMes, presencaPorDia, situacaoAgora } from "../central";

const horario = { entrada: "08:00", saida_intervalo: "12:00", volta_intervalo: "13:00", saida: "17:00" };
const base = { estado: "trabalho" as const, horario, feriado: false, afastadoDiaInteiro: false, batidas: [], toleranciaMin: 5 };
const h = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

describe("situação de cada funcionário agora", () => {
  it("antes do horário e dentro da tolerância: ainda vai chegar", () => {
    expect(situacaoAgora({ ...base, agoraMin: h("07:30") }).situacao).toBe("a_chegar");
    expect(situacaoAgora({ ...base, agoraMin: h("08:05") }).situacao).toBe("a_chegar");
  });
  it("passou da tolerância sem bater: atrasado, com os minutos até agora", () => {
    expect(situacaoAgora({ ...base, agoraMin: h("08:40") })).toEqual({ situacao: "atrasado", atrasoMin: 40, entradaPrevista: "08:00" });
  });
  it("passou do fim do expediente sem bater: não veio", () => {
    expect(situacaoAgora({ ...base, agoraMin: h("17:10") }).situacao).toBe("nao_veio");
  });
  it("turno que passa da meia-noite não vira falta no começo da noite", () => {
    expect(situacaoAgora({ ...base, horario: { entrada: "22:00", saida: "06:00" }, agoraMin: h("23:00") }).situacao).toBe("atrasado");
  });
  it("pela última batida: trabalhando, no intervalo ou já saiu; atraso da chegada", () => {
    const e = { tipo: "entrada" as const, minutos: h("08:20") };
    expect(situacaoAgora({ ...base, batidas: [e], agoraMin: h("10:00") })).toEqual({ situacao: "trabalhando", atrasoMin: 20, entradaPrevista: "08:00" });
    expect(situacaoAgora({ ...base, batidas: [e, { tipo: "saida_almoco", minutos: h("12:00") }], agoraMin: h("12:10") }).situacao).toBe("intervalo");
    expect(situacaoAgora({ ...base, batidas: [{ tipo: "entrada", minutos: h("08:03") }, { tipo: "saida", minutos: h("17:00") }], agoraMin: h("18:00") })).toEqual({ situacao: "saiu", atrasoMin: 0, entradaPrevista: "08:00" });
  });
  it("folga, feriado, atestado e sem jornada não contam como falta", () => {
    expect(situacaoAgora({ ...base, estado: "folga_escala", agoraMin: h("10:00") }).situacao).toBe("folga");
    expect(situacaoAgora({ ...base, estado: "folga_fixa", horario: null, agoraMin: h("10:00") }).situacao).toBe("folga");
    expect(situacaoAgora({ ...base, feriado: true, agoraMin: h("10:00") }).situacao).toBe("feriado");
    expect(situacaoAgora({ ...base, afastadoDiaInteiro: true, agoraMin: h("10:00") }).situacao).toBe("afastado");
    expect(situacaoAgora({ ...base, estado: "sem_jornada", horario: null, agoraMin: h("10:00") }).situacao).toBe("sem_jornada");
  });
  it("trabalhou na folga: aparece trabalhando, sem atraso", () => {
    expect(situacaoAgora({ ...base, estado: "folga_escala", batidas: [{ tipo: "entrada", minutos: h("09:00") }], agoraMin: h("10:00") })).toEqual({ situacao: "trabalhando", atrasoMin: 0, entradaPrevista: null });
  });
});

const dia = (f: string, data: string, p: Partial<DiaApurado>): DiaApurado & { funcionario_id: string } => ({
  funcionario_id: f, data, previsto_min: 480, trabalhado_min: 480, saldo_min: 0, extra_min: 0, extra_repouso_min: 0, atraso_min: 0, devido_min: 0,
  abonado_min: 0, compensado_min: 0, falta: "nao", situacao: "normal", ...p,
});

describe("presença da semana", () => {
  it("conta presentes, faltas e afastados só nos dias com trabalho previsto", () => {
    const dias = [
      dia("a", "2026-12-01", {}),
      dia("b", "2026-12-01", { trabalhado_min: 0, falta: "injustificada", situacao: "falta" }),
      dia("c", "2026-12-01", { trabalhado_min: 0, falta: "justificada", situacao: "falta" }),
      dia("d", "2026-12-01", { previsto_min: 0, trabalhado_min: 0, situacao: "repouso" }),
      dia("e", "2026-12-01", { trabalhado_min: 200, situacao: "incompleto" }),
    ];
    expect(presencaPorDia(dias, ["2026-12-01", "2026-12-02"])).toEqual([
      { data: "2026-12-01", esperados: 4, presentes: 2, faltas: 1, afastados: 1, incompletos: 1 },
      { data: "2026-12-02", esperados: 0, presentes: 0, faltas: 0, afastados: 0, incompletos: 0 },
    ]);
  });
});

describe("destaques do mês", () => {
  it("ordena extras e atrasos por horas e faltas por dias; hoje fica de fora", () => {
    const dias = [
      dia("a", "2026-12-01", { extra_min: 120, saldo_min: 120 }),
      dia("a", "2026-12-02", { extra_repouso_min: 60, saldo_min: 60, previsto_min: 0, situacao: "repouso" }),
      dia("b", "2026-12-01", { extra_min: 30, saldo_min: 30 }),
      dia("b", "2026-12-02", { devido_min: 50, saldo_min: -50, atraso_min: 50 }),
      dia("c", "2026-12-01", { trabalhado_min: 0, devido_min: 480, saldo_min: -480, falta: "injustificada", situacao: "falta" }),
      dia("c", "2026-12-03", { extra_min: 600, saldo_min: 600 }), // hoje
    ];
    const r = destaquesDoMes(dias, "2026-12-03");
    expect(r.extras).toEqual([{ funcionarioId: "a", minutos: 180, dias: 2 }, { funcionarioId: "b", minutos: 30, dias: 1 }]);
    expect(r.atrasos).toEqual([{ funcionarioId: "b", minutos: 50, dias: 1 }]);
    expect(r.faltas).toEqual([{ funcionarioId: "c", minutos: 480, dias: 1 }]);
  });
});
