/**
 * Regras do modo offline do tablet (funções puras, testadas em __tests__/offline-regras.test.ts).
 * Decisões do dono do produto (04/12/2026): nome + PIN + selfie. Sem bloqueio: avisos com 24 h e com 7 dias / 500 batidas.
 */
import type { TipoMarcacao } from "@/components/quiosque/tipos";

export const LIMITE_ITENS = 500;
export const LIMITE_DIAS = 7;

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

/**
 * Aviso de tempo sem internet. O tablet NUNCA bloqueia a batida (Portaria 671: o sistema não pode restringir
 * a marcação); só avisa, cada vez mais forte:
 *  - "atrasado": mais de 24 h sem enviar (o comprovante tem de chegar ao funcionário em até 48 h);
 *  - "urgente": 7 dias ou 500 batidas guardadas.
 * `desde`: a batida guardada mais antiga ou a última conexão com o servidor (a mais antiga das duas).
 */
export function avisoOffline(quantidade: number, desde: number | null, agora: number): { nivel: "ok" | "atrasado" | "urgente"; texto: string | null } {
  const horas = desde === null ? 0 : (agora - desde) / 3_600_000;
  if (quantidade >= LIMITE_ITENS || horas >= LIMITE_DIAS * 24)
    return { nivel: "urgente", texto: `Sem internet há ${Math.floor(horas / 24)} dias. As batidas continuam sendo guardadas, mas ligue a internet do tablet com urgência para enviá-las.` };
  if (horas >= 24) return { nivel: "atrasado", texto: "Sem internet há mais de 24 horas. Os comprovantes dos funcionários estão atrasados: ligue a internet do tablet." };
  return { nivel: "ok", texto: null };
}

/** Sugestão da próxima batida sem consultar o servidor: segue a ordem a partir da última guardada hoje. */
export function proximaOffline(ultimaHoje: TipoMarcacao | null): TipoMarcacao {
  const ordem: TipoMarcacao[] = ["entrada", "saida_almoco", "volta_almoco", "saida"];
  if (!ultimaHoje || ultimaHoje === "saida") return "entrada";
  return ordem[ordem.indexOf(ultimaHoje) + 1];
}
