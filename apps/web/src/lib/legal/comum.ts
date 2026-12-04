/**
 * Peças comuns aos arquivos da fiscalização (AFD e AEJ, Portaria MTP 671/2021).
 * Os dois são texto ISO 8859-1, uma linha por registro terminada em CR+LF, sem linhas em branco.
 */

export const FIM_DE_LINHA = "\r\n";
export const ASSINATURA_P7S = "ASSINATURA_DIGITAL_EM_ARQUIVO_P7S".padEnd(100, " ");

/** Deixa o texto dentro do ISO 8859-1 (troca o que não existe nessa tabela por "?") e sem quebras de linha nem "|". */
export function textoLatin1(texto: string): string {
  return texto
    .normalize("NFC")
    .replace(/[\r\n\t|]+/g, " ")
    .replace(/[^\x20-\x7e\xa0-\xff]/gu, "?");
}

/** Campo alfanumérico de tamanho fixo: alinhado à esquerda, completa com espaços (corta o que passar). */
export const campoA = (valor: string, tamanho: number) => textoLatin1(valor).slice(0, tamanho).padEnd(tamanho, " ");

/** Campo numérico de tamanho fixo: zeros à esquerda; vazio vira espaços. */
export function campoN(valor: string | number, tamanho: number): string {
  const digitos = String(valor).replace(/\D/g, "");
  if (!digitos) return " ".repeat(tamanho);
  if (digitos.length > tamanho) throw new Error(`Valor numérico maior que ${tamanho} dígitos.`);
  return digitos.padStart(tamanho, "0");
}

/** CRC-16/KERMIT (CCITT-TRUE), exigido para os registros 1 a 5 do AFD. "123456789" → "2189". */
export function crc16Kermit(texto: string): string {
  let crc = 0;
  for (let i = 0; i < texto.length; i++) {
    crc ^= texto.charCodeAt(i) & 0xff;
    for (let b = 0; b < 8; b++) crc = crc & 1 ? (crc >>> 1) ^ 0x8408 : crc >>> 1;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** Converte o texto final em bytes ISO 8859-1 (os campos já passaram por textoLatin1). */
export const bytesLatin1 = (texto: string) => Buffer.from(texto, "latin1");

/** Data "AAAA-MM-dd". */
export const DATA_REGEX = /^\d{4}-\d{2}-\d{2}$/;
