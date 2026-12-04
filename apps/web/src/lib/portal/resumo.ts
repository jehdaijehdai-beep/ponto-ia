import { tratamentoDoDia, type TratamentoRegistro } from "../jornada/calendario";
import { diasNoMes, estadoDoDia } from "../jornada/escala";
import type { JornadaRegistro } from "../jornada/jornada";

/**
 * Portal do funcionário (Módulo H): monta o que o funcionário vê a partir do que a
 * função meu_ponto() devolve (só os dados dele). Sem acesso a servidor: testável.
 */

const diaNoFuso = (data: string, fuso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: fuso }).format(new Date(data));
const horaNoFuso = (data: string, fuso: string) =>
  new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: fuso }).format(new Date(data));
export function somarDias(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export type TipoBatida = "entrada" | "saida_almoco" | "volta_almoco" | "saida";

export type MeuPonto = {
  funcionario: { id: string; nome: string; cargo: string | null; cpf_mascarado: string; empresa: string; slug: string | null; filial: string; fuso: string };
  marcacoes: { data_hora: string; tipo: TipoBatida; fuso: string; nsr: number; hash: string }[];
  apuracao: {
    data: string; previsto_min: number; trabalhado_min: number; saldo_min: number; extra_min: number; atraso_min: number;
    abonado_min: number; falta: "nao" | "justificada" | "injustificada"; situacao: "normal" | "repouso" | "falta" | "incompleto"; feriado: boolean;
  }[];
  jornadas: JornadaRegistro[];
  folgas_escala: string[];
  feriados: { data: string; descricao: string }[];
  tratamentos: TratamentoRegistro[];
  banco: { saldo_min: number; a_vencer_30d_min: number };
};

export const ROTULO_BATIDA: Record<TipoBatida, string> = {
  entrada: "Entrada",
  saida_almoco: "Saída para o almoço",
  volta_almoco: "Volta do almoço",
  saida: "Saída",
};

export type BatidaDoDia = { hora: string; tipo: TipoBatida; nsr: number; hash: string };

export type Marcador = { texto: string; tom: "neutro" | "folga" | "alerta" | "erro" | "ok" };

export type LinhaDia = {
  data: string;
  batidas: BatidaDoDia[];
  trabalhadoMin: number | null;
  saldoMin: number | null;
  marcador: Marcador | null;
};

/** Batidas agrupadas pelo dia (no fuso de cada batida). */
export function batidasPorDia(marcacoes: MeuPonto["marcacoes"]): Map<string, BatidaDoDia[]> {
  const mapa = new Map<string, BatidaDoDia[]>();
  for (const m of marcacoes) {
    const dia = diaNoFuso(m.data_hora, m.fuso);
    const lista = mapa.get(dia) ?? [];
    lista.push({ hora: horaNoFuso(m.data_hora, m.fuso), tipo: m.tipo, nsr: m.nsr, hash: m.hash });
    mapa.set(dia, lista);
  }
  return mapa;
}

/** Folga, feriado ou dia de trabalho (a mesma regra do painel). */
export function tipoDoDia(d: Pick<MeuPonto, "jornadas" | "folgas_escala" | "feriados">, data: string): { folga: boolean; rotulo: string | null } {
  const feriado = d.feriados.find((f) => f.data === data);
  if (feriado) return { folga: true, rotulo: feriado.descricao };
  const estado = estadoDoDia(d.jornadas, new Set(d.folgas_escala), data);
  if (estado === "folga_escala") return { folga: true, rotulo: "Folga da escala" };
  if (estado === "folga_fixa") return { folga: true, rotulo: "Folga" };
  return { folga: false, rotulo: null };
}

/** Próximas folgas a partir de amanhã (folga fixa, da escala ou feriado). */
export function proximasFolgas(d: MeuPonto, hoje: string, ate: string, limite = 5): { data: string; rotulo: string }[] {
  const lista: { data: string; rotulo: string }[] = [];
  if (!d.jornadas.length) return lista;
  for (let dia = somarDias(hoje, 1); dia <= ate && lista.length < limite; dia = somarDias(dia, 1)) {
    const t = tipoDoDia(d, dia);
    if (t.folga && t.rotulo) lista.push({ data: dia, rotulo: t.rotulo });
  }
  return lista;
}

function marcadorDoDia(d: MeuPonto, data: string, hoje: string, batidas: BatidaDoDia[], ap: MeuPonto["apuracao"][number] | undefined): Marcador | null {
  const trat = tratamentoDoDia(d.tratamentos, data);
  if (trat) return { texto: trat.rotulo, tom: "ok" };
  const tipo = tipoDoDia(d, data);
  if (tipo.folga) return { texto: batidas.length ? `${tipo.rotulo} (trabalhou)` : (tipo.rotulo ?? "Folga"), tom: "folga" };
  if (data >= hoje || !ap) return null;
  if (ap.situacao === "falta") return { texto: ap.falta === "justificada" ? "Falta justificada" : "Falta", tom: ap.falta === "justificada" ? "neutro" : "erro" };
  if (ap.situacao === "incompleto") return { texto: "Batida faltando", tom: "alerta" };
  if (ap.atraso_min > 0) return { texto: "Atraso", tom: "alerta" };
  return null;
}

/** Uma linha por dia do mês, com as batidas, as horas e o que aconteceu no dia. */
export function diasDoMes(d: MeuPonto, ano: number, mes: number, hoje: string): LinhaDia[] {
  const porDia = batidasPorDia(d.marcacoes);
  const apuracao = new Map(d.apuracao.map((a) => [a.data, a]));
  const linhas: LinhaDia[] = [];
  for (let i = 1; i <= diasNoMes(ano, mes); i++) {
    const data = `${ano}-${String(mes).padStart(2, "0")}-${String(i).padStart(2, "0")}`;
    const batidas = porDia.get(data) ?? [];
    const ap = data < hoje ? apuracao.get(data) : undefined; // o dia de hoje ainda está em andamento
    linhas.push({
      data,
      batidas,
      trabalhadoMin: ap ? ap.trabalhado_min : null,
      saldoMin: ap ? ap.saldo_min : null,
      marcador: marcadorDoDia(d, data, hoje, batidas, ap),
    });
  }
  return linhas;
}

export type TotaisMes = { trabalhadoMin: number; saldoMin: number; extraMin: number; atrasoMin: number; faltas: number };

/** Totais do mês até ontem (dias já apurados). */
export function totaisDoMes(d: MeuPonto, hoje: string): TotaisMes {
  const t: TotaisMes = { trabalhadoMin: 0, saldoMin: 0, extraMin: 0, atrasoMin: 0, faltas: 0 };
  for (const a of d.apuracao) {
    if (a.data >= hoje) continue;
    t.trabalhadoMin += a.trabalhado_min;
    t.saldoMin += a.saldo_min;
    t.extraMin += a.extra_min;
    t.atrasoMin += a.atraso_min;
    if (a.situacao === "falta" && a.falta === "injustificada") t.faltas++;
  }
  return t;
}

/** "+2h15" / "−0h40" / "0h00" (saldo sempre com sinal). */
export function formatarSaldo(min: number): string {
  const m = Math.abs(Math.round(min));
  const texto = `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`;
  return min > 0 ? `+${texto}` : min < 0 ? `−${texto}` : texto;
}
