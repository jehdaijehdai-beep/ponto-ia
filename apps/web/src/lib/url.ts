/** Aceita apenas caminhos internos para evitar "open redirect". */
export function caminhoInterno(destino: string | null | undefined, padrao = "/painel"): string {
  if (!destino || !destino.startsWith("/") || destino.startsWith("//") || destino.includes("\\")) return padrao;
  return destino;
}
