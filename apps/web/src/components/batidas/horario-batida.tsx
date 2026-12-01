"use client";

import { AlertTriangle, Camera, CheckCircle2, Loader2, UserRound, X } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { conferirBatida, verFotoBatida, type FotoBatida, type StatusConferencia } from "@/app/painel/batidas/actions";

type Props = {
  marcacaoId: string;
  hora: string;
  temFoto: boolean;
  conferencia: StatusConferencia | null;
  titulo: string; // ex.: "João Pereira — Entrada 08:02 — 30/11/2026"
  detalhes: string; // ex.: "NSR 12 · PIN · Entrada principal"
};

function Quadro({ rotulo, url, vazio }: { rotulo: string; url: string | null | undefined; vazio: string }) {
  return (
    <figure className="flex flex-col gap-1.5">
      <figcaption className="text-xs font-semibold text-muted-foreground uppercase">{rotulo}</figcaption>
      <div className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded-lg bg-muted">
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt={rotulo} className="size-full object-cover" />
        ) : (
          <p className="flex flex-col items-center gap-2 px-3 text-center text-xs text-muted-foreground">
            <UserRound className="size-8" aria-hidden="true" /> {vazio}
          </p>
        )}
      </div>
    </figure>
  );
}

/** Horário da batida; ao clicar, compara a foto de cadastro com a selfie e permite conferir. */
export function HorarioBatida({ marcacaoId, hora, temFoto, conferencia, titulo, detalhes }: Props) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [foto, setFoto] = useState<FotoBatida | null>(null);
  const [comentario, setComentario] = useState("");
  const [status, setStatus] = useState<StatusConferencia | null>(conferencia);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, iniciar] = useTransition();
  const [salvando, iniciarSalvar] = useTransition();

  useEffect(() => {
    const d = dialogo.current;
    if (!d) return;
    const fechar = () => {
      setFoto(null);
      setErro(null);
    };
    d.addEventListener("close", fechar);
    return () => d.removeEventListener("close", fechar);
  }, []);

  function abrir() {
    dialogo.current?.showModal();
    iniciar(async () => {
      const r = await verFotoBatida(marcacaoId);
      setFoto(r);
      setComentario(r.conferencia?.comentario ?? "");
      if (r.conferencia) setStatus(r.conferencia.status);
    });
  }

  function conferir(novo: StatusConferencia) {
    setErro(null);
    iniciarSalvar(async () => {
      const r = await conferirBatida(marcacaoId, novo, comentario || undefined);
      if (r.erro) setErro(r.erro);
      else {
        setStatus(novo);
        dialogo.current?.close();
      }
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={abrir}
        className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-2 font-semibold tabular-nums hover:bg-muted"
        aria-label={`${hora}${temFoto ? ", ver foto" : ", ver detalhes"}${status === "suspeita" ? ", marcada como suspeita" : status === "conferida" ? ", conferida" : ""}`}
      >
        {hora}
        {temFoto && <Camera className="size-3.5 text-muted-foreground" aria-hidden="true" />}
        {status === "conferida" && <CheckCircle2 className="size-3.5 text-green-700" aria-hidden="true" />}
        {status === "suspeita" && <AlertTriangle className="size-3.5 text-orange-700" aria-hidden="true" />}
      </button>
      <dialog
        ref={dialogo}
        aria-label={titulo}
        className="m-auto w-[min(94vw,560px)] rounded-xl border border-border bg-card p-0 shadow-xl backdrop:bg-slate-900/50"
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

        <div className="p-4">
          {carregando || !foto ? (
            <div className="flex aspect-[3/2] items-center justify-center">
              <Loader2 className="size-8 animate-spin text-muted-foreground" aria-label="Carregando fotos" />
            </div>
          ) : foto.erro ? (
            <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
              <Camera className="size-5" aria-hidden="true" /> {foto.erro}
            </p>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3">
                <Quadro rotulo="Foto de cadastro" url={foto.cadastroUrl} vazio="Sem foto de cadastro (sem consentimento ou ainda não cadastrada)" />
                <Quadro rotulo="Foto da batida" url={foto.url} vazio="Batida sem foto" />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`coment-${marcacaoId}`} className="text-sm font-medium">
                  Comentário (opcional)
                </label>
                <input
                  id={`coment-${marcacaoId}`}
                  value={comentario}
                  onChange={(e) => setComentario(e.target.value)}
                  maxLength={300}
                  placeholder="Ex.: rosto diferente, foto escura…"
                  className="min-h-11 rounded-lg border border-border bg-background px-3"
                />
              </div>
              {erro && (
                <p className="text-sm font-medium text-destructive" role="alert">
                  {erro}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={salvando}
                  onClick={() => conferir("conferida")}
                  aria-pressed={status === "conferida"}
                  className={`inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 font-semibold disabled:opacity-60 ${
                    status === "conferida" ? "bg-green-700 text-white" : "border border-green-700/40 text-green-800 hover:bg-green-50"
                  }`}
                >
                  <CheckCircle2 className="size-4" aria-hidden="true" /> Conferida
                </button>
                <button
                  type="button"
                  disabled={salvando}
                  onClick={() => conferir("suspeita")}
                  aria-pressed={status === "suspeita"}
                  className={`inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 font-semibold disabled:opacity-60 ${
                    status === "suspeita" ? "bg-orange-700 text-white" : "border border-orange-700/40 text-orange-900 hover:bg-orange-50"
                  }`}
                >
                  <AlertTriangle className="size-4" aria-hidden="true" /> Suspeita
                </button>
              </div>
            </div>
          )}
        </div>
        <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
          A visualização das fotos fica registrada (LGPD). Conferir não altera a batida original.
        </p>
      </dialog>
    </>
  );
}
