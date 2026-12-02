/**
 * Apuração diária: compara as batidas do dia com a jornada contratual.
 * Regras: tolerância 5 min/marcação e 10 min/dia (CLT art. 58 §1º; se passar, conta tudo — Súmula 366 TST),
 * intervalo (CLT art. 71), limite de 2h extras (art. 59), trabalho em dia de repouso pago em dobro salvo folga
 * compensatória na mesma semana (Portaria MTE 2.041/2026 art. 5º §6º), adicional noturno 22h–5h com hora
 * reduzida de 52min30s (CLT art. 73). Resultado para conferência; validar com o contador/convenção coletiva.
 */
import type { DiaJornada } from "./jornada";
import { minutosDoDia } from "./jornada";
import { horaParaMinutos, horaValida } from "./regras";

export type TipoMarcacao = "entrada" | "saida_almoco" | "volta_almoco" | "saida";
/** minutos desde 00:00 (hora local da filial), em ORDEM CRONOLÓGICA. Depois da meia-noite pode vir menor (o motor ajusta). */
export type MarcacaoDia = { tipo: TipoMarcacao; minutos: number };

/** Torna a sequência crescente somando 24h a cada "volta" da meia-noite (turno noturno). */
function linhaDoTempo(minutos: number[]): number[] {
  const saida: number[] = [];
  let soma = 0;
  minutos.forEach((m, i) => {
    if (i > 0 && m + soma < saida[i - 1]) soma += 1440;
    saida.push(m + soma);
  });
  return saida;
}

/** "compensacao" = folga do banco de horas: não é falta/atraso, mas as horas saem do saldo. */
export type Tratamento = { tipo: "atestado" | "abono" | "licenca" | "compensacao"; diaInteiro: boolean; minutos?: number };

export type ApuracaoDia = {
  previstoMin: number;
  trabalhadoMin: number;
  saldoMin: number; // positivo = extra/crédito; negativo = devido/débito
  extraMin: number; // extra em dia normal (50% ou % da convenção)
  extraRepousoMin: number; // trabalho em repouso/feriado (dobro)
  atrasoMin: number;
  devidoMin: number;
  abonadoMin: number;
  compensadoMin: number; // horas da folga do banco (saem do saldo)
  noturnoMin: number; // horas noturnas já reduzidas (52min30s)
  intervaloMin: number | null;
  falta: "nao" | "justificada" | "injustificada";
  situacao: "normal" | "repouso" | "falta" | "em_andamento" | "futuro" | "incompleto";
  toleranciaAplicada: boolean;
  alertas: string[];
};

export type OpcoesApuracao = {
  jornadaDia: DiaJornada; // null = dia de repouso/folga
  marcacoes: MarcacaoDia[];
  ehFeriado?: boolean;
  tratamento?: Tratamento | null;
  toleranciaMarcacaoMin?: number;
  toleranciaDiaMin?: number;
  /** "passado" (dia encerrado), "hoje" (em andamento) ou "futuro". */
  momento?: "passado" | "hoje" | "futuro";
};

const NOTURNO_INICIO = 22 * 60;
const NOTURNO_FIM = 5 * 60;

/** Minutos de relógio entre a e b que caem no horário noturno (22h–5h). b pode passar de 1440. */
function minutosNoturnos(a: number, b: number): number {
  let total = 0;
  for (let t = a; t < b; t++) {
    const m = ((t % 1440) + 1440) % 1440;
    if (m >= NOTURNO_INICIO || m < NOTURNO_FIM) total++;
  }
  return total;
}

