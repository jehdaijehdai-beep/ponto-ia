import { describe, expect, it } from "vitest";
import { batidasEfetivas, instanteNoFuso, type Ajuste } from "../ajustes";

const base: Omit<Ajuste, "id" | "tipo" | "data_hora" | "tipo_marcacao" | "marcacao_id" | "status"> = {
  funcionario_id: "f",
  dia: "2026-12-03",
  fuso: "America/Sao_Paulo",
  marcacao_data_hora: null,
  marcacao_fuso: null,
  marcacao_tipo: null,
  motivo: "motivo de teste",
  origem: "painel",
  comentario_decisao: null,
  criado_em: "2026-12-04T10:00:00Z",
};

describe("tratamento de batidas", () => {
  it("converte o horário local da filial para UTC", () => {
    expect(instanteNoFuso("2026-12-03", "13:05", "America/Sao_Paulo")).toBe("2026-12-03T16:05:00.000Z");
    expect(instanteNoFuso("2026-12-03", "08:00", "America/Manaus")).toBe("2026-12-03T12:00:00.000Z");
    expect(instanteNoFuso("2026-12-03", "08:00", "America/Noronha")).toBe("2026-12-03T10:00:00.000Z");
  });

  it("tira a desconsiderada aprovada e põe a incluída aprovada (pendente não conta)", () => {
    const originais = [
      { id: "a", tipo: "entrada" as const, data_hora: "2026-12-03T11:00:00Z", fuso: "America/Sao_Paulo" },
      { id: "b", tipo: "saida_almoco" as const, data_hora: "2026-12-03T11:03:00Z", fuso: "America/Sao_Paulo" },
      { id: "c", tipo: "saida" as const, data_hora: "2026-12-03T20:00:00Z", fuso: "America/Sao_Paulo" },
    ];
    const ajustes: Ajuste[] = [
      { ...base, id: "1", tipo: "desconsiderar", data_hora: null, tipo_marcacao: null, marcacao_id: "b", status: "aprovado" },
      { ...base, id: "2", tipo: "incluir", data_hora: "2026-12-03T15:00:00Z", tipo_marcacao: "saida_almoco", marcacao_id: null, status: "aprovado" },
      { ...base, id: "3", tipo: "incluir", data_hora: "2026-12-03T16:00:00Z", tipo_marcacao: "volta_almoco", marcacao_id: null, status: "pendente" },
    ];
    expect(batidasEfetivas(originais, ajustes).map((b) => `${b.tipo}${b.incluida ? "*" : ""}`)).toEqual(["entrada", "saida_almoco*", "saida"]);
  });
});
