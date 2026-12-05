import { describe, expect, it } from "vitest";
import { conferirEscala, estadoDoDia } from "../escala";
import { gerarEscala, type FuncionarioGerador } from "../gerador";
import type { JornadaRegistro } from "../jornada";

const dia = { entrada: "08:00", saida_intervalo: "12:00", volta_intervalo: "13:00", saida: "17:00" };
const rotativa = (id: string): JornadaRegistro => ({ id, funcionario_id: id, vigente_desde: "2026-01-01", tipo: "personalizada", dias: [dia, dia, dia, dia, dia, dia, dia], carga_semanal_min: 3360, observacao: null, criado_em: "2026-01-01" });
const fixa: JornadaRegistro = { ...rotativa("fixa"), dias: [dia, dia, dia, dia, dia, null, null] };

function func(id: string, jornada: JornadaRegistro, escala = new Set<string>()): FuncionarioGerador {
  const folgas = new Set<string>();
  for (let x = new Date("2026-11-01T12:00:00Z"); x.toISOString() < "2027-03-01"; x.setUTCDate(x.getUTCDate() + 1)) {
    const d = x.toISOString().slice(0, 10);
    const e = estadoDoDia([jornada], escala, d);
    if (e === "folga_fixa" || e === "folga_escala") folgas.add(d);
  }
  return { id, estado: (d) => estadoDoDia([jornada], escala, d), folgas };
}
const aplicar = (f: FuncionarioGerador, novas: { funcionario_id: string; data: string }[]) => new Set([...f.folgas, ...novas.filter((n) => n.funcionario_id === f.id).map((n) => n.data)]);
const diasDe = (ano: number, mes: number) => Array.from({ length: new Date(Date.UTC(ano, mes, 0)).getUTCDate() }, (_, i) => `${ano}-${String(mes).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`);

