/** Rótulos dos lançamentos do banco de horas (extrato). */
export const ROTULO_LANCAMENTO: Record<string, string> = {
  credito: "Crédito",
  debito: "Débito",
  recalculo: "Recálculo",
  ajuste: "Ajuste",
  compensacao: "Folga do banco",
  pagamento: "Pagamento na folha",
  vencimento: "Vencimento (pagar como extra)",
};

type LancamentoExtrato = { id: number; data: string; minutos: number; tipo: string; origem: string; regime: string; motivo: string | null };
const DO_CALCULO = new Set(["credito", "debito", "recalculo"]);

/**
 * Extrato para ler: os lançamentos automáticos do cálculo do mesmo dia (crédito, débito e recálculos
 * de batida corrigida ou que chegou depois) viram uma linha só com o resultado do dia.
 * Dia que ficou zerado some. Lançamentos manuais, folgas, pagamentos e vencimentos continuam separados.
 * O banco guarda tudo (somente inserção); isto muda só a forma de mostrar.
 */
export function resumirExtrato<T extends LancamentoExtrato>(lancamentos: T[]): (T & { partes: number })[] {
  const saida: (T & { partes: number })[] = [];
  const grupo = new Map<string, T & { partes: number }>();
  for (const l of lancamentos) {
    if (l.origem === "manual" || !DO_CALCULO.has(l.tipo)) {
      saida.push({ ...l, partes: 1 });
      continue;
    }
    const chave = `${l.data}|${l.regime}`;
    const g = grupo.get(chave);
    if (g) {
      g.minutos += l.minutos;
      g.partes += 1;
    } else {
      const novo = { ...l, partes: 1 };
      grupo.set(chave, novo);
      saida.push(novo);
    }
  }
  return saida
    .filter((l) => l.partes === 1 || l.minutos !== 0)
    .map((l) =>
      l.partes > 1 ? { ...l, tipo: l.minutos >= 0 ? "credito" : "debito", motivo: "Resultado do dia, já com as correções e recálculos" } : l,
    );
}
