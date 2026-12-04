"use client";

import { Check, Undo2, X } from "lucide-react";
import { useState, useTransition } from "react";
import { decidirAjuste, type EstadoAjuste } from "@/app/painel/batidas/ajustes-actions";
import { Botao } from "@/components/ui/botao";

/** Aprovar ou recusar (pendente) / cancelar (aprovada) uma correção de batida. */
export function DecidirAjuste({ ajuste, status }: { ajuste: string; status: "pendente" | "aprovado" }) {
  const [msg, setMsg] = useState<EstadoAjuste>({});
  const [recusando, setRecusando] = useState(false);
  const [comentario, setComentario] = useState("");
  const [ocupado, iniciar] = useTransition();
  const decidir = (s: "aprovado" | "recusado" | "cancelado") => iniciar(async () => setMsg(await decidirAjuste(ajuste, s, comentario || undefined)));

  if (msg.sucesso) return <span className="text-sm text-green-800" role="status">{msg.sucesso}</span>;
  return (
    <span className="flex flex-col items-end gap-1.5">
      {recusando ? (
        <span className="flex flex-wrap items-center justify-end gap-2">
          <input
            value={comentario}
            onChange={(e) => setComentario(e.target.value)}
            maxLength={300}
            placeholder="Motivo da recusa (o funcionário vê)"
            aria-label="Motivo da recusa"
            className="min-h-11 w-56 rounded-lg border border-border bg-background px-3 text-sm"
          />
          <Botao type="button" variante="perigo" carregando={ocupado} className="text-sm" onClick={() => decidir("recusado")}>
            Recusar
          </Botao>
        </span>
      ) : status === "pendente" ? (
        <span className="flex flex-wrap justify-end gap-2">
          <Botao type="button" carregando={ocupado} className="text-sm" onClick={() => decidir("aprovado")}>
            <Check className="size-4" aria-hidden="true" /> Aprovar
          </Botao>
          <Botao type="button" variante="secundario" disabled={ocupado} className="text-sm" onClick={() => setRecusando(true)}>
            <X className="size-4" aria-hidden="true" /> Recusar
          </Botao>
        </span>
      ) : (
        <Botao type="button" variante="fantasma" carregando={ocupado} className="text-sm" onClick={() => decidir("cancelado")}>
          <Undo2 className="size-4" aria-hidden="true" /> Cancelar correção
        </Botao>
      )}
      {msg.erro && <span className="text-sm text-red-800" role="alert">{msg.erro}</span>}
    </span>
  );
}
