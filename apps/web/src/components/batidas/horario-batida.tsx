"use client";

import { Camera, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { verFotoBatida } from "@/app/painel/batidas/actions";

type Props = {
  marcacaoId: string;
  hora: string;
  temFoto: boolean;
  titulo: string; // ex.: "João Pereira — Entrada 08:02 — 30/11/2026"
  detalhes: string; // ex.: "NSR 12 · PIN · Entrada principal"
};

/** Horário da batida; ao clicar, abre a selfie numa janela (link temporário). */
export function HorarioBatida({ marcacaoId, hora, temFoto, titulo, detalhes }: Props) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [foto, setFoto] = useState<{ url?: string; erro?: string } | null>(null);
  const [carregando, iniciar] = useTransition();

  useEffect(() => {
    const d = dialogo.current;
    if (!d) return;
    const fechar = () => setFoto(null);
    d.addEventListener("close", fechar);
    return () => d.removeEventListener("close", fechar);
  }, []);

  function abrir() {
    dialogo.current?.showModal();
    iniciar(async () => setFoto(await verFotoBatida(marcacaoId)));
  }

  return (
    <>
      <button
        type="button"
        onClick={abrir}
        className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-2 font-semibold tabular-nums hover:bg-muted"
        aria-label={`${hora}${temFoto ? ", ver foto" : ", ver detalhes"}`}
      >
        {hora}
        {temFoto && <Camera className="size-3.5 text-muted-foreground" aria-hidden="true" />}
      </button>
      <dialog
        ref={dialogo}
        aria-label={titulo}
        className="m-auto w-[min(92vw,480px)] rounded-xl border border-border bg-card p-0 shadow-xl backdrop:bg-slate-900/50"
      >
        <div className="flex items-start gap-3 border-b border-border px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{titulo}</p>
            <p className="text-sm text-muted-foreground">{detalhes}</p>
          </div>
          <button
            type="button"
            onClick={() => dialogo.current?.close()}
            className="flex size-11 cursor-pointer items-center justify-center rounded-lg hover:bg-muted"
            aria-label="Fechar"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
        <div className="flex aspect-[4/3] items-center justify-center bg-muted">
          {carregando || !foto ? (
            <Loader2 className="size-8 animate-spin text-muted-foreground" aria-label="Carregando foto" />
          ) : foto.url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={foto.url} alt={`Selfie da batida: ${titulo}`} className="size-full object-cover" />
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Camera className="size-5" aria-hidden="true" /> {foto.erro}
            </p>
          )}
        </div>
        <p className="px-4 py-2 text-xs text-muted-foreground">A visualização desta foto fica registrada (LGPD).</p>
      </dialog>
    </>
  );
}
