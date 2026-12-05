import { describe, expect, it } from "vitest";
import { conferirEscala, estadoDoDia } from "../escala";
import type { JornadaRegistro } from "../jornada";

const dia = { entrada: "08:00", saida_intervalo: "12:00", volta_intervalo: "13:00", saida: "17:00" };
const rotativa: JornadaRegistro = { id: "r", funcionario_id: "f", vigente_desde: "2026-01-01", tipo: "personalizada", dias: [dia, dia, dia, dia, dia, dia, dia], carga_semanal_min: 3360, observacao: null, criado_em: "2026-01-01" };
const fixa: JornadaRegistro = { ...rotativa, id: "x", dias: [dia, dia, dia, dia, dia, null, null] };
const datas = (...d: string[]) => new Set(d);
/** Folgas sábado + domingo de todas as semanas entre duas datas. */
function fimDeSemana(de: string, ate: string) {
  const s = new Set<string>();
  for (let x = new Date(`${de}T12:00:00Z`); x.toISOString().slice(0, 10) <= ate; x.setUTCDate(x.getUTCDate() + 1)) if ([0, 6].includes(x.getUTCDay())) s.add(x.toISOString().slice(0, 10));
  return s;
}

describe("estado do dia", () => {
  it("jornada fixa: sábado e domingo são folga fixa; a escala marca folga em dia de trabalho", () => {
    expect(estadoDoDia([fixa], new Set(), "2027-01-09")).toBe("folga_fixa");
    expect(estadoDoDia([fixa], new Set(), "2027-01-06")).toBe("trabalho");
    expect(estadoDoDia([fixa], datas("2027-01-06"), "2027-01-06")).toBe("folga_escala");
    expect(estadoDoDia([], new Set(), "2027-01-06")).toBe("sem_jornada");
  });
});

describe("conferência do mês", () => {
  it("janeiro/2027 com sábado e domingo de folga: conforme (comércio)", () => {
    const r = conferirEscala({ ano: 2027, mes: 1, folgas: fimDeSemana("2026-12-01", "2027-01-31"), atividade: "comercio" });
    expect(r.erros).toEqual([]);
    expect([r.folgas, r.folgasExigidas, r.maiorSequencia]).toEqual([10, 9, 5]);
  });
  it("6x1 em janeiro/2027 (só domingo): semanas com 1 folga são erro sem convenção", () => {
    const domingos = new Set([...fimDeSemana("2026-12-01", "2027-01-31")].filter((d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 0));
    const r = conferirEscala({ ano: 2027, mes: 1, folgas: domingos, atividade: "comercio" });
    expect(r.conforme).toBe(false);
    expect(r.erros.some((e) => e.includes("menos de 2 folgas"))).toBe(true);
    // A média mensal é regra do regime compensatório (convenção coletiva); sem ela, o erro é o das semanas.
    expect(r.erros.some((e) => e.startsWith("Faltam"))).toBe(false);
    const comCct = conferirEscala({ ano: 2027, mes: 1, folgas: domingos, atividade: "comercio", regimeCompensatorioCct: true });
    expect(comCct.erros.some((e) => e.startsWith("Faltam"))).toBe(true);
  });
  it("jornada que começa no meio do mês: dias antes dela ficam fora das contas", () => {
    // 5x2 (sábado e domingo de folga) valendo só a partir de 16/12/2026.
    const semJornada = new Set(Array.from({ length: 15 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`));
    const folgas = new Set(["2026-12-19", "2026-12-20", "2026-12-26", "2026-12-27"]);
    const r = conferirEscala({ ano: 2026, mes: 12, folgas, atividade: "outras", semJornada });
    expect(r.erros).toEqual([]);
  });
  it("dezembro/2026: semanas antes de 16/12 com 1 folga são válidas; depois precisam de 2", () => {
    const folgas = new Set(["2026-11-29", "2026-12-06", "2026-12-13", "2026-12-19", "2026-12-20", "2026-12-26", "2026-12-27"]);
    const r = conferirEscala({ ano: 2026, mes: 12, folgas, atividade: "comercio" });
    expect(r.erros.filter((e) => e.includes("menos de 2 folgas"))).toEqual([]);
    expect(r.folgasExigidas).toBe(Math.ceil(15 / 7 + (16 * 2) / 7 - 1e-9)); // 1/semana até 15/12, 2/semana depois
  });
  it("mais de 6 dias seguidos de trabalho, contando o fim do mês anterior", () => {
    const folgas = datas("2027-01-25", "2027-01-26"); // última folga de janeiro em 26/01 → 27/01 a 03/02 seguidos
    const r = conferirEscala({ ano: 2027, mes: 2, folgas: new Set([...folgas, "2027-02-06", "2027-02-07", "2027-02-13", "2027-02-14", "2027-02-20", "2027-02-21", "2027-02-27", "2027-02-28"]), atividade: "outras" });
    expect(r.erros.some((e) => e.includes("10 dias seguidos") && e.includes("27/01"))).toBe(true);
  });
  it("comércio: 3 domingos seguidos sem folga é erro; demais atividades só alerta com 4", () => {
    // Folgas ter+qua em fevereiro/2027, domingos trabalhados; janeiro com domingo de folga em 31/01.
    const base = new Set(["2027-01-31"]);
    for (const d of ["02", "03", "09", "10", "16", "17", "23", "24"]) base.add(`2027-02-${d}`);
    const comercio = conferirEscala({ ano: 2027, mes: 2, folgas: base, atividade: "comercio" });
    expect(comercio.erros.some((e) => e.includes("domingos seguidos sem folga (07/02, 14/02, 21/02") && e.includes("3 semanas"))).toBe(true);
    const outras = conferirEscala({ ano: 2027, mes: 2, folgas: base, atividade: "outras" });
    expect(outras.erros.some((e) => e.includes("domingos"))).toBe(false);
    expect(outras.alertas.some((e) => e.includes("4 domingos seguidos"))).toBe(true);
  });
  it("revezamento de domingos a cada 3 semanas no comércio é conforme", () => {
    const f = new Set<string>();
    // jan/2027: folga no domingo 10 e 31 (a cada 3 semanas) + folga extra na semana para dar 2
    for (const d of ["2026-12-20", "2027-01-10", "2027-01-31"]) f.add(d);
    for (const d of ["2027-01-04", "2027-01-05", "2027-01-12", "2027-01-13", "2027-01-18", "2027-01-19", "2027-01-20", "2027-01-26", "2027-01-27"]) f.add(d);
    const r = conferirEscala({ ano: 2027, mes: 1, folgas: f, atividade: "comercio" });
    expect(r.erros.filter((e) => e.includes("domingo"))).toEqual([]);
  });
});