export function apurarDia(o: OpcoesApuracao): ApuracaoDia {
  const tolMarc = o.toleranciaMarcacaoMin ?? 5;
  const tolDia = o.toleranciaDiaMin ?? 10;
  const momento = o.momento ?? "passado";
  const alertas: string[] = [];
  // Mantém a ordem cronológica recebida e trata a virada da meia-noite.
  const tempos = linhaDoTempo(o.marcacoes.map((m) => m.minutos));
  const marc = o.marcacoes.map((m, i) => ({ ...m, minutos: tempos[i] }));
  const repouso = !o.jornadaDia || !!o.ehFeriado;
  const previsto = repouso ? 0 : minutosDoDia(o.jornadaDia);

  const r: ApuracaoDia = {
    previstoMin: previsto,
    trabalhadoMin: 0,
    saldoMin: 0,
    extraMin: 0,
    extraRepousoMin: 0,
    atrasoMin: 0,
    devidoMin: 0,
    abonadoMin: 0,
    compensadoMin: 0,
    noturnoMin: 0,
    intervaloMin: null,
    falta: "nao",
    situacao: repouso ? "repouso" : "normal",
    toleranciaAplicada: false,
    alertas,
  };

  if (momento === "futuro") return { ...r, situacao: "futuro" };

  // Trabalhado: pares (1ª–2ª, 3ª–4ª...). Saída antes da entrada = virada de dia.
  let noturnoRelogio = 0;
  for (let i = 0; i + 1 < marc.length; i += 2) {
    const a = marc[i].minutos;
    const b = marc[i + 1].minutos;
    r.trabalhadoMin += b - a;
    noturnoRelogio += minutosNoturnos(a, b);
  }
  r.noturnoMin = Math.round((noturnoRelogio * 60) / 52.5);
  if (marc.length >= 4) r.intervaloMin = marc[2].minutos - marc[1].minutos;

  const impar = marc.length % 2 === 1;

  // Sem nenhuma batida
  if (marc.length === 0) {
    if (repouso) return r;
    if (momento === "hoje") return { ...r, situacao: "em_andamento" };
    if (o.tratamento?.diaInteiro && o.tratamento.tipo === "compensacao")
      return { ...r, falta: "justificada", situacao: "falta", compensadoMin: previsto, devidoMin: previsto, saldoMin: -previsto };
    if (o.tratamento?.diaInteiro) return { ...r, falta: "justificada", situacao: "falta", abonadoMin: previsto };
    alertas.push("Falta sem justificativa: nenhuma batida no dia.");
    return { ...r, falta: "injustificada", situacao: "falta", devidoMin: previsto, saldoMin: -previsto };
  }

  if (impar) {
    if (momento === "hoje") return { ...r, situacao: "em_andamento" };
    alertas.push("Marcação faltando (número ímpar de batidas). Inclua a batida esquecida para calcular o dia.");
    return { ...r, situacao: "incompleto" };
  }

  // Trabalho em repouso ou feriado
  if (repouso) {
    r.extraRepousoMin = r.trabalhadoMin;
    r.saldoMin = r.trabalhadoMin;
    alertas.push(
      `Trabalho em ${o.ehFeriado ? "feriado" : "dia de repouso"}: pago em dobro, salvo folga compensatória na mesma semana (Portaria 2.041 art. 5º §6º).`,
    );
    return r;
  }

  // Dia normal: tolerância
  const j = o.jornadaDia!;
  const esperados = linhaDoTempo([j.entrada, j.saida_intervalo, j.volta_intervalo, j.saida].filter((h): h is string => horaValida(h)).map(horaParaMinutos));
  let saldo = r.trabalhadoMin - previsto;
  if (marc.length === esperados.length) {
    const desvios = marc.map((m, i) => Math.abs(m.minutos - esperados[i]));
    if (desvios.every((d) => d <= tolMarc) && desvios.reduce((a, b) => a + b, 0) <= tolDia) {
      saldo = 0;
      r.toleranciaAplicada = true;
    }
  } else {
    alertas.push(`Quantidade de batidas (${marc.length}) diferente da jornada (${esperados.length}): tolerância não aplicada.`);
  }

  if (!r.toleranciaAplicada) {
    r.atrasoMin = Math.max(0, marc[0].minutos - esperados[0]);
  }

  // Atestado/abono cobre as horas devidas: dia inteiro cobre tudo; parcial (ex.: consulta de 2h) até o limite.
  if (saldo < 0 && o.tratamento && (o.tratamento.diaInteiro || o.tratamento.minutos)) {
    const cobre = o.tratamento.diaInteiro ? -saldo : Math.min(o.tratamento.minutos ?? 0, -saldo);
    if (o.tratamento.tipo === "compensacao") r.compensadoMin = cobre; // sai do banco, mas não é atraso
    else {
      r.abonadoMin = cobre;
      saldo += cobre;
    }
    r.atrasoMin = Math.max(0, r.atrasoMin - cobre); // atraso justificado não conta como atraso
  }

  r.saldoMin = saldo;
  if (saldo > 0) r.extraMin = saldo;
  if (saldo < 0) r.devidoMin = -saldo;

  // Alertas legais
  if (r.extraMin > 120) alertas.push(`Hora extra acima do limite de 2h no dia (${Math.floor(r.extraMin / 60)}h${String(r.extraMin % 60).padStart(2, "0")}) — CLT art. 59.`);
  if (r.trabalhadoMin > 600) alertas.push("Mais de 10h trabalhadas no dia.");
  if (r.trabalhadoMin > 360) {
    if (r.intervaloMin === null) alertas.push("Mais de 6h sem intervalo registrado (mínimo 1h — CLT art. 71).");
    else if (r.intervaloMin < 60) alertas.push(`Intervalo de ${r.intervaloMin} min, menor que 1h (CLT art. 71).`);
    else if (r.intervaloMin > 120) alertas.push(`Intervalo de ${r.intervaloMin} min, maior que 2h (CLT art. 71).`);
  } else if (r.trabalhadoMin > 240 && r.intervaloMin !== null && r.intervaloMin < 15) {
    alertas.push(`Intervalo de ${r.intervaloMin} min, menor que 15 min (CLT art. 71 §1º).`);
  }
  return r;
}

