// Identificação da empresa (tenant) pelo subdomínio ou pelo slug da URL.
// Arquivo sem dependências de servidor: usado também no proxy.

export const SLUG_REGEX = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const SUBDOMINIOS_RESERVADOS = new Set(["app", "www", "admin", "api", "auth", "static", "status"]);

export function slugValido(slug: string | null | undefined): slug is string {
  return !!slug && SLUG_REGEX.test(slug);
}

/** "padaria-aurora.pontoia.com.br" -> "padaria-aurora" (null se não houver subdomínio de empresa). */
export function slugDoHost(host: string | null, dominioBase: string): string | null {
  if (!host) return null;
  const h = host.toLowerCase();
  const base = dominioBase.toLowerCase();
  if (h === base || !h.endsWith(`.${base}`)) return null;
  const sub = h.slice(0, -(base.length + 1));
  if (sub.includes(".") || SUBDOMINIOS_RESERVADOS.has(sub)) return null;
  return slugValido(sub) ? sub : null;
}
