import { describe, expect, it } from "vitest";
import { alertaDoCelular, ordenarMotivos } from "../celular-conferencia";

describe("alertaDoCelular", () => {
  it("destaca fora da área com a distância", () => {
    expect(alertaDoCelular({ situacao: "fora", distancia_m: 350 })).toEqual({ titulo: "FORA DA ÁREA", corpo: "celular, fora da área (a 350 m da filial)" });
    expect(alertaDoCelular({ situacao: "fora", distancia_m: 12_345 })?.corpo).toBe("celular, fora da área (a 12,3 km da filial)");
  });
  it("destaca sem localização e ignora o resto", () => {
    expect(alertaDoCelular({ situacao: "sem_localizacao", distancia_m: null })?.titulo).toBe("SEM LOCALIZAÇÃO");
    expect(alertaDoCelular({ situacao: "dentro", distancia_m: 20 })).toBeNull();
    expect(alertaDoCelular({ situacao: "externo", distancia_m: null })).toBeNull();
    expect(alertaDoCelular(null)).toBeNull();
  });
});

describe("ordenarMotivos", () => {
  it("põe os sinais fortes primeiro e descarta desconhecidos", () => {
    expect(ordenarMotivos(["fora", "qualquer", "ponto_repetido", "precisao_irreal"])).toEqual(["ponto_repetido", "precisao_irreal", "fora"]);
  });
});
