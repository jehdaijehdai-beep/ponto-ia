// Jornada contratual: formato, carga e modelos prontos (compartilhado entre servidor e navegador).
import { horaParaMinutos, horaValida } from "./regras";

export type DiaJornada = { entrada: string; saida_intervalo?: string | null; volta_intervalo?: string | null; saida: string } | null;
export type Dias = DiaJornada[]; // 7 posições: seg..dom

export type TipoJornada = "5x2" | "compensatoria_cct" | "12x36" | "turno_revezamento" | "parcial" | "sem_controle" | "personalizada";

export type JornadaRegistro = {
  id: string;
  funcionario_id: string;
  vigente_desde: string;
  tipo: TipoJornada;
  dias: Dias;
  carga_semanal_min: number;
  observacao: string | null;
  criado_em: string;
};

export const NOMES_DIAS = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"] as const;

export const ROTULO_TIPO: Record<TipoJornada, string> = {
  "5x2": "5x2 (2 folgas na semana)",
  compensatoria_cct: "Regime compensatório (convenção coletiva)",
  "12x36": "12x36",
  turno_revezamento: "Turno de revezamento (6h)",
  parcial: "Tempo parcial",
  sem_controle: "Sem controle de jornada (alta renda)",
  personalizada: "Personalizada",
};

/**
 * Minutos de trabalho de um dia (desconta o intervalo; aceita jornada que passa da meia-noite).
 * Campos vazios ou incompletos contam 0 — nunca lança erro (o formulário continua funcionando).
 */
export function minutosDoDia(d: DiaJornada): number {
  if (!d || !horaValida(d.entrada) || !horaValida(d.saida)) return 0;
  const e = horaParaMinutos(d.entrada);
  let s = horaParaMinutos(d.saida);
  if (s <= e) s += 1440;
  let intervalo = 0;
  if (horaValida(d.saida_intervalo) && horaValida(d.volta_intervalo)) {
    let si = horaParaMinutos(d.saida_intervalo);
    let vi = horaParaMinutos(d.volta_intervalo);
    if (si < e) si += 1440;
    if (vi < si) vi += 1440;
    intervalo = vi - si;
  }
  return s - e - intervalo;
}

export const minutosPorDia = (dias: Dias) => dias.map(minutosDoDia);

/**
 * Arruma o jeito comum de preencher um dia SEM intervalo:
 *  - entrada 08:00, "saída intervalo" 14:30 e o resto vazio ou 00:00 → entrada 08:00, saída 14:30;
 *  - saída e volta do intervalo iguais (ex.: 00:00 e 00:00) → sem intervalo.
 * Campos vazios viram null. Não mexe em dias já preenchidos do jeito certo.
 */
export function normalizarDia(d: DiaJornada): DiaJornada {
  if (!d) return null;
  const vazio = (h: string | null | undefined) => !h || h === "00:00";
  let si = d.saida_intervalo || null;
  let vi = d.volta_intervalo || null;
  let saida = d.saida || "";
  if (si && vazio(vi) && vazio(saida) && si !== d.entrada) {
    saida = si;
    si = null;
    vi = null;
  }
  if (si && vi && si === vi) {
    si = null;
    vi = null;
  }
  return { entrada: d.entrada, saida_intervalo: si, volta_intervalo: vi, saida };
}
export const normalizarDias = (dias: Dias): Dias => dias.map(normalizarDia);

/**
 * Problemas de preenchimento (para avisar antes de salvar). Lista vazia = ok.
 * Mesmas regras do banco (private.jornada_dias_validos): o que passa aqui, o banco aceita.
 */
export function problemasDeHorario(dias: Dias): string[] {
  const nomes = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];
  const problemas: string[] = [];
  dias.forEach((d, i) => {
    if (!d) return;
    if (!horaValida(d.entrada) || !horaValida(d.saida)) return void problemas.push(`Preencha a entrada e a saída de ${nomes[i]}.`);
    const temSi = horaValida(d.saida_intervalo);
    const temVi = horaValida(d.volta_intervalo);
    if (temSi !== temVi) return void problemas.push(`Preencha a saída e a volta do intervalo de ${nomes[i]} (ou deixe as duas em branco).`);
    if (!temSi) return;
    const e = horaParaMinutos(d.entrada);
    let s = horaParaMinutos(d.saida);
    if (s <= e) s += 1440; // passa da meia-noite
    let si = horaParaMinutos(d.saida_intervalo!);
    let vi = horaParaMinutos(d.volta_intervalo!);
    if (si < e) si += 1440;
    if (vi < si) vi += 1440;
    if (!(e < si && si < vi && vi < s))
      problemas.push(`O intervalo de ${nomes[i]} precisa ficar entre a entrada e a saída. Dia sem intervalo: deixe o intervalo em branco.`);
  });
  return problemas;
}
export const cargaSemanal = (dias: Dias) => minutosPorDia(dias).reduce((a, b) => a + b, 0);

const dia = (entrada: string, si: string | null, vi: string | null, saida: string): DiaJornada => ({ entrada, saida_intervalo: si, volta_intervalo: vi, saida });

export const MODELOS: { id: string; nome: string; descricao: string; tipo: TipoJornada; dias: Dias }[] = [
  {
    id: "5x2-8h",
    nome: "5x2 · 8h por dia (40h)",
    descricao: "Seg a sex 08:00–12:00 / 13:00–17:00. Sábado e domingo de folga. Vale nas duas fases da EC 141.",
    tipo: "5x2",
    dias: [...Array(5).fill(dia("08:00", "12:00", "13:00", "17:00")), null, null],
  },
  {
    id: "5x2-8h24",
    nome: "5x2 · 8h24 por dia (42h)",
    descricao: "Seg a sex 08:00–12:00 / 13:00–17:24. Só até 15/12/2027 e com convenção/acordo coletivo (EC art. 7º).",
    tipo: "5x2",
    dias: [...Array(5).fill(dia("08:00", "12:00", "13:00", "17:24")), null, null],
  },
  {
    id: "5x2-ter-sab",
    nome: "5x2 · terça a sábado (40h)",
    descricao: "Comércio: ter a sáb 08:00–12:00 / 13:00–17:00. Folga domingo e segunda.",
    tipo: "5x2",
    dias: [null, ...Array(5).fill(dia("08:00", "12:00", "13:00", "17:00")), null],
  },
  {
    id: "6x1-44h",
    nome: "6x1 · 44h (regra antiga)",
    descricao: "Seg a sex 8h + sáb 4h. Válida só até 15/12/2026 — depois, só com regime compensatório em convenção coletiva.",
    tipo: "personalizada",
    dias: [...Array(5).fill(dia("08:00", "12:00", "13:00", "17:00")), dia("08:00", null, null, "12:00"), null],
  },
];

/** Jornada vigente numa data: a de maior vigente_desde ≤ data (empate: a mais recente). */
export function jornadaVigente(jornadas: JornadaRegistro[], data: string): JornadaRegistro | null {
  return (
    jornadas
      .filter((j) => j.vigente_desde <= data)
      .sort((a, b) => (a.vigente_desde === b.vigente_desde ? b.criado_em.localeCompare(a.criado_em) : b.vigente_desde.localeCompare(a.vigente_desde)))[0] ?? null
  );
}
