"use client";

import { PencilLine, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { pedirAjustePortal, type EstadoPedidoAjuste } from "@/app/meu-ponto/actions";
import { ORDEM_TIPOS, TIPOS, type TipoMarcacao } from "@/components/quiosque/tipos";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";

type Props = {
  dia: string;
  rotuloDia: string;
  /** Batidas do dia que ainda podem ser apontadas como erradas (pelo NSR do comprovante). */
  batidas: { nsr: number; hora: string; tipo: TipoMarcacao }[];
};

const caixa = "min-h-11 w-full rounded-lg border border-border bg-background px-3";

/** Meu ponto: o funcionário pede ao RH para incluir a batida que esqueceu ou desconsiderar a errada. */
export function PedirCorrecao({ dia, rotuloDia, batidas }: Props) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [tipo, setTipo] = useState<"incluir" | "desconsiderar">("incluir");
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoPedidoAjuste>(pedirAjustePortal, {});

  useEffect(() => {
    if (estado.sucesso) dialogo.current?.close();
  }, [estado]);

  return (
    <>
      <button
        type="button"
        onClick={() => dialogo.current?.showModal()}
        className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
        aria-label={`Pedir correção de ${rotuloDia}`}
      >
        <PencilLine className="size-3.5" aria-hidden="true" /> Pedir correção
      </button>
      {estado.sucesso && (
        <span className="text-xs text-green-800" role="status">
          {estado.sucesso}
        </span>
      )}
      <dialog ref={dialogo} aria-label={`Pedir correção de ${rotuloDia}`} className="m-auto w-[min(94vw,480px)] rounded-xl border border-border bg-card p-0 shadow-xl backdrop:bg-slate-900/50">
        <div className="flex items-start gap-3 border-b border-border px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="font-semibold first-letter:uppercase">Pedir correção · {rotuloDia}</p>
            <p className="text-sm text-muted-foreground">O RH confere e aprova. A batida original continua registrada.</p>
          </div>
          <button type="button" onClick={() => dialogo.current?.close()} className="flex size-11 cursor-pointer items-center justify-center rounded-lg hover:bg-muted" aria-label="Fechar">
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
        <form onSubmit={onSubmit} className="flex flex-col gap-4 p-4" noValidate>
          <input type="hidden" name="dia" value={dia} />
          <input type="hidden" name="tipo" value={tipo} />
          <fieldset className="grid grid-cols-2 gap-2">
            <legend className="sr-only">O que aconteceu?</legend>
            {(
              [
                ["incluir", "Esqueci de bater"],
                ["desconsiderar", "Bati errado"],
              ] as const
            ).map(([v, titulo]) => (
              <label key={v} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold ${tipo === v ? "border-primary bg-muted" : "border-border"}`}>
                <input type="radio" name="_opcao" checked={tipo === v} onChange={() => setTipo(v)} disabled={v === "desconsiderar" && !batidas.length} className="accent-[var(--marca)]" />
                {titulo}
              </label>
            ))}
          </fieldset>

          {tipo === "incluir" ? (
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                Horário
                <input type="time" name="hora" required className={`${caixa} tabular-nums`} />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                Tipo da batida
                <select name="tipo_marcacao" defaultValue="entrada" className={caixa}>
                  {ORDEM_TIPOS.map((t) => (
                    <option key={t} value={t}>
                      {TIPOS[t].rotulo}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : (
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Qual batida está errada?
              <select name="nsr" defaultValue="" className={caixa}>
                <option value="" disabled>
                  Escolha…
                </option>
                {batidas.map((b) => (
                  <option key={b.nsr} value={b.nsr}>
                    {b.hora} · {TIPOS[b.tipo].rotulo}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="flex flex-col gap-1.5 text-sm font-medium">
            O que aconteceu?
            <textarea name="motivo" required minLength={10} maxLength={300} rows={2} placeholder="Ex.: cheguei às 8h mas o tablet estava sem bateria." className="rounded-lg border border-border bg-background px-3 py-2" />
          </label>

          {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
          <Botao type="submit" carregando={pendente} textoCarregando="Enviando…">
            Enviar pedido ao RH
          </Botao>
        </form>
      </dialog>
    </>
  );
}