describe("gerador de escala", () => {
  it("5 funcionários em escala rotativa, fevereiro/2027 (comércio): todos dentro da regra", () => {
    // janeiro já com folgas no fim (como se tivesse sido gerado antes)
    const pre = new Set(["2027-01-30", "2027-01-31"]);
    const fs = ["a", "b", "c", "d", "e"].map((id) => func(id, rotativa(id), new Set(pre)));
    const novas = gerarEscala({ ano: 2027, mes: 2, desde: "2027-02-01", atividade: "comercio", funcionarios: fs });
    for (const f of fs) {
      const r = conferirEscala({ ano: 2027, mes: 2, folgas: aplicar(f, novas), atividade: "comercio" });
      expect(r.erros, f.id).toEqual([]);
    }
  });
  it("mantém gente trabalhando todos os dias e reveza os domingos", () => {
    const fs = ["a", "b", "c", "d", "e", "f"].map((id) => func(id, rotativa(id)));
    const novas = gerarEscala({ ano: 2027, mes: 3, desde: "2027-03-01", atividade: "comercio", funcionarios: fs });
    const todas = fs.map((f) => aplicar(f, novas));
    for (const d of diasDe(2027, 3)) {
      const deFolga = todas.filter((s) => s.has(d)).length;
      expect(deFolga, d).toBeLessThan(fs.length); // nunca todo mundo de folga
      expect(deFolga, d).toBeLessThanOrEqual(3);
    }
    const domingos = diasDe(2027, 3).filter((d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 0);
    for (const dom of domingos) expect(todas.filter((s) => s.has(dom)).length, dom).toBeGreaterThan(0); // alguém folga em cada domingo
  });
  it("não mexe em quem tem folga fixa suficiente nem em folga já marcada", () => {
    const f1 = func("fixo", fixa);
    const manual = new Set(["2027-01-30", "2027-01-31", "2027-02-03"]);
    const f2 = func("manual", rotativa("manual"), manual);
    const novas = gerarEscala({ ano: 2027, mes: 2, desde: "2027-02-01", atividade: "outras", funcionarios: [f1, f2] });
    expect(novas.filter((x) => x.funcionario_id === "fixo")).toEqual([]);
    expect(novas.some((x) => x.data === "2027-02-03")).toBe(false);
    expect(novas.filter((x) => x.funcionario_id === "manual" && x.data >= "2027-02-01" && x.data <= "2027-02-07").length).toBe(1); // completa com 1
  });
  it("não sugere folga em dia que já passou", () => {
    const fs = [func("a", rotativa("a")), func("b", rotativa("b"))];
    const novas = gerarEscala({ ano: 2027, mes: 1, desde: "2027-01-15", atividade: "comercio", funcionarios: fs });
    expect(novas.every((x) => x.data >= "2027-01-15")).toBe(true);
    expect(novas.length).toBeGreaterThan(0);
  });
  it("dezembro/2026: 1 folga por semana antes de 16/12 e 2 depois", () => {
    const f = func("a", rotativa("a"));
    const novas = gerarEscala({ ano: 2026, mes: 12, desde: "2026-12-01", atividade: "outras", funcionarios: [f] });
    const qtd = (de: string, ate: string) => novas.filter((x) => x.data >= de && x.data <= ate).length;
    expect(qtd("2026-12-07", "2026-12-13")).toBe(1);
    expect(qtd("2026-12-21", "2026-12-27")).toBe(2);
    expect(conferirEscala({ ano: 2026, mes: 12, folgas: aplicar(f, novas), atividade: "outras" }).erros.filter((e) => !e.includes("dias seguidos"))).toEqual([]);
  });
});

describe("jornada que começa no meio do mês", () => {
  it("5x2 valendo só a partir de 16/12: não inventa folgas (dias sem jornada não contam como trabalhados)", () => {
    const j: JornadaRegistro = { ...fixa, vigente_desde: "2026-12-16" };
    const f = func("danilo", j);
    expect(gerarEscala({ ano: 2026, mes: 12, desde: "2026-12-04", atividade: "outras", funcionarios: [f] })).toEqual([]);
  });
  it("média mensal só no regime compensatório (convenção coletiva)", () => {
    // Setembro/2027: 8 dias de fim de semana, mas a média (2 × 30/7) pede 9.
    const folgas = new Set<string>();
    for (let x = new Date("2027-08-01T12:00:00Z"); x.toISOString() < "2027-10-01"; x.setUTCDate(x.getUTCDate() + 1)) {
      const d = x.toISOString().slice(0, 10);
      if (estadoDoDia([fixa], new Set(), d) === "folga_fixa") folgas.add(d);
    }
    const f: FuncionarioGerador = { id: "a", estado: (d) => estadoDoDia([fixa], new Set(), d), folgas };
    // 5x2 com sábado e domingo de folga já cumpre 2 folgas por semana: sem convenção, nada a sugerir.
    expect(gerarEscala({ ano: 2027, mes: 9, desde: "2027-09-01", atividade: "outras", funcionarios: [f] })).toEqual([]);
    // Com convenção (média no mês), completa a folga que falta.
    expect(gerarEscala({ ano: 2027, mes: 9, desde: "2027-09-01", atividade: "outras", funcionarios: [f], regimeCompensatorioCct: true })).toHaveLength(1);
  });
});

describe("virada de mês no revezamento de domingos", () => {
  it("gerando dezembro e depois janeiro, ninguém passa de 2 domingos seguidos trabalhados (comércio)", () => {
    const ids = ["carlos", "maria"];
    const escalas = ids.map(() => new Set<string>());
    const montar = () => ids.map((id, k) => func(id, rotativa(id), escalas[k]));
    for (const [ano, mes, desde] of [[2026, 12, "2026-12-03"], [2027, 1, "2027-01-01"]] as const) {
      const novas = gerarEscala({ ano, mes, desde, atividade: "comercio", funcionarios: montar() });
      for (const n of novas) escalas[ids.indexOf(n.funcionario_id)].add(n.data);
    }
    const fs = montar();
    for (const f of fs) {
      const r = conferirEscala({ ano: 2027, mes: 1, folgas: f.folgas, atividade: "comercio" });
      expect(r.erros.filter((e) => e.includes("domingo")), f.id).toEqual([]);
    }
    const domingosJan = diasDe(2027, 1).filter((d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 0);
    for (const d of domingosJan) expect(fs.filter((f) => f.folgas.has(d)).length, d).toBeLessThan(2);
  });
});
