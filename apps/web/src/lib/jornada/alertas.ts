/**
 * Leitura dos alertas gravados pelo cálculo do dia (apuracao_diaria.alertas).
 * O texto vem do banco; aqui ele vira algo que o dono da empresa entende.
 */

const QUANTIDADE = /^Quantidade de batidas \((\d+)\) diferente da jornada \((\d+)\)/;

/**
 * Dia com MENOS batidas do que a jornada pede, mas em número par (ex.: 2 de 4).
 * O cálculo trata como se a pessoa tivesse ido embora (ex.: saiu no almoço e não voltou),
 * então pode ser uma batida esquecida que vira débito sem ninguém perceber.
 */
export function batidasAMenos(alertas: readonly string[] | null | undefined): { feitas: number; esperadas: number } | null {
  for (const a of alertas ?? []) {
    const m = QUANTIDADE.exec(a);
    if (m) {
      const feitas = Number(m[1]);
      const esperadas = Number(m[2]);
      if (feitas > 0 && feitas < esperadas) return { feitas, esperadas };
    }
  }
  return null;
}

/** Texto do alerta para mostrar na tela. */
export function textoAlerta(a: string): string {
  const m = QUANTIDADE.exec(a);
  if (!m) return a;
  const feitas = Number(m[1]);
  const esperadas = Number(m[2]);
  if (feitas > 0 && feitas < esperadas) {
    return `Só ${feitas} de ${esperadas} batidas: confira se o funcionário esqueceu de bater. Se esqueceu, use “Corrigir” e inclua a batida; se saiu mais cedo mesmo, o débito já está na conta. Tolerância não aplicada.`;
  }
  return `${feitas} batidas, mais do que as ${esperadas} da jornada: confira se houve saída extra no dia. Tolerância não aplicada.`;
}
