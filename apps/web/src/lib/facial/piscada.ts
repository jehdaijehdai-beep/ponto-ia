/**
 * Prova de vida por piscada, comparando a abertura dos olhos com a da própria pessoa
 * (e não com um número fixo): cada rosto e cada câmera têm uma abertura "normal" diferente.
 *
 * No tablet a leitura é lenta (poucos quadros por segundo), então basta UM quadro com o olho
 * bem mais fechado que o normal, seguido de um quadro com o olho aberto de novo.
 */

/**
 * Olho "fechado": abertura abaixo desta fração da normal da pessoa. O modelo de pontos do rosto
 * quase nunca "fecha" o olho por inteiro (em testes, olho fechado mediu ~60% do aberto), e no tablet
 * lento o quadro costuma pegar o olho só meio fechado, por isso basta uma queda de 25%.
 */
export const FRACAO_FECHADO = 0.75;
/** Olho "aberto de novo": abertura acima desta fração da normal. */
export const FRACAO_ABERTO = 0.85;
/** Abaixo disto o olho está fechado de qualquer jeito. */
const FECHADO_ABSOLUTO = 0.12;
const MINIMO_AMOSTRAS = 3;

/** Abertura normal: o valor que fica acima de 80% das leituras (ignora as piscadas). */
export function aberturaNormal(amostras: number[]): number | null {
  if (amostras.length < MINIMO_AMOSTRAS) return null;
  const ordenadas = [...amostras].sort((a, b) => a - b);
  return ordenadas[Math.min(ordenadas.length - 1, Math.floor(ordenadas.length * 0.8))];
}

export type DetectorPiscada = {
  /**
   * Registra a abertura dos olhos de um quadro. Devolve true quando o olho fechou e abriu de novo.
   * `fechadoPelaBiblioteca`: a própria biblioteca viu os dois olhos fechados neste quadro (vale como fechado).
   */
  registrar(abertura: number, fechadoPelaBiblioteca?: boolean): boolean;
  /** Já houve um quadro de olho fechado (falta abrir). */
  readonly fechou: boolean;
};

export function criarDetectorPiscada(): DetectorPiscada {
  const amostras: number[] = [];
  let fechou = false;
  return {
    registrar(abertura, fechadoPelaBiblioteca = false) {
      if (!Number.isFinite(abertura) || abertura < 0) return false;
      const normal = aberturaNormal(amostras);
      amostras.push(abertura);
      if (amostras.length > 60) amostras.shift();
      if (normal === null || normal <= 0) return false;
      if (fechadoPelaBiblioteca || abertura < normal * FRACAO_FECHADO || abertura < FECHADO_ABSOLUTO) {
        fechou = true;
        return false;
      }
      return fechou && abertura >= normal * FRACAO_ABERTO;
    },
    get fechou() {
      return fechou;
    },
  };
}
