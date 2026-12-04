/**
 * Degradês da logo, uma vez por página (no layout raiz). Ficam fora das cópias da logo porque
 * um degradê definido dentro de um elemento escondido (display: none) some em todas as cópias.
 */
export function DefinicoesLogo() {
  return (
    <svg width="0" height="0" aria-hidden="true" focusable="false" style={{ position: "absolute" }}>
      <defs>
        <linearGradient id="pia-logo-g1" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#0b4d31" />
          <stop offset="0.55" stopColor="#487f2e" />
          <stop offset="1" stopColor="#afc326" />
        </linearGradient>
        <linearGradient id="pia-logo-g2" x1="0" y1="1" x2="0.6" y2="0">
          <stop offset="0" stopColor="#0b4d31" />
          <stop offset="1" stopColor="#79a72b" />
        </linearGradient>
      </defs>
    </svg>
  );
}

/**
 * Marca do Ponto.IA (hexágono verde com o relógio), desenhada a partir de
 * design-system/ponto-ia/marca/logo-referencia.jpg. É logotipo, não ícone de interface.
 */
export function LogoPontoIA({ className = "size-8", titulo }: { className?: string; titulo?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} role={titulo ? "img" : undefined} aria-hidden={titulo ? undefined : true} aria-label={titulo}>
      {/* hexágono */}
      <path d="M32 3.5 56.7 17.75v28.5L32 60.5 7.3 46.25v-28.5Z" fill="url(#pia-logo-g1)" />
      {/* relógio */}
      <circle cx="32" cy="32" r="15.5" fill="#030b0e" />
      <circle cx="32" cy="32" r="11.5" fill="none" stroke="#3d4a47" strokeWidth="3" />
      {[0, 60, 120, 180, 240, 300].map((a) => (
        <circle key={a} cx={32 + 11.5 * Math.sin((a * Math.PI) / 180)} cy={32 - 11.5 * Math.cos((a * Math.PI) / 180)} r="1.1" fill="#c8913f" />
      ))}
      {/* folha / ponteiro em "P" */}
      <path d="M24.5 51.5C24 40 26.5 29.5 39 24.5c-6.5 5-8.5 14-8 28.8Z" fill="url(#pia-logo-g2)" />
    </svg>
  );
}
