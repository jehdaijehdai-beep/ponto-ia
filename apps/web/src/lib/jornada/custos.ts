/**
 * Custo das horas extras em R$ (estimativa para conferência com o contador).
 *  - Salário-hora = salário ÷ divisor da data (220 → 210 → 200, EC 141/2026; o da convenção se for menor).
 *  - Extra em dia normal: + perc_extra_util (padrão 50%). Em repouso/feriado: + perc_extra_repouso (padrão 100% = dobro).
 *  - Adicional noturno: 20% sobre as horas noturnas já reduzidas (CLT art. 73).
 *  - Reflexo no repouso (DSR), conforme a regra da empresa:
 *      "portaria"   → 1/6 das extras pagas (Portaria MTE 2.041/2026 art. 11 §7º), padrão;
 *      "dias_uteis" → extras pagas ÷ dias úteis do mês × domingos e feriados (Súmula 172 TST).
 * Funções puras, testadas em __tests__/custos.test.ts com os exemplos de docs/DIFERENCIAIS-ANALISE.md.
 */
import { arredondarReais, salarioHora } from "./regras";

export const ADICIONAL_NOTURNO = 20;

export type Remuneracao = { vigente_desde: string; salario_mensal: number; criado_em?: string };
export type DiaParaCusto = { data: string; extraMin: number; extraRepousoMin: number; noturnoMin: number };
export type LancamentoParaCusto = { data: string; minutos: number; tipo: string };
export type CalculoDsr = "portaria" | "dias_uteis";
export type RegrasCusto = { perc_extra_util: number; perc_extra_repouso: number; divisor_convencao: number | null; destino_saldo: "banco" | "pagar"; calculo_dsr?: CalculoDsr };
/** Dias do mês para o DSR: úteis (segunda a sábado) e de repouso (domingos e feriados). */
export type CalendarioDsr = { diasUteis: number; repousos: number };

/** Conta os dias úteis e os domingos/feriados de um mês ("AAAA-MM"). */
export function calendarioDsr(mes: string, feriados: Iterable<string>): CalendarioDsr {
  const fer = new Set([...feriados].filter((d) => d.startsWith(mes)));
  const [a, m] = mes.split("-").map(Number);
  const total = new Date(Date.UTC(a, m, 0)).getUTCDate();
  let repousos = 0;
  for (let d = 1; d <= total; d++) {
    const data = `${mes}-${String(d).padStart(2, "0")}`;
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 0 || fer.has(data)) repousos++;
  }
  return { diasUteis: total - repousos, repousos };
}

/** Reflexo das extras pagas no DSR. */
export function reflexoNoDsr(extrasPagas: number, regras: Pick<RegrasCusto, "calculo_dsr">, cal?: CalendarioDsr): number {
  if (regras.calculo_dsr === "dias_uteis" && cal && cal.diasUteis > 0) return (extrasPagas / cal.diasUteis) * cal.repousos;
  return extrasPagas / 6;
}

/** Salário vigente na data (o cadastro mais recente com vigência até a data). */
export function salarioVigente(lista: Remuneracao[], data: string): number | null {
  const v = lista
    .filter((r) => r.vigente_desde <= data)
    .sort((a, b) => (a.vigente_desde === b.vigente_desde ? (b.criado_em ?? "").localeCompare(a.criado_em ?? "") : b.vigente_desde.localeCompare(a.vigente_desde)))[0];
  return v ? Number(v.salario_mensal) : null;
}

export type CustoPeriodo = {
  extraMin: number;
  extraRepousoMin: number;
  noturnoMin: number;
  /** Valor das extras se todas fossem pagas (50% + 100%). */
  valorExtras: number;
  valorExtra50: number;
  valorExtra100: number;
  valorNoturno: number;
  /** Horas do banco que viraram pagamento (vencimento + pagamento manual) no período. */
  bancoPagoMin: number;
  valorBancoPago: number;
  /** Estimativa do que entra na folha: extras (se a empresa paga) ou só o que saiu do banco; + noturno + reflexo no DSR. */
  valorFolha: number;
  reflexoDsr: number;
  diasSemSalario: number;
};

export function custoPeriodo(dias: DiaParaCusto[], lancamentos: LancamentoParaCusto[], salarios: Remuneracao[], regras: RegrasCusto, cal?: CalendarioDsr): CustoPeriodo {
  const fatorUtil = 1 + regras.perc_extra_util / 100;
  const fatorRepouso = 1 + regras.perc_extra_repouso / 100;
  const r = { extraMin: 0, extraRepousoMin: 0, noturnoMin: 0, valorExtra50: 0, valorExtra100: 0, valorNoturno: 0, bancoPagoMin: 0, valorBancoPago: 0, diasSemSalario: 0 };

  for (const d of dias) {
    r.extraMin += d.extraMin;
    r.extraRepousoMin += d.extraRepousoMin;
    r.noturnoMin += d.noturnoMin;
    if (!d.extraMin && !d.extraRepousoMin && !d.noturnoMin) continue;
    const sal = salarioVigente(salarios, d.data);
    if (sal === null) {
      r.diasSemSalario++;
      continue;
    }
    const hora = salarioHora(sal, d.data, regras.divisor_convencao);
    r.valorExtra50 += (d.extraMin / 60) * hora * fatorUtil;
    r.valorExtra100 += (d.extraRepousoMin / 60) * hora * fatorRepouso;
    r.valorNoturno += (d.noturnoMin / 60) * hora * (ADICIONAL_NOTURNO / 100);
  }

  for (const l of lancamentos) {
    if (l.tipo !== "vencimento" && l.tipo !== "pagamento") continue;
    const min = -l.minutos; // saem do banco como negativos
    r.bancoPagoMin += min;
    const sal = salarioVigente(salarios, l.data);
    if (sal === null) {
      r.diasSemSalario++;
      continue;
    }
    r.valorBancoPago += (min / 60) * salarioHora(sal, l.data, regras.divisor_convencao) * fatorUtil;
  }

  const valorExtras = r.valorExtra50 + r.valorExtra100;
  const extrasPagas = regras.destino_saldo === "pagar" ? valorExtras : r.valorBancoPago;
  const reflexoDsr = reflexoNoDsr(extrasPagas, regras, cal);
  return {
    ...r,
    valorExtra50: arredondarReais(r.valorExtra50),
    valorExtra100: arredondarReais(r.valorExtra100),
    valorNoturno: arredondarReais(r.valorNoturno),
    valorBancoPago: arredondarReais(r.valorBancoPago),
    valorExtras: arredondarReais(valorExtras),
    reflexoDsr: arredondarReais(reflexoDsr),
    valorFolha: arredondarReais(extrasPagas + r.valorNoturno + reflexoDsr),
  };
}

/** "2.100,00", "2100,5", "2100.50" ou "2100" → número. Ponto só é decimal quando seguido de 1–2 dígitos no fim. */
export function lerReais(v: string): number {
  const t = v.replace(/[R$\s]/g, "");
  if (t.includes(",")) return Number(t.replace(/\./g, "").replace(",", "."));
  if (/^\d+\.\d{1,2}$/.test(t)) return Number(t);
  return Number(t.replace(/\./g, ""));
}
