/**
 * Reduz uma imagem no próprio navegador para caber no limite de envio (ex.: foto de celular de 5 MB).
 * Mantém PNG/WEBP quando há transparência possível (logo); foto vira JPEG.
 * Só para uso no navegador.
 */
export async function reduzirImagem(arquivo: File, o: { ladoMaximo: number; tamanhoMaximo: number }): Promise<File> {
  const bitmap = await createImageBitmap(arquivo);
  try {
    const escala = Math.min(1, o.ladoMaximo / Math.max(bitmap.width, bitmap.height));
    if (escala === 1 && arquivo.size <= o.tamanhoMaximo) return arquivo;

    const transparente = arquivo.type === "image/png" || arquivo.type === "image/webp";
    let lado = escala;
    // Tenta algumas vezes: diminui a qualidade e, se preciso, o tamanho.
    for (let tentativa = 0; tentativa < 6; tentativa++) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * lado));
      canvas.height = Math.max(1, Math.round(bitmap.height * lado));
      canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const tipo = transparente ? (tentativa === 0 && arquivo.type === "image/png" ? "image/png" : "image/webp") : "image/jpeg";
      const qualidade = 0.88 - tentativa * 0.08;
      const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, tipo, qualidade));
      if (blob && blob.size <= o.tamanhoMaximo) {
        const ext = tipo === "image/png" ? "png" : tipo === "image/webp" ? "webp" : "jpg";
        return new File([blob], arquivo.name.replace(/\.[^.]+$/, "") + "." + ext, { type: tipo });
      }
      if (tentativa >= 2) lado *= 0.8;
    }
    throw new Error("Não foi possível reduzir a imagem.");
  } finally {
    bitmap.close();
  }
}
