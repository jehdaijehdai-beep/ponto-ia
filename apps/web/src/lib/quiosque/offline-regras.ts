/**
 * Regras do modo offline do tablet (funções puras, testadas em __tests__/offline-regras.test.ts).
 * Decisões do dono do produto (04/12/2026): nome + PIN + selfie; até 7 dias e 500 batidas sem internet.
 */
import type { TipoMarcacao } from "@/components/quiosque/tipos";

export const LIMITE_ITENS = 500;
export const LIMITE_DIAS = 7;
const DIA_MS = 86_400_000;

/**
 * Base do relógio: a hora do servidor na última conexão e, no mesmo instante, o relógio que não volta
 * para trás (performance.now) e o relógio do aparelho (Date.now).
 */
export type BaseRelogio = { servidor: number; monotonico: number | null; dispositivo: number };

/**
 * Hora oficial de uma batida feita sem internet: a hora do servidor + o tempo que passou desde a última conexão.
 * Usa o relógio monotônico (não muda se alguém mexer no relógio do tablet). Se o app foi reaberto sem internet,
 * o monotônico zera: usa a diferença do relógio do aparelho e avisa ("dispositivo").
 * Nunca devolve uma hora anterior à última batida guardada (relógio não anda para trás).
 */
export function instanteOffline(base: BaseRelogio, agoraMonotonico: number, agoraDispositivo: number, ultimaGuardada = 0): { instante: number; fonte: "monotonico" | "dispositivo" } {
  const usarMonotonico = base.monotonico !== null && agoraMonotonico >= base.monotonico;
  const decorrido = usarMonotonico ? agoraMonotonico - base.monotonico! : agoraDispositivo - base.dispositivo;
  const instante = Math.max(base.servidor + Math.max(0, decorrido), ultimaGuardada + 1000);
  return { instante: Math.floor(instante / 1000) * 1000, fonte: usarMonotonico ? "monotonico" : "dispositivo" };
}

/** Ainda cabe mais uma batida sem internet? (até 500 batidas e até 7 dias desde a mais antiga) */
export function podeGuardar(quantidade: number, maisAntiga: number | null, agora: number): { ok: true } | { ok: false; motivo: string } {
  if (quantidade >= LIMITE_ITENS) return { ok: false, motivo: `O tablet já guardou ${LIMITE_ITENS} batidas sem internet. Ligue a internet para enviar antes de continuar.` };
  if (maisAntiga !== null && agora - maisAntiga >= LIMITE_DIAS * DIA_MS)
    return { ok: false, motivo: `O tablet está sem internet há ${LIMITE_DIAS} dias. Ligue a internet para enviar as batidas antes de continuar.` };
  return { ok: true };
}

/** Sugestão da próxima batida sem consultar o servidor: segue a ordem a partir da última guardada hoje. */
export function proximaOffline(ultimaHoje: TipoMarcacao | null): TipoMarcacao {
  const ordem: TipoMarcacao[] = ["entrada", "saida_almoco", "volta_almoco", "saida"];
  if (!ultimaHoje || ultimaHoje === "saida") return "entrada";
  return ordem[ordem.indexOf(ultimaHoje) + 1];
}
