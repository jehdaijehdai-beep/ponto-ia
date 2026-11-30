// Validação de imagens enviadas (logo e fundo do login).
// O tipo é identificado pelos primeiros bytes do arquivo ("magic bytes"),
// nunca pelo nome ou pelo tipo informado pelo navegador. SVG não é aceito (risco de XSS).

export const TAMANHO_MAXIMO_IMAGEM = 1024 * 1024; // 1 MB (mesmo limite do bucket)

export type TipoImagem = { ext: "png" | "jpg" | "webp"; contentType: "image/png" | "image/jpeg" | "image/webp" };

export function detectarTipoImagem(b: Uint8Array): TipoImagem | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) {
    return { ext: "png", contentType: "image/png" };
  }
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    return { ext: "jpg", contentType: "image/jpeg" };
  }
  if (
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && // RIFF
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 // WEBP
  ) {
    return { ext: "webp", contentType: "image/webp" };
  }
  return null;
}

export type ResultadoImagem =
  | { ok: true; bytes: Uint8Array; tipo: TipoImagem }
  | { ok: false; erro: string }
  | { ok: true; vazio: true };

/** Lê e valida um arquivo vindo de um formulário. Campo vazio => { vazio: true }. */
export async function validarImagem(arquivo: FormDataEntryValue | null): Promise<ResultadoImagem> {
  if (!arquivo || typeof arquivo === "string" || arquivo.size === 0) return { ok: true, vazio: true };
  if (arquivo.size > TAMANHO_MAXIMO_IMAGEM) return { ok: false, erro: "A imagem deve ter no máximo 1 MB." };
  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  const tipo = detectarTipoImagem(bytes);
  if (!tipo) return { ok: false, erro: "Formato não aceito. Envie PNG, JPG ou WEBP." };
  return { ok: true, bytes, tipo };
}
