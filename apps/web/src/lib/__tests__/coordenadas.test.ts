import { describe, expect, it } from "vitest";
import { lerCoordenadas } from "../filiais";

describe("coordenadas da área da filial", () => {
  it("entende o formato copiado do Google Maps", () => {
    expect(lerCoordenadas("-23.550520, -46.633308")).toEqual({ latitude: -23.55052, longitude: -46.633308 });
    expect(lerCoordenadas("-23.5505196 -46.6333081")).toEqual({ latitude: -23.55052, longitude: -46.633308 });
  });

  it("entende vírgula como decimal", () => {
    expect(lerCoordenadas("-23,550520 -46,633308")).toEqual({ latitude: -23.55052, longitude: -46.633308 });
  });

  it("recusa o que não é coordenada", () => {
    expect(lerCoordenadas("")).toBeNull();
    expect(lerCoordenadas("Rua das Flores, 10")).toBeNull();
    expect(lerCoordenadas("-123.5, -46.6")).toBeNull();
    expect(lerCoordenadas("-23.5")).toBeNull();
  });
});
