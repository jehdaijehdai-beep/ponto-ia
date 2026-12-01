"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";
import { useEffect } from "react";

/** Proteção do painel: um erro inesperado numa tela não deixa a página em branco. */
export default function ErroPainel({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 rounded-xl border border-border bg-card p-6 text-center" role="alert">
      <AlertTriangle className="size-10 text-orange-700" aria-hidden="true" />
      <h1 className="text-lg font-semibold">Algo deu errado nesta tela</h1>
      <p className="text-sm text-muted-foreground">Seus dados salvos não foram afetados. Tente de novo; se continuar, avise o suporte do Ponto.IA.</p>
      <button
        type="button"
        onClick={reset}
        className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 font-semibold text-on-primary hover:brightness-110"
      >
        <RotateCcw className="size-4" aria-hidden="true" /> Tentar de novo
      </button>
    </div>
  );
}