export type TotaisPeriodo = {
  previstoMin: number;
  trabalhadoMin: number;
  saldoMin: number;
  extraMin: number;
  extraRepousoMin: number;
  devidoMin: number;
  atrasos: number;
  atrasoMin: number;
  faltasJustificadas: number;
  faltasInjustificadas: number;
  diasIncompletos: number;
  noturnoMin: number;
};

export function totalizar(dias: ApuracaoDia[]): TotaisPeriodo {
  return dias.reduce<TotaisPeriodo>(
    (t, d) => ({
      previstoMin: t.previstoMin + d.previstoMin,
      trabalhadoMin: t.trabalhadoMin + d.trabalhadoMin,
      saldoMin: t.saldoMin + d.saldoMin,
      extraMin: t.extraMin + d.extraMin,
      extraRepousoMin: t.extraRepousoMin + d.extraRepousoMin,
      devidoMin: t.devidoMin + d.devidoMin,
      atrasos: t.atrasos + (d.atrasoMin > 0 ? 1 : 0),
      atrasoMin: t.atrasoMin + d.atrasoMin,
      faltasJustificadas: t.faltasJustificadas + (d.falta === "justificada" ? 1 : 0),
      faltasInjustificadas: t.faltasInjustificadas + (d.falta === "injustificada" ? 1 : 0),
      diasIncompletos: t.diasIncompletos + (d.situacao === "incompleto" ? 1 : 0),
      noturnoMin: t.noturnoMin + d.noturnoMin,
    }),
    { previstoMin: 0, trabalhadoMin: 0, saldoMin: 0, extraMin: 0, extraRepousoMin: 0, devidoMin: 0, atrasos: 0, atrasoMin: 0, faltasJustificadas: 0, faltasInjustificadas: 0, diasIncompletos: 0, noturnoMin: 0 },
  );
}
