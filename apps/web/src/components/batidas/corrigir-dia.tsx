"use client";

import { PencilLine, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ajustarBatida, type EstadoAjuste } from "@/app/painel/batidas/ajustes-actions";
import { ORDEM_TIPOS, TIPOS, type TipoMarcacao } from "@/components/quiosque/tipos";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";

type Props = {
  funcionarioId: string;
  nome: string;
  dia: string;
  rotuloDia: string;
  /** Batidas originais do dia que ainda podem ser desconsideradas. */
  batidas: { id: string; hora: string; tipo: TipoMarcacao }[];
  /** Tipo que falta (sugestão para a inclusão). */
  sugestao?: TipoMarcacao;
  aprovaDireto: boolean;
};

const caixa = "min-h-11 w-full rounded-lg border border-border bg-background px-3";

/** Botão "Corrigir" de um dia: incluir batida esquecida ou desconsiderar batida errada, sempre com motivo. */
export function CorrigirDia({ funcionarioId, nome, dia, rotuloDia, batidas, sugestao, aprovaDireto }: Props) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [tipo, setTipo] = useState<"incluir" | "desconsiderar">("incluir");
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoAjuste>(ajustarBatida, {});

  // Deu certo: fecha a janela (a tabela já vem recalculada do servidor).
  useEffect(() => {
    if (estado.sucesso) dialogo.current?.close();
  }, [estado]);

  return (
    <>
      <button
        type="button"
        onClick={() => dialogo.current?.showModal()}
        className="mt-0.5 inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md px-1.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
        aria-label={`Corrigir batidas de ${rotuloDia}`}
      >
        <PencilLine className="size-3.5" aria-hidden="true" /> Corrigir
      </button>
      {estado.sucesso && (
        <span className="sr-only" role="status">
          {estado.sucesso}
        </span>
      )}
      <dialog ref={dialogo} aria-label={`Corrigir batidas de ${nome} em ${rotuloDia}`} className="m-auto w-[min(94vw,520px)] rounded-xl border border-border bg-card p-0 shadow-xl backdrop:bg-slate-900/50">
        <div className="flex items-start gap-3 border-b border-border px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Corrigir batidas · {rotuloDia}</p>
            <p className="text-sm text-muted-foreground">{nome}. A batida original nunca é apagada: a correção fica registrada à parte, com o motivo.</p>
          </div>
          <button type="button" onClick={() => dialogo.current?.close()} className="flex size-11 cursor-pointer items-center justify-center rounded-lg hover:bg-muted" aria-label="Fechar">
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
        <form onSubmit={onSubmit} className="flex flex-col gap-4 p-4" noValidate>
          <input type="hidden" name="funcionario" value={funcionarioId} />
          <input type="hidden" name="dia" value={dia} />
          <input type="hidden" name="tipo" value={tipo} />
          <fieldset className="grid grid-cols-2 gap-2">
            <legend className="sr-only">O que aconteceu?</legend>
            {(
              [
                ["incluir", "Esqueceu de bater", "Incluir a batida que faltou"],
                ["desconsiderar", "Bateu errado", "Desconsiderar uma batida"],
              ] as const
            ).map(([v, titulo, desc]) => (
              <label key={v} className={`flex min-h-11 cursor-pointer flex-col rounded-lg border px-3 py-2 ${tipo === v ? "border-primary bg-muted" : "border-border"}`}>
                <span className="flex items-center gap-2 text-sm font-semibold">
                  <input type="radio" name="_opcao" checked={tipo === v} onChange={() => setTipo(v)} disabled={v === "desconsiderar" && !batidas.length} className="accent-[var(--marca)]" />
                  {titulo}
                </span>
                <span className="text-xs text-muted-foreground">{desc}</span>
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
                <select name="tipo_marcacao" defaultValue={sugestao ?? "entrada"} className={caixa}>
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
              <select name="marcacao" defaultValue="" className={caixa}>
                <option value="" disabled>
                  Escolha…
                </option>
                {batidas.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.hora} · {TIPOS[b.tipo].rotulo}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Motivo
            <textarea name="motivo" required minLength={10} maxLength={300} rows={2} placeholder="Ex.: esqueceu de bater a volta do almoço; confirmado com o gestor." className="rounded-lg border border-border bg-background px-3 py-2" />
            <span className="text-xs font-normal text-muted-foreground">Aparece no espelho de ponto e o funcionário vê no Meu ponto.</span>
          </label>

          {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
          {!aprovaDireto && <Aviso tipo="info">Como gestor, a sua correção fica pendente até o RH aprovar.</Aviso>}
          <Botao type="submit" carregando={pendente} textoCarregando="Salvando…">
            {tipo === "incluir" ? "Incluir batida" : "Desconsiderar batida"}
          </Botao>
        </form>
      </dialog>
    </>
  );
}
