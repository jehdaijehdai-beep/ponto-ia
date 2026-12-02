import { describe, expect, it } from "vitest";
import { apurarDia, type MarcacaoDia } from "../apuracao";
import { alertasFuncionamento, feriadosDaFilial, tratamentoDoDia, type TratamentoRegistro } from "../calendario";
import type { DiaJornada } from "../jornada";
import { horaParaMinutos } from "../regras";

const J: DiaJornada = { entrada: "08:00", saida_intervalo: "12:00", volta_intervalo: "13:00", saida: "17:00" };
const bat = (...horas: string[]): MarcacaoDia[] =>
  horas.map((h, i) => ({ tipo: (["entrada", "saida_almoco", "volta_almoco", "saida"] as const)[i % 4], minutos: horaParaMinutos(h) }));
const t = (p: Partial<TratamentoRegistro>): TratamentoRegistro => ({
  id: "x",
  funcionario_id: "f",
  tipo: "atestado",
  data_inicio: "2026-11-26",
  data_fim: "2026-11-27",
  dia_inteiro: true,
  minutos: null,
  status: "aprovado",
  ...p,
});

describe("tratamentos do dia", () => {
  it("atestado de 2 dias cobre os dois dias e só os aprovados contam", () => {
    expect(tratamentoDoDia([t({})], "2026-11-27")?.diaInteiro).toBe(true);
    expect(tratamentoDoDia([t({})], "2026-11-28")).toBeNull();
    expect(tratamentoDoDia([t({ status: "pendente" })], "2026-11-26")).toBeNull();
    expect(tratamentoDoDia([t({ status: "cancelado" })], "2026-11-26")).toBeNull();
  });
  it("duas declarações no mesmo dia somam as horas", () => {
    const d = { tipo: "declaracao" as const, dia_inteiro: false, data_inicio: "2026-11-30", data_fim: "2026-11-30" };
    const r = tratamentoDoDia([t({ ...d, minutos: 60 }), t({ ...d, minutos: 30 })], "2026-11-30");
    expect(r).toMatchObject({ diaInteiro: false, minutos: 90, rotulo: "Declaração de comparecimento" });
  });
  it("Ex. 5 com o tratamento vindo do banco: falta abonada, saldo 0", () => {
    const r = apurarDia({ jornadaDia: J, marcacoes: [], tratamento: tratamentoDoDia([t({})], "2026-11-26") });
    expect([r.falta, r.saldoMin, r.abonadoMin]).toEqual(["justificada", 0, 480]);
  });
  it("atestado do dia inteiro com batidas (foi embora passando mal) cobre o que faltou", () => {
    const r = apurarDia({ jornadaDia: J, marcacoes: bat("08:00", "10:00"), tratamento: { tipo: "atestado", diaInteiro: true } });
    expect([r.saldoMin, r.abonadoMin, r.devidoMin]).toEqual([0, 360, 0]);
  });
  it("atraso coberto por declaração não conta como atraso", () => {
    const r = apurarDia({ jornadaDia: J, marcacoes: bat("09:00", "12:00", "13:00", "17:00"), tratamento: { tipo: "abono", diaInteiro: false, minutos: 60 } });
    expect([r.saldoMin, r.atrasoMin]).toEqual([0, 0]);
  });
});

describe("feriados da filial", () => {
  const lista = [
    { data: "2026-11-20", descricao: "Consciência Negra", tipo: "feriado" as const, empresa_id: null, filial_id: null },
    { data: "2026-06-04", descricao: "Corpus Christi", tipo: "facultativo" as const, empresa_id: null, filial_id: null },
    { data: "2026-03-19", descricao: "São José", tipo: "feriado" as const, empresa_id: "e", filial_id: null },
    { data: "2026-08-15", descricao: "Padroeira", tipo: "feriado" as const, empresa_id: "e", filial_id: "loja" },
  ];
  it("nacional + empresa + só a própria filial; facultativo nacional não conta", () => {
    const m = feriadosDaFilial(lista, "matriz");
    expect([...m.keys()].sort()).toEqual(["2026-03-19", "2026-11-20"]);
    expect(feriadosDaFilial(lista, "loja").get("2026-08-15")).toBe("Padroeira");
  });
  it("facultativo adotado pela empresa vira feriado", () => {
    const m = feriadosDaFilial([...lista, { data: "2026-06-04", descricao: "Corpus Christi", tipo: "feriado", empresa_id: "e", filial_id: null }], "matriz");
    expect(m.has("2026-06-04")).toBe(true);
  });
  it("feriado sem trabalho não é falta; trabalhado vai em dobro", () => {
    expect(apurarDia({ jornadaDia: J, ehFeriado: true, marcacoes: [] })).toMatchObject({ situacao: "repouso", saldoMin: 0, falta: "nao" });
    expect(apurarDia({ jornadaDia: J, ehFeriado: true, marcacoes: bat("08:00", "12:00") }).extraRepousoMin).toBe(240);
  });
});

describe("horário de funcionamento", () => {
  const h = [...Array(5).fill({ abre: "06:00", fecha: "20:00" }), { abre: "06:00", fecha: "13:00" }, null];
  const m = (...x: string[]) => x.map(horaParaMinutos);
  it("dentro do horário: sem alerta", () => expect(alertasFuncionamento(h, 0, m("06:00", "12:00", "13:00", "20:00"))).toEqual([]));
  it("fora do horário: alerta com as batidas", () => expect(alertasFuncionamento(h, 5, m("08:00", "14:30"))[0]).toMatch(/14:30 fora do horário.*06:00–13:00/));
  it("filial fechada no dia", () => expect(alertasFuncionamento(h, 6, m("08:00"))[0]).toMatch(/fechada/));
  it("sem horário cadastrado: nenhum alerta", () => expect(alertasFuncionamento(null, 6, m("08:00"))).toEqual([]));
  it("filial que vira a noite (18:00–02:00)", () => {
    const n = Array(7).fill({ abre: "18:00", fecha: "02:00" });
    expect(alertasFuncionamento(n, 0, m("18:00", "01:30"))).toEqual([]);
    expect(alertasFuncionamento(n, 0, m("15:00"))).toHaveLength(1);
  });
});

describe("folga do banco de horas (mesmo gabarito do teste 010 do banco)", () => {
  it("dia inteiro: não é falta injustificada, mas tira 8h do saldo", () => {
    const tr = tratamentoDoDia([t({ tipo: "folga_banco", data_inicio: "2026-11-26", data_fim: "2026-11-26" })], "2026-11-26");
    expect(tr?.tipo).toBe("compensacao");
    const r = apurarDia({ jornadaDia: J, marcacoes: [], tratamento: tr });
    expect([r.falta, r.saldoMin, r.compensadoMin, r.abonadoMin]).toEqual(["justificada", -480, 480, 0]);
  });
  it("chegar 2h mais tarde usando o banco: sem atraso e −2h no saldo", () => {
    const r = apurarDia({ jornadaDia: J, marcacoes: bat("10:00", "12:00", "13:00", "17:00"), tratamento: { tipo: "compensacao", diaInteiro: false, minutos: 120 } });
    expect([r.atrasoMin, r.saldoMin, r.compensadoMin]).toEqual([0, -120, 120]);
  });
  it("atestado no mesmo dia vence a folga do banco", () => {
    const tr = tratamentoDoDia([t({ tipo: "folga_banco" }), t({ tipo: "atestado" })], "2026-11-26");
    expect(tr?.tipo).toBe("atestado");
  });
});
