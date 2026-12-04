/**
 * A conta das horas do mês, igual em todas as telas (Horas do mês, pasta do funcionário, Meu ponto).
 * Lê só o cálculo oficial (apuracao_diaria). Em cada dia: saldo = extras − horas devidas,
 * e as devidas se dividem em atrasos/saídas antes, faltas e folga do banco.
 * Dias com batida faltando ficam de fora (não vão para o banco até alguém corrigir).
 * Funções puras, testadas em __tests__/horas-mes.test.ts.
 */
import { formatarMinutos } from "./regras";

export type DiaApurado = {
  data: string;
  previsto_min: number;
  trabalhado_min: number;
  saldo_min: number;
  extra_min: number;
  extra_repouso_min: number;
  atraso_min: number;
  devido_min: number;
  abonado_min: number;
  compensado_min: number;
  falta: "nao" | "justificada" | "injustificada";
  situacao: "normal" | "repouso" | "falta" | "incompleto";
};

export const COLUNAS_DIA_APURADO =
  "data, previsto_min, trabalhado_min, saldo_min, extra_min, extra_repouso_min, atraso_min, devido_min, abonado_min, compensado_min, falta, situacao";

export type HorasMes = {
  trabalhadoMin: number;
  previstoMin: number;
  /** Extras em dia normal. */
  extraMin: number;
  /** Trabalho em folga ou feriado. */
  extraRepousoMin: number;
  /** Atrasos e saídas antes do horário (o que faltou nos dias trabalhados). */
  atrasoMin: number;
  diasComAtraso: number;
  /** Horas dos dias de falta sem justificativa. */
  faltaMin: number;
  faltas: number;
  faltasJustificadas: number;
  /** Folgas tiradas do banco de horas. */
  folgaBancoMin: number;
  abonadoMin: number;
  /** extras − atrasos − faltas − folgas do banco (dias com batida faltando ficam de fora). */
  saldoMin: number;
  diasIncompletos: number;
  /** Horas trabalhadas nos dias com batida faltando (fora do saldo). */
  trabalhadoIncompletoMin: number;
};

/** Divide as horas devidas do dia em falta, folga do banco e atraso. */
export function partesDoDia(d: Pick<DiaApurado, "devido_min" | "compensado_min" | "falta">) {
  const faltaMin = d.falta === "injustificada" ? d.devido_min : 0;
  const folgaBancoMin = Math.min(d.compensado_min, d.devido_min - faltaMin);
  return { faltaMin, folgaBancoMin, atrasoMin: d.devido_min - faltaMin - folgaBancoMin };
}

/** Soma os dias apurados (antes de `ate`, se informado: o dia de hoje só entra quando fecha). */
export function resumirHoras(dias: DiaApurado[], ate?: string): HorasMes {
  const h: HorasMes = {
    trabalhadoMin: 0, previstoMin: 0, extraMin: 0, extraRepousoMin: 0, atrasoMin: 0, diasComAtraso: 0, faltaMin: 0, faltas: 0,
    faltasJustificadas: 0, folgaBancoMin: 0, abonadoMin: 0, saldoMin: 0, diasIncompletos: 0, trabalhadoIncompletoMin: 0,
  };
  for (const d of dias) {
    if (ate && d.data >= ate) continue;
    h.trabalhadoMin += d.trabalhado_min;
    if (d.situacao === "incompleto") {
      h.diasIncompletos++;
      h.trabalhadoIncompletoMin += d.trabalhado_min;
      continue;
    }
    const p = partesDoDia(d);
    h.previstoMin += d.previsto_min;
    h.extraMin += d.extra_min;
    h.extraRepousoMin += d.extra_repouso_min;
    h.atrasoMin += p.atrasoMin;
    if (p.atrasoMin > 0) h.diasComAtraso++;
    h.faltaMin += p.faltaMin;
    if (d.falta === "injustificada") h.faltas++;
    if (d.falta === "justificada") h.faltasJustificadas++;
    h.folgaBancoMin += p.folgaBancoMin;
    h.abonadoMin += d.abonado_min;
    h.saldoMin += d.saldo_min;
  }
  return h;
}

/** "+2h15" / "−0h40" / "0h00". */
export function comSinal(min: number): string {
  return min > 0 ? `+${formatarMinutos(min)}` : min < 0 ? `−${formatarMinutos(-min)}` : "0h00";
}

/** A conta escrita por extenso: "8h34 de extras − 1h00 de atrasos − 8h00 de faltas = −0h26". */
export function fraseDaConta(h: HorasMes): string {
  const extras = h.extraMin + h.extraRepousoMin;
  const partes = [`${formatarMinutos(extras)} de extras`];
  if (h.atrasoMin) partes.push(`${formatarMinutos(h.atrasoMin)} de atrasos`);
  if (h.faltaMin) partes.push(`${formatarMinutos(h.faltaMin)} de faltas`);
  if (h.folgaBancoMin) partes.push(`${formatarMinutos(h.folgaBancoMin)} de folga do banco`);
  return `${partes.join(" − ")} = ${comSinal(h.saldoMin)}`;
}
