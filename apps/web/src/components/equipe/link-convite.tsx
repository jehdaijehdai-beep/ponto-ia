"use client";

import { Check, Copy, MessageCircle } from "lucide-react";
import { useState } from "react";

/** Link do convite (quando o e-mail não sai): copiar ou abrir no WhatsApp. É uma chave de entrada: mandar só para a pessoa. */
export function LinkConvite({ link }: { link: string }) {
  const [copiado, setCopiado] = useState(false);
  const texto = `Olá! Seu acesso ao Ponto.IA está pronto. Abra este link para criar sua senha (vale 24 horas): ${link}`;
  const botao = "inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold hover:bg-muted";
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3">
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Link do convite (mande só para a pessoa convidada)
        <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="min-h-11 rounded-lg border border-border bg-card px-3 font-mono text-xs" />
      </label>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={botao}
          onClick={async () => {
            await navigator.clipboard.writeText(link);
            setCopiado(true);
          }}
        >
          {copiado ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />} {copiado ? "Copiado" : "Copiar link"}
        </button>
        <a href={`https://wa.me/?text=${encodeURIComponent(texto)}`} target="_blank" rel="noopener noreferrer" className={botao}>
          <MessageCircle className="size-4" aria-hidden="true" /> Abrir no WhatsApp
        </a>
      </div>
      <p className="text-xs text-muted-foreground">O link vale 24 horas e só pode ser usado uma vez.</p>
    </div>
  );
}
