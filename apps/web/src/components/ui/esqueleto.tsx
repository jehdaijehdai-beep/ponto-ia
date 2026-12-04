/**
 * Esqueleto mostrado na hora do clique, enquanto os dados da próxima tela chegam do servidor.
 * O menu continua na tela; só o conteúdo vira blocos cinza pulsando.
 */
function Bloco({ className = "" }: { className?: string }) {
  return (
    <div
      className={`animate-pulse rounded-lg bg-muted motion-reduce:animate-none ${className}`}
    />
  );
}

export function EsqueletoPagina({
  cartoes = 4,
  linhas = 6,
}: {
  cartoes?: number;
  linhas?: number;
}) {
  return (
    <div
      className="flex flex-col gap-6"
      role="status"
      aria-busy="true"
      aria-live="polite"
    >
      <span className="sr-only">Carregando…</span>
      <div className="flex flex-col gap-2" aria-hidden="true">
        <Bloco className="h-7 w-56" />
        <Bloco className="h-4 w-80 max-w-full" />
      </div>
      {cartoes > 0 && (
        <div
          className="grid grid-cols-2 gap-3 lg:grid-cols-4"
          aria-hidden="true"
        >
          {Array.from({ length: cartoes }, (_, i) => (
            <div
              key={i}
              className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4"
            >
              <Bloco className="h-3.5 w-24" />
              <Bloco className="h-7 w-20" />
            </div>
          ))}
        </div>
      )}
      <div
        className="overflow-hidden rounded-xl border border-border bg-card"
        aria-hidden="true"
      >
        <div className="border-b border-border bg-muted/50 px-4 py-3">
          <Bloco className="h-4 w-40" />
        </div>
        <div className="divide-y divide-border">
          {Array.from({ length: linhas }, (_, i) => (
            <div key={i} className="flex items-center gap-4 px-4 py-3">
              <Bloco className="h-4 flex-1" />
              <Bloco className="h-4 w-16" />
              <Bloco className="hidden h-4 w-16 sm:block" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Esqueleto de um cartão de formulário (abas e seções que carregam depois do cabeçalho). */
export function EsqueletoBloco() {
  return (
    <div
      className="flex max-w-3xl flex-col gap-4 rounded-xl border border-border bg-card p-5"
      role="status"
      aria-busy="true"
    >
      <span className="sr-only">Carregando…</span>
      <div className="flex flex-col gap-4" aria-hidden="true">
        <Bloco className="h-5 w-48" />
        <Bloco className="h-4 w-full max-w-md" />
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex flex-col gap-1.5">
            <Bloco className="h-3.5 w-28" />
            <Bloco className="h-11 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
