"use client";

import { useState, useTransition } from "react";
import { decidirTratamento } from "@/app/painel/atestados/actions";
import { Botao } from "@/components/ui/botao";

/** Aprovar / recusar (pendente) ou cancelar (aprovado). Recusar e cancelar pedem um motivo opcional. */
export function AcoesTratamento({ id, status }: { id: string; status: "pendente" | "aprovado" }) {
  const [pedindo, setPedindo] = useState<"recusado" | "cancelado" | null>(null);
  const [comentario, setComentario] = useState("");
  const [erro, setErro] = useState<string>();
  const [ocupado, iniciar] = useTransition();

  const decidir = (s: "aprovado" | "recusado" | "cancelado") =>
    iniciar(async () => {
      setErro(undefined);
      const r = await decidirTratamento(id, s, comentario);
      if (r.erro) setErro(r.erro);
      else setPedindo(null);
    });

  if (pedindo) {
    return (
      <div className="flex w-full flex-col gap-2">
        <label className="flex flex-col gap-1 text-sm font-medium">
          {pedindo === "recusado" ? "Motivo da recusa (opcional)" : "Motivo do cancelamento (opcional)"}
          <input value={comentario} onChange={(e) => setComentario(e.target.value)} maxLength={300} className="min-h-11 rounded-lg border border-border bg-card px-3 text-base font-normal" />
        </label>
        <div className="flex flex-wrap gap-2">
          <Botao type="button" variante="perigo" carregando={ocupado} onClick={() => decidir(pedindo)}>
            {pedindo === "recusado" ? "Confirmar recusa" : "Confirmar cancelamento"}
          </Botao>
          <Botao type="button" variante="fantasma" onClick={() => setPedindo(null)}>
            Voltar
          </Botao>
        </div>
        {erro && <p className="text-sm text-red-800" role="alert">{erro}</p>}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {status === "pendente" ? (
        <>
          <Botao type="button" carregando={ocupado} onClick={() => decidir("aprovado")}>
            Aprovar
          </Botao>
          <Botao type="button" variante="secundario" onClick={() => setPedindo("recusado")}>
            Recusar
          </Botao>
        </>
      ) : (
        <Botao type="button" variante="fantasma" className="text-sm" onClick={() => setPedindo("cancelado")}>
          Cancelar lançamento
        </Botao>
      )}
      {erro && <p className="text-sm text-red-800" role="alert">{erro}</p>}
    </div>
  );
}
