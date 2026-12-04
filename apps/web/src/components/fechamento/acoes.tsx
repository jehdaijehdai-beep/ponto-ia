"use client";

import { Lock, RefreshCw, Unlock } from "lucide-react";
import { useState, useTransition } from "react";
import { fecharMes, gerarNovamente, reabrirMes, type EstadoFechamento } from "@/app/painel/fechamento/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";

function Mensagem({ e }: { e: EstadoFechamento }) {
  if (e.erro) return <Aviso tipo="erro">{e.erro}</Aviso>;
  if (e.sucesso) return <Aviso tipo="sucesso">{e.sucesso}</Aviso>;
  return null;
}

/** Fechar o mês: pede confirmação (mostrando as pendências) antes de travar. */
export function BotaoFechar({ competencia, nome, pendencias }: { competencia: string; nome: string; pendencias: string[] }) {
  const [confirmando, setConfirmando] = useState(false);
  const [estado, setEstado] = useState<EstadoFechamento>({});
  const [ocupado, iniciar] = useTransition();
  if (!confirmando)
    return (
      <div className="flex flex-col gap-2">
        <Mensagem e={estado} />
        <Botao type="button" onClick={() => setConfirmando(true)} className="w-full sm:w-fit">
          <Lock className="size-4" aria-hidden="true" /> Fechar {nome}
        </Botao>
      </div>
    );
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/40 p-3">
      <p className="text-sm">
        Depois de fechado, <strong>{nome}</strong> não muda mais: atestados, feriados e ajustes desse mês ficam bloqueados (correções entram no mês seguinte). O sistema recalcula tudo e gera o PDF e a planilha.
      </p>
      {pendencias.length > 0 && (
        <Aviso tipo="alerta">
          <span className="block font-semibold">Pendências encontradas:</span>
          {pendencias.map((p) => (
            <span key={p} className="block">
              • {p}
            </span>
          ))}
        </Aviso>
      )}
      <div className="flex flex-wrap gap-2">
        <Botao
          type="button"
          carregando={ocupado}
          textoCarregando="Fechando e gerando o PDF…"
          onClick={() =>
            iniciar(async () => {
              const r = await fecharMes(competencia);
              setEstado(r);
              setConfirmando(false);
            })
          }
        >
          {pendencias.length ? "Fechar mesmo assim" : "Confirmar fechamento"}
        </Botao>
        <Botao type="button" variante="fantasma" onClick={() => setConfirmando(false)} disabled={ocupado}>
          Voltar
        </Botao>
      </div>
    </div>
  );
}

export function BotaoGerarNovamente({ fechamentoId, rotulo = "Gerar PDF de novo" }: { fechamentoId: string; rotulo?: string }) {
  const [estado, setEstado] = useState<EstadoFechamento>({});
  const [ocupado, iniciar] = useTransition();
  return (
    <div className="flex flex-col gap-2">
      <Mensagem e={estado} />
      <Botao type="button" variante="secundario" className="w-full text-sm sm:w-fit" carregando={ocupado} textoCarregando="Gerando…" onClick={() => iniciar(async () => setEstado(await gerarNovamente(fechamentoId)))}>
        <RefreshCw className="size-4" aria-hidden="true" /> {rotulo}
      </Botao>
    </div>
  );
}

export function BotaoReabrir({ competencia, nome }: { competencia: string; nome: string }) {
  const [aberto, setAberto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [estado, setEstado] = useState<EstadoFechamento>({});
  const [ocupado, iniciar] = useTransition();
  if (!aberto)
    return (
      <div className="flex flex-col gap-2">
        <Mensagem e={estado} />
        <Botao type="button" variante="fantasma" className="w-full text-sm sm:w-fit" onClick={() => setAberto(true)}>
          <Unlock className="size-4" aria-hidden="true" /> Reabrir {nome}
        </Botao>
      </div>
    );
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3">
      <Mensagem e={estado} />
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Motivo da reabertura
        <input value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} placeholder="Ex.: atestado entregue com atraso" className="min-h-11 rounded-lg border border-border bg-card px-3 text-base font-normal" />
      </label>
      <p className="text-xs text-muted-foreground">O PDF atual continua guardado, mas a verificação pública passa a mostrar “mês reaberto”.</p>
      <div className="flex flex-wrap gap-2">
        <Botao type="button" variante="perigo" carregando={ocupado} onClick={() => iniciar(async () => {
          const r = await reabrirMes(competencia, motivo);
          setEstado(r);
          if (r.sucesso) setAberto(false);
        })}>
          Confirmar reabertura
        </Botao>
        <Botao type="button" variante="fantasma" onClick={() => setAberto(false)} disabled={ocupado}>
          Voltar
        </Botao>
      </div>
    </div>
  );
}
