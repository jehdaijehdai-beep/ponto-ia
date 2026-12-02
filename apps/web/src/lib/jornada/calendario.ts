/**
 * Calendário da apuração: feriados, atestados/abonos (tratamentos) e horário de
 * funcionamento da filial. Funções puras (testadas em __tests__/calendario.test.ts).
 */
import type { Tratamento } from "./apuracao";
import { horaParaMinutos, horaValida } from "./regras";

export type TipoTratamento = "atestado" | "declaracao" | "abono" | "licenca";
export type StatusTratamento = "pendente" | "aprovado" | "recusado" | "cancelado";

export const ROTULO_TRATAMENTO: Record<TipoTratamento, string> = {
  atestado: "Atestado médico",
  declaracao: "Declaração de comparecimento",
  abono: "Abono da empresa",
  licenca: "Licença legal",
};

export const AJUDA_TRATAMENTO: Record<TipoTratamento, string> = {
  atestado: "Afastamento por doença (dias inteiros ou horas).",
  declaracao: "Consulta, exame ou compromisso com horário (normalmente horas).",
  abono: "A empresa dispensa o funcionário sem desconto.",
  licenca: "Casamento, luto, nascimento de filho, doação de sangue, alistamento (CLT art. 473).",
};

export const ROTULO_STATUS: Record<StatusTratamento, string> = {
  pendente: "Aguardando aprovação",
  aprovado: "Aprovado",
  recusado: "Recusado",
  cancelado: "Cancelado",
};

export type TratamentoRegistro = {
  id: string;
  funcionario_id: string;
  tipo: TipoTratamento;
  data_inicio: string;
  data_fim: string;
  dia_inteiro: boolean;
  minutos: number | null;
  status: StatusTratamento;
};

/** Junta os tratamentos APROVADOS que cobrem o dia (dia inteiro vence; horas se somam). */
export function tratamentoDoDia(lista: TratamentoRegistro[], dia: string): (Tratamento & { rotulo: string }) | null {
  const doDia = lista.filter((t) => t.status === "aprovado" && t.data_inicio <= dia && dia <= t.data_fim);
  if (!doDia.length) return null;
  const inteiro = doDia.find((t) => t.dia_inteiro);
  const principal = inteiro ?? doDia[0];
  const tipo = principal.tipo === "declaracao" ? "abono" : principal.tipo;
  if (inteiro) return { tipo, diaInteiro: true, rotulo: ROTULO_TRATAMENTO[principal.tipo] };
  return { tipo, diaInteiro: false, minutos: doDia.reduce((s, t) => s + (t.minutos ?? 0), 0), rotulo: ROTULO_TRATAMENTO[principal.tipo] };
}

export type FeriadoRegistro = { data: string; descricao: string; tipo: "feriado" | "facultativo"; empresa_id: string | null; filial_id: string | null };

/** Feriados que valem para a filial (nacionais + da empresa toda + da filial). Facultativo nacional NÃO conta. */
export function feriadosDaFilial(lista: FeriadoRegistro[], filialId: string): Map<string, string> {
  const mapa = new Map<string, string>();
  for (const f of lista) {
    if (f.tipo !== "feriado") continue;
    if (f.filial_id && f.filial_id !== filialId) continue;
    if (!mapa.has(f.data) || f.empresa_id) mapa.set(f.data, f.descricao);
  }
  return mapa;
}

export type HorarioFuncionamento = ({ abre: string; fecha: string } | null)[] | null;

const hm = (m: number) => `${String(Math.floor((((m % 1440) + 1440) % 1440) / 60)).padStart(2, "0")}:${String(((m % 60) + 60) % 60).padStart(2, "0")}`;

/** Alertas de batidas com a filial fechada ou fora do horário de funcionamento. */
export function alertasFuncionamento(horario: HorarioFuncionamento, indiceDia: number, minutos: number[]): string[] {
  if (!horario || horario.length !== 7 || minutos.length === 0) return [];
  const dia = horario[indiceDia];
  if (!dia) return ["Batida em dia em que a filial está fechada (pelo horário de funcionamento)."];
  if (!horaValida(dia.abre) || !horaValida(dia.fecha)) return [];
  const abre = horaParaMinutos(dia.abre);
  let fecha = horaParaMinutos(dia.fecha);
  if (fecha <= abre) fecha += 1440;
  const fora = minutos.filter((m) => {
    const x = m < abre && m + 1440 <= fecha ? m + 1440 : m; // depois da meia-noite em filial que vira o dia
    return x < abre || x > fecha;
  });
  if (!fora.length) return [];
  return [`Batida às ${fora.map(hm).join(", ")} fora do horário de funcionamento da filial (${dia.abre}–${dia.fecha}).`];
}
