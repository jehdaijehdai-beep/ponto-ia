// Contraste WCAG — mesma regra de private.cor_texto_contraste() no banco.
// Usado na prévia ao vivo; o valor gravado é sempre recalculado pelo banco.

export const HEX_COR = /^#[0-9a-fA-F]{6}$/;
const TEXTO_ESCURO = "#0F172A";

function canal(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function luminancia(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * canal((n >> 16) & 255) + 0.7152 * canal((n >> 8) & 255) + 0.0722 * canal(n & 255);
}

export function contraste(a: string, b: string): number {
  const [l1, l2] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** Cor de texto (branco ou quase-preto) com maior contraste sobre a cor da marca. */
export function corTextoSobre(hex: string): "#FFFFFF" | typeof TEXTO_ESCURO {
  if (!HEX_COR.test(hex)) return "#FFFFFF";
  return contraste(hex, "#FFFFFF") >= contraste(hex, TEXTO_ESCURO) ? "#FFFFFF" : TEXTO_ESCURO;
}
