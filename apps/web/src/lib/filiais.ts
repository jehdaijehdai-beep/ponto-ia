// Estados e fusos horários do Brasil (compartilhado entre servidor e navegador).

export const UFS = [
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA",
  "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
] as const;
export type UF = (typeof UFS)[number];

export const FUSOS: { valor: string; rotulo: string }[] = [
  { valor: "America/Sao_Paulo", rotulo: "Brasília (UTC−3) — SP, RJ, MG, ES, GO, DF, Sul" },
  { valor: "America/Fortaleza", rotulo: "Fortaleza (UTC−3) — CE, MA, PI, RN, PB" },
  { valor: "America/Recife", rotulo: "Recife (UTC−3) — PE" },
  { valor: "America/Maceio", rotulo: "Maceió (UTC−3) — AL, SE" },
  { valor: "America/Bahia", rotulo: "Salvador (UTC−3) — BA" },
  { valor: "America/Belem", rotulo: "Belém (UTC−3) — PA, AP" },
  { valor: "America/Araguaina", rotulo: "Araguaína (UTC−3) — TO" },
  { valor: "America/Noronha", rotulo: "Fernando de Noronha (UTC−2)" },
  { valor: "America/Cuiaba", rotulo: "Cuiabá (UTC−4) — MT" },
  { valor: "America/Campo_Grande", rotulo: "Campo Grande (UTC−4) — MS" },
  { valor: "America/Manaus", rotulo: "Manaus (UTC−4) — AM" },
  { valor: "America/Porto_Velho", rotulo: "Porto Velho (UTC−4) — RO" },
  { valor: "America/Boa_Vista", rotulo: "Boa Vista (UTC−4) — RR" },
  { valor: "America/Rio_Branco", rotulo: "Rio Branco (UTC−5) — AC" },
];

/** Fuso sugerido pela UF (capital do estado). */
export const FUSO_POR_UF: Record<UF, string> = {
  AC: "America/Rio_Branco", AL: "America/Maceio", AP: "America/Belem", AM: "America/Manaus",
  BA: "America/Bahia", CE: "America/Fortaleza", DF: "America/Sao_Paulo", ES: "America/Sao_Paulo",
  GO: "America/Sao_Paulo", MA: "America/Fortaleza", MT: "America/Cuiaba", MS: "America/Campo_Grande",
  MG: "America/Sao_Paulo", PA: "America/Belem", PB: "America/Fortaleza", PR: "America/Sao_Paulo",
  PE: "America/Recife", PI: "America/Fortaleza", RJ: "America/Sao_Paulo", RN: "America/Fortaleza",
  RS: "America/Sao_Paulo", RO: "America/Porto_Velho", RR: "America/Boa_Vista", SC: "America/Sao_Paulo",
  SP: "America/Sao_Paulo", SE: "America/Maceio", TO: "America/Araguaina",
};

export type Endereco = {
  cep?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  uf?: string;
};

export function enderecoResumido(e: Endereco | null | undefined): string {
  if (!e) return "";
  const rua = [e.logradouro, e.numero].filter(Boolean).join(", ");
  const local = [e.cidade, e.uf].filter(Boolean).join("/");
  return [rua, e.bairro, local].filter(Boolean).join(" · ");
}

export function rotuloFuso(valor: string): string {
  return FUSOS.find((f) => f.valor === valor)?.rotulo.split(" — ")[0] ?? valor;
}

/**
 * Coordenadas coladas do Google Maps ("-23.550520, -46.633308") ou digitadas com vírgula decimal
 * ("-23,550520 -46,633308") → latitude e longitude (6 casas, ~10 cm). null se não entender.
 */
export function lerCoordenadas(texto: string): { latitude: number; longitude: number } | null {
  const comVirgula = texto.match(/-?\d+,\d+/g);
  const numeros = comVirgula?.length === 2 && !texto.includes(".") ? comVirgula.map((n) => n.replace(",", ".")) : texto.match(/-?\d+(?:\.\d+)?/g);
  if (numeros?.length !== 2) return null;
  const [latitude, longitude] = numeros.map(Number);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude: Math.round(latitude * 1e6) / 1e6, longitude: Math.round(longitude * 1e6) / 1e6 };
}
