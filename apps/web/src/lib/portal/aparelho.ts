/** Nome curto e legível do aparelho, a partir do navegador (ex.: "Android · Chrome"). Só para a pessoa reconhecer o celular. */
export function nomeDoAparelho(userAgent: string | null | undefined): string {
  const ua = userAgent ?? "";
  const sistema = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Windows/.test(ua)
          ? "Windows"
          : /Mac OS X|Macintosh/.test(ua)
            ? "Mac"
            : /Linux/.test(ua)
              ? "Linux"
              : "Aparelho";
  const navegador = /SamsungBrowser/.test(ua)
    ? "Samsung Internet"
    : /EdgA?\//.test(ua)
      ? "Edge"
      : /OPR\//.test(ua)
        ? "Opera"
        : /Firefox|FxiOS/.test(ua)
          ? "Firefox"
          : /Chrome|CriOS/.test(ua)
            ? "Chrome"
            : /Safari/.test(ua)
              ? "Safari"
              : null;
  return navegador ? `${sistema} · ${navegador}` : sistema;
}
