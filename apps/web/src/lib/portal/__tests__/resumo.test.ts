import { describe, expect, it } from "vitest";
import type { DiaJornada } from "../../jornada/jornada";
import { diasDoMes, formatarSaldo, proximasFolgas, totaisDoMes, type MeuPonto } from "../resumo";

const dia: DiaJornada = { entrada: "08:00", saida_intervalo: "12:00", volta_intervalo: "13:00", saida: "17:00" };
const base = (extra: Partial<MeuPonto> = {}): MeuPonto => ({
  funcionario: { id: "f1", nome: "Ana Souza", cargo: null, cpf_mascarado: "***", empresa: "Padaria", slug: null, filial: "Matriz", fuso: "America/Sao_Paulo" },
  marcacoes: [],
  apuracao: [],
  jornadas: [{ id: "j1", funcionario_id: "f1", vigente_desde: "2026-01-01", tipo: "5x2", dias: [dia, dia, dia, dia, dia, null, null], carga_semanal_min: 2400, observacao: null, criado_em: "2026-01-01" }],
  folgas_escala: [],
  feriados: [],
  tratamentos: [],
  banco: { saldo_min: 0, a_vencer_30d_min: 0 },
  ...extra,
});
const ap = (data: string, o: Partial<MeuPonto["apuracao"][number]> = {}): MeuPonto["apuracao"][number] => ({
  data, previsto_min: 480, trabalhado_min: 480, saldo_min: 0, extra_min: 0, extra_repouso_min: 0, atraso_min: 0, devido_min: 0, compensado_min: 0, abonado_min: 0, falta: "nao", situacao: "normal", feriado: false, ...o,
});

describe("próximas folgas do funcionário", () => {
  it("fim de semana da jornada, folga da escala e feriado, a partir de amanhã", () => {
    const d = base({ folgas_escala: ["2026-12-09"], feriados: [{ data: "2026-12-25", descricao: "Natal" }] });
    expect(proximasFolgas(d, "2026-12-04", "2026-12-31", 4)).toEqual([
      { data: "2026-12-05", rotulo: "Folga" },
      { data: "2026-12-06", rotulo: "Folga" },
      { data: "2026-12-09", rotulo: "Folga da escala" },
      { data: "2026-12-12", rotulo: "Folga" },
    ]);
    expect(proximasFolgas(d, "2026-12-21", "2026-12-26", 5)).toEqual([{ data: "2026-12-25", rotulo: "Natal" }, { data: "2026-12-26", rotulo: "Folga" }]);
  });
  it("sem jornada cadastrada não inventa folga", () => {
    expect(proximasFolgas(base({ jornadas: [] }), "2026-12-04", "2026-12-31")).toEqual([]);
  });
});

describe("mês do funcionário", () => {
  const d = base({
    marcacoes: [
      { data_hora: "2026-12-01T11:02:00Z", tipo: "entrada", fuso: "America/Sao_Paulo", nsr: 10, hash: "a" },
      { data_hora: "2026-12-01T20:00:00Z", tipo: "saida", fuso: "America/Sao_Paulo", nsr: 11, hash: "b" },
      { data_hora: "2026-12-06T12:00:00Z", tipo: "entrada", fuso: "America/Sao_Paulo", nsr: 12, hash: "c" },
    ],
    apuracao: [
      ap("2026-12-01", { trabalhado_min: 540, saldo_min: 60, extra_min: 60 }),
      ap("2026-12-02", { trabalhado_min: 0, saldo_min: -480, devido_min: 480, situacao: "falta", falta: "injustificada" }),
      ap("2026-12-03", { trabalhado_min: 0, saldo_min: 0, situacao: "falta", falta: "justificada" }),
      ap("2026-12-04", { trabalhado_min: 460, saldo_min: -20, devido_min: 20, atraso_min: 20 }),
    ],
    tratamentos: [{ id: "t1", funcionario_id: "f1", tipo: "atestado", data_inicio: "2026-12-03", data_fim: "2026-12-03", dia_inteiro: true, minutos: null, status: "aprovado" }],
  });
  const linhas = diasDoMes(d, 2026, 12, "2026-12-05");

  it("uma linha por dia, batidas no horário de Brasília", () => {
    expect(linhas).toHaveLength(31);
    expect(linhas[0].batidas.map((b) => `${b.hora} ${b.tipo}`)).toEqual(["08:02 entrada", "17:00 saida"]);
    expect(linhas[0]).toMatchObject({ trabalhadoMin: 540, saldoMin: 60, marcador: null });
  });
  it("marca falta, atestado, atraso e batida em folga", () => {
    expect(linhas[1].marcador).toEqual({ texto: "Falta", tom: "erro" });
    expect(linhas[2].marcador).toEqual({ texto: "Atestado médico", tom: "ok" });
    expect(linhas[3].marcador).toEqual({ texto: "Atraso", tom: "alerta" });
    expect(linhas[5].marcador).toEqual({ texto: "Folga (trabalhou)", tom: "folga" });
  });
  it("dias futuros não mostram horas nem falta", () => {
    expect(linhas[8]).toMatchObject({ trabalhadoMin: null, saldoMin: null, marcador: null });
  });
  it("totais só dos dias já fechados", () => {
    expect(totaisDoMes(d, "2026-12-04")).toMatchObject({ trabalhadoMin: 540, saldoMin: -420, extraMin: 60, atrasoMin: 0, faltaMin: 480, faltas: 1 });
  });
  it("saldo sempre com sinal", () => {
    expect([formatarSaldo(135), formatarSaldo(-40), formatarSaldo(0)]).toEqual(["+2h15", "−0h40", "0h00"]);
  });
});
