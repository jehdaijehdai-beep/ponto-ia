/**
 * Textos das mensagens de WhatsApp (formato "cartão" do Módulo G: emojis e *negrito* do WhatsApp).
 * Nunca levam CPF, foto ou dado de saúde (LGPD); o comprovante vai por link.
 * Funções puras, testadas em __tests__/cartao.test.ts.
 */
export type TipoBatida = "entrada" | "saida_almoco" | "volta_almoco" | "saida";
const ROTULO: Record<TipoBatida, string> = { entrada: "ENTRADA", saida_almoco: "SAÍDA PARA O ALMOÇO", volta_almoco: "VOLTA DO ALMOÇO", saida: "SAÍDA" };
const DIAS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];

const dow = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
export const diaExtenso = (d: string, ano = false) => {
  const n = DIAS[dow(d)];
  return `${n.charAt(0).toUpperCase()}${n.slice(1)}, ${ddmm(d)}${ano ? `/${d.slice(0, 4)}` : ""}`;
};
export function horas(min: number, sinal = false) {
  const m = Math.abs(Math.round(min));
  const t = `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`;
  return min < 0 ? `-${t}` : sinal && min > 0 ? `+${t}` : t;
}

export type DadosCartao = {
  nome: string;
  data: string; // AAAA-MM-DD (fuso da filial)
  hora: string; // HH:MM
  tipo: TipoBatida;
  filial: string;
  dispositivo?: string | null;
  nsr: number;
  linkComprovante: string;
  folgaHoje?: boolean;
  proximaFolga?: string | null;
  bancoMin?: number | null;
  resumoDia?: { trabalhadoMin: number; saldoMin: number } | null;
};

/** Cartão enviado ao funcionário a cada batida. */
export function cartaoBatida(d: DadosCartao): string {
  const linhas = [
    "✅ *Ponto registrado*",
    `👤 ${d.nome}`,
    `📅 ${diaExtenso(d.data, true)}`,
    `🕗 *${ROTULO[d.tipo]}* às ${d.hora}`,
    `📍 ${d.filial}${d.dispositivo ? ` · ${d.dispositivo}` : ""}`,
    `🔢 NSR ${String(d.nsr).padStart(6, "0")}`,
  ];
  if (d.folgaHoje) linhas.push("", "⚠️ Hoje é sua folga: este registro conta como hora extra (ou banco de horas).");
  if (d.tipo === "saida" && d.resumoDia)
    linhas.push("", `📊 *Resumo do dia:* ${horas(d.resumoDia.trabalhadoMin)} trabalhadas · ${d.resumoDia.saldoMin === 0 ? "dentro da jornada" : `saldo ${horas(d.resumoDia.saldoMin, true)}`}`);
  const extras = [];
  if (d.proximaFolga) extras.push(`🏖️ Próxima folga: *${diaExtenso(d.proximaFolga).toLowerCase()}*`);
  if (d.bancoMin !== null && d.bancoMin !== undefined) extras.push(`⏱️ Banco de horas: *${horas(d.bancoMin, true)}*`);
  if (extras.length) linhas.push("", ...extras);
  linhas.push(`📄 Comprovante: ${d.linkComprovante}`);
  return linhas.join("\n");
}

/** Linha curta para o dono que pediu para receber cada batida. */
export function linhaBatidaDono(d: { nome: string; tipo: TipoBatida; hora: string; filial: string }): string {
  return `🕗 *${d.nome}* — ${ROTULO[d.tipo]} às ${d.hora} · ${d.filial}`;
}

/** Alerta ao dono: alguém bateu ponto em dia de folga (ou feriado). */
export function alertaBatidaEmFolga(d: { nome: string; data: string; hora: string; filial: string; feriado?: string | null }): string {
  return [
    "⚠️ *Batida em dia de folga*",
    `👤 ${d.nome}`,
    `📅 ${diaExtenso(d.data)}${d.feriado ? ` (feriado: ${d.feriado})` : ""} às ${d.hora}`,
    `📍 ${d.filial}`,
    "Se não houver folga compensatória na mesma semana, o dia conta em dobro.",
  ].join("\n");
}

/** Alerta ao dono: 30 min para o limite de 2h extras. */
export function alertaLimiteExtra(d: { nome: string; horaLimite: string; filial: string }): string {
  return ["⏰ *Atenção: limite de hora extra*", `👤 ${d.nome} chega ao limite de 2h extras às *${d.horaLimite}*`, `📍 ${d.filial}`].join("\n");
}

/** Horário de silêncio (hora local HH:MM; pode atravessar a meia-noite). */
export function emSilencio(agora: string, inicio: string | null, fim: string | null): boolean {
  if (!inicio || !fim) return false;
  const a = agora.slice(0, 5);
  const i = inicio.slice(0, 5);
  const f = fim.slice(0, 5);
  return i <= f ? a >= i && a < f : a >= i || a < f;
}
