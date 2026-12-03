"use client";

import { CalendarCheck } from "lucide-react";
import { useState, useTransition } from "react";
import { criarCompensacao } from "@/app/painel/escala/actions";
import { Botao } from "@/components/ui/botao";

/** Escolhe o dia da mesma semana que vira folga compensando o repouso trabalhado. */
export function BotaoCompensar({ funcionario, dataRepouso, opcoes }: { funcionario: string; dataRepouso: string; opcoes: { data: string; rotulo: string }[] }) {
  const [aberto, setAberto] = useState(false);
  const [dia, setDia] = useState(opcoes[0]?.data ?? "");
  const [erro, setErro] = useState<string>();
  const [ocupado, iniciar] = useTransition();
  if (!opcoes.length) return <span className="text-xs text-muted-foreground">Sem dia de trabalho livre nesta semana para compensar.</span>;
  if (!aberto)
    return (
      <button type="button" onClick={() => setAberto(true)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs font-semibold hover:bg-muted">
        <CalendarCheck className="size-3.5" aria-hidden="true" /> Dar folga compensatória
      </button>
    );
  return (
    <span className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-2 text-xs font-medium">
        Folga em
        <select value={dia} onChange={(e) => setDia(e.target.value)} className="min-h-9 rounded-lg border border-border bg-card px-2 text-sm">
          {opcoes.map((o) => (
            <option key={o.data} value={o.data}>
              {o.rotulo}
            </option>
          ))}
        </select>
      </label>
      <Botao type="button" className="min-h-9 px-3 text-xs" carregando={ocupado} onClick={() => iniciar(async () => {
        const r = await criarCompensacao(funcionario, dataRepouso, dia);
        if (r.erro) setErro(r.erro);
        else setAberto(false);
      })}>
        Confirmar
      </Botao>
      <button type="button" onClick={() => setAberto(false)} className="text-xs text-muted-foreground underline">
        cancelar
      </button>
      {erro && <span className="w-full text-xs text-red-800" role="alert">{erro}</span>}
    </span>
  );
}
