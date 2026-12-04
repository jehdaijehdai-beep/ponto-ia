/**
 * Tratamento de batidas (Portaria MTE 671/2021): a batida original nunca muda; o ajuste é um registro à parte.
 *  - incluir: batida esquecida (aparece marcada como "incluída");
 *  - desconsiderar: batida errada (continua no registro, mas não conta).
 * Funções puras (sem servidor), testadas em __tests__/ajustes.test.ts.
 */
import type { TipoMarcacao } from "@/components/quiosque/tipos";

export type StatusAjuste = "pendente" | "aprovado" | "recusado" | "cancelado";

export type Ajuste = {
  id: string;
  funcionario_id: string;
  tipo: "incluir" | "desconsiderar";
  dia: string;
  data_hora: string | null;
  fuso: string | null;
  tipo_marcacao: TipoMarcacao | null;
  marcacao_id: string | null;
  marcacao_data_hora: string | null;
  marcacao_fuso: string | null;
  marcacao_tipo: TipoMarcacao | null;
  motivo: string;
  origem: "painel" | "funcionario";
  status: StatusAjuste;
  comentario_decisao: string | null;
  criado_em: string;
};

export const COLUNAS_AJUSTE =
  "id, funcionario_id, tipo, dia, data_hora, fuso, tipo_marcacao, marcacao_id, marcacao_data_hora, marcacao_fuso, marcacao_tipo, motivo, origem, status, comentario_decisao, criado_em";

export const ROTULO_STATUS_AJUSTE: Record<StatusAjuste, string> = {
  pendente: "Aguardando aprovação",
  aprovado: "Aprovada",
  recusado: "Recusada",
  cancelado: "Cancelada",
};

/** Deslocamento (ms) do fuso em relação ao UTC num instante. */
function deslocamento(instante: number, fuso: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: fuso, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(instante))
      .map((x) => [x.type, x.value]),
  );
  return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second)) - instante;
}

/** "2026-12-03" + "13:05" no fuso da filial → instante em ISO (UTC). */
export function instanteNoFuso(dia: string, hora: string, fuso: string): string {
  const [a, m, d] = dia.split("-").map(Number);
  const [h, mi] = hora.split(":").map(Number);
  const local = Date.UTC(a, m - 1, d, h, mi);
  let utc = local - deslocamento(local, fuso);
  utc = local - deslocamento(utc, fuso); // segunda passada para dias de mudança de horário
  return new Date(utc).toISOString();
}

/** Batidas que valem no dia: originais menos as desconsideradas (aprovadas) + incluídas (aprovadas). */
export function batidasEfetivas<B extends { id: string; tipo: TipoMarcacao; data_hora: string; fuso: string }>(
  originais: B[],
  ajustes: Ajuste[],
): { tipo: TipoMarcacao; data_hora: string; fuso: string; incluida: boolean }[] {
  const fora = new Set(ajustes.filter((a) => a.tipo === "desconsiderar" && a.status === "aprovado").map((a) => a.marcacao_id));
  return [
    ...originais.filter((b) => !fora.has(b.id)).map((b) => ({ tipo: b.tipo, data_hora: b.data_hora, fuso: b.fuso, incluida: false })),
    ...ajustes
      .filter((a) => a.tipo === "incluir" && a.status === "aprovado" && a.data_hora && a.fuso && a.tipo_marcacao)
      .map((a) => ({ tipo: a.tipo_marcacao!, data_hora: a.data_hora!, fuso: a.fuso!, incluida: true })),
  ].sort((x, y) => x.data_hora.localeCompare(y.data_hora));
}
