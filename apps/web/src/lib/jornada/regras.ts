/**
 * Fases legais da jornada — EC 141/2026 (fim da 6x1) e Portaria MTE 2.041/2026.
 * Fonte das regras: skill "escala-5x2-ec141" (texto integral da EC) + Portaria (DOU 23/11/2026).
 * O motor aplica SEMPRE a fase vigente no dia trabalhado.
 */

export type FaseLegal = {
  inicio: string | null; // AAAA-MM-DD (inclusive)
  fim: string | null; // AAAA-MM-DD (inclusive)
  nome: string;
  limiteSemanalMin: number;
  limiteDiarioMin: number;
  repousosSemana: 1 | 2;
  divisor: number; // salário-hora = salário mensal ÷ divisor (Portaria art. 10)
};

export const FASES: readonly FaseLegal[] = [
  { inicio: null, fim: "2026-12-15", nome: "Regra anterior (44h, 1 folga)", limiteSemanalMin: 44 * 60, limiteDiarioMin: 8 * 60, repousosSemana: 1, divisor: 220 },
  { inicio: "2026-12-16", fim: "2027-12-15", nome: "EC 141 — 1ª etapa (42h, 2 folgas)", limiteSemanalMin: 42 * 60, limiteDiarioMin: 8 * 60, repousosSemana: 2, divisor: 210 },
  { inicio: "2027-12-16", fim: null, nome: "EC 141 — regra definitiva (40h, 2 folgas)", limiteSemanalMin: 40 * 60, limiteDiarioMin: 8 * 60, repousosSemana: 2, divisor: 200 },
];

export const MARCOS = {
  publicacao: "2026-10-16",
  inicio5x2: "2026-12-16",
  fimContratosPublicos: "2027-10-16",
  inicio40h: "2027-12-16",
} as const;

/** Alta renda (EC art. 8º): diploma superior + remuneração ≥ 2,5 × teto do RGPS. Atualizar o teto todo ano. */
export const ALTA_RENDA = { tetoRgps: 8475.55, multiplicador: 2.5, anoTeto: 2026 } as const;
export const LIMITE_ALTA_RENDA = Math.round(ALTA_RENDA.tetoRgps * ALTA_RENDA.multiplicador * 100) / 100; // R$ 21.188,88

export function faseNaData(dia: string): FaseLegal {
  const f = FASES.find((x) => (!x.inicio || dia >= x.inicio) && (!x.fim || dia <= x.fim));
  if (!f) throw new Error(`Data fora das fases: ${dia}`);
  return f;
}

/** Salário-hora pelo divisor da fase (Portaria art. 10). Divisor da norma coletiva só se for mais favorável (§6º). */
export function salarioHora(salarioMensal: number, dia: string, divisorConvencao?: number | null): number {
  const legal = faseNaData(dia).divisor;
  const divisor = divisorConvencao && divisorConvencao < legal ? divisorConvencao : legal;
  return salarioMensal / divisor;
}

export function arredondarReais(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

export function formatarReais(v: number): string {
  return arredondarReais(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\s/g, " ");
}

/** 512 -> "8h32" */
export function formatarMinutos(min: number): string {
  const sinal = min < 0 ? "−" : "";
  const m = Math.abs(Math.round(min));
  return `${sinal}${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`;
}

/** "08:30" -> 510. Valor vazio ou inválido -> NaN (nunca lança erro). */
export function horaParaMinutos(hhmm: string | null | undefined): number {
  const m = /^([01]\d|2[0-3]):([0-5]\d)/.exec(hhmm ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : Number.NaN;
}

/** Horário "HH:MM" válido? */
export function horaValida(hhmm: string | null | undefined): boolean {
  return !Number.isNaN(horaParaMinutos(hhmm));
}
