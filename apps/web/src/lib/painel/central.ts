/**
 * Central do dia (Visão geral): situação de cada funcionário agora, presença da semana e destaques do mês.
 * Funções puras, testadas em __tests__/central.test.ts.
 */
import type { DiaJornada } from "../jornada/jornada";
import { resumirHoras, type DiaApurado } from "../jornada/horas-mes";
import { horaParaMinutos } from "../jornada/regras";

export type TipoBatida = "entrada" | "saida_almoco" | "volta_almoco" | "saida";

export type Situacao =
  | "atrasado"
  | "nao_veio"
  | "trabalhando"
  | "intervalo"
  | "saiu"
  | "a_chegar"
  | "afastado"
  | "feriado"
  | "folga"
  | "sem_jornada";

/** Ordem na tela: primeiro o que pede atenção. */
export const ORDEM_SITUACAO: Situacao[] = ["atrasado", "nao_veio", "trabalhando", "intervalo", "saiu", "a_chegar", "afastado", "feriado", "folga", "sem_jornada"];

export const ROTULO_SITUACAO: Record<Situacao, string> = {
  atrasado: "Atrasado",
  nao_veio: "Não veio",
  trabalhando: "Trabalhando",
  intervalo: "No intervalo",
  saiu: "Já saiu",
  a_chegar: "Ainda vai chegar",
  afastado: "Atestado",
  feriado: "Feriado",
  folga: "De folga",
  sem_jornada: "Sem jornada cadastrada",
};

export type SituacaoAgora = {
  situacao: Situacao;
  /** Minutos de atraso: na chegada (se já bateu) ou até agora (se ainda não chegou). */
  atrasoMin: number;
  /** Horário previsto de entrada hoje ("08:00"), quando há. */
  entradaPrevista: string | null;
};

/**
 * Situação de um funcionário agora, no fuso da filial.
 * `estado`: o que a jornada e a escala dizem do dia (trabalho, folga ou sem jornada).
 */
export function situacaoAgora(o: {
  estado: "trabalho" | "folga_fixa" | "folga_escala" | "sem_jornada";
  horario: DiaJornada;
  feriado: boolean;
  afastadoDiaInteiro: boolean;
  /** Batidas de hoje em minutos desde 0h, em ordem. */
  batidas: { tipo: TipoBatida; minutos: number }[];
  agoraMin: number;
  toleranciaMin: number;
}): SituacaoAgora {
  const trabalho = o.estado === "trabalho" && !!o.horario;
  const entrada = trabalho ? horaParaMinutos(o.horario!.entrada) : null;
  const entradaPrevista = trabalho ? o.horario!.entrada : null;

  if (o.batidas.length) {
    const ultima = o.batidas[o.batidas.length - 1].tipo;
    const situacao: Situacao = ultima === "saida" ? "saiu" : ultima === "saida_almoco" ? "intervalo" : "trabalhando";
    const chegada = o.batidas.find((b) => b.tipo === "entrada")?.minutos ?? o.batidas[0].minutos;
    const atraso = entrada !== null && !o.feriado && !o.afastadoDiaInteiro ? chegada - entrada : 0;
    return { situacao, atrasoMin: atraso > o.toleranciaMin ? atraso : 0, entradaPrevista };
  }

  if (o.afastadoDiaInteiro) return { situacao: "afastado", atrasoMin: 0, entradaPrevista };
  if (o.feriado && o.estado !== "sem_jornada") return { situacao: "feriado", atrasoMin: 0, entradaPrevista };
  if (o.estado === "sem_jornada") return { situacao: "sem_jornada", atrasoMin: 0, entradaPrevista: null };
  if (!trabalho || entrada === null) return { situacao: "folga", atrasoMin: 0, entradaPrevista: null };

  let saida = horaParaMinutos(o.horario!.saida);
  if (saida <= entrada) saida += 24 * 60; // turno que passa da meia-noite
  if (o.agoraMin >= saida) return { situacao: "nao_veio", atrasoMin: 0, entradaPrevista };
  const atraso = o.agoraMin - entrada;
  if (atraso > o.toleranciaMin) return { situacao: "atrasado", atrasoMin: atraso, entradaPrevista };
  return { situacao: "a_chegar", atrasoMin: 0, entradaPrevista };
}

export type DiaPresenca = { data: string; esperados: number; presentes: number; faltas: number; afastados: number; incompletos: number };

/** Presença por dia, a partir do cálculo oficial (dias que já fecharam). */
export function presencaPorDia(dias: Pick<DiaApurado, "data" | "previsto_min" | "trabalhado_min" | "falta" | "situacao">[], datas: string[]): DiaPresenca[] {
  return datas.map((data) => {
    const r: DiaPresenca = { data, esperados: 0, presentes: 0, faltas: 0, afastados: 0, incompletos: 0 };
    for (const d of dias) {
      if (d.data !== data || d.previsto_min <= 0) continue;
      r.esperados++;
      if (d.falta === "injustificada") r.faltas++;
      else if (d.falta === "justificada" && d.trabalhado_min === 0) r.afastados++;
      else if (d.trabalhado_min > 0) r.presentes++;
      if (d.situacao === "incompleto") r.incompletos++;
    }
    return r;
  });
}

export type Destaque = { funcionarioId: string; minutos: number; dias: number };

/** Os 5 com mais extras, mais atrasos e mais faltas no mês (até ontem: o dia de hoje só entra quando fecha). */
export function destaquesDoMes(dias: (DiaApurado & { funcionario_id: string })[], hoje: string, limite = 5) {
  const porFunc = new Map<string, DiaApurado[]>();
  for (const d of dias) porFunc.set(d.funcionario_id, [...(porFunc.get(d.funcionario_id) ?? []), d]);
  const extras: Destaque[] = [];
  const atrasos: Destaque[] = [];
  const faltas: Destaque[] = [];
  for (const [id, lista] of porFunc) {
    const h = resumirHoras(lista, hoje);
    const diasExtra = lista.filter((d) => d.data < hoje && d.situacao !== "incompleto" && d.extra_min + d.extra_repouso_min > 0).length;
    if (h.extraMin + h.extraRepousoMin > 0) extras.push({ funcionarioId: id, minutos: h.extraMin + h.extraRepousoMin, dias: diasExtra });
    if (h.atrasoMin > 0) atrasos.push({ funcionarioId: id, minutos: h.atrasoMin, dias: h.diasComAtraso });
    if (h.faltas > 0) faltas.push({ funcionarioId: id, minutos: h.faltaMin, dias: h.faltas });
  }
  const ordenar = (l: Destaque[], chave: "minutos" | "dias") => l.sort((a, b) => b[chave] - a[chave] || b.minutos - a.minutos).slice(0, limite);
  return { extras: ordenar(extras, "minutos"), atrasos: ordenar(atrasos, "minutos"), faltas: ordenar(faltas, "dias") };
}

/** Limite legal de horas extras por dia (CLT art. 59): 2 horas. */
export const LIMITE_EXTRA_DIA_MIN = 120;
