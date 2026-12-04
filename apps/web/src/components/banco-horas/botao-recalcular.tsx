"use client";

import { RefreshCw } from "lucide-react";
import { useState, useTransition } from "react";
import { recalcularEmpresa, recalcularMes } from "@/app/painel/banco-horas/actions";
import { Botao } from "@/components/ui/botao";

export function BotaoRecalcular({ funcionario, mes }: { funcionario: string; mes: string }) {
  const [msg, setMsg] = useState<{ erro?: string; sucesso?: string }>({});
  const [ocupado, iniciar] = useTransition();
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Botao type="button" variante="secundario" carregando={ocupado} textoCarregando="Recalculando…" className="text-sm" onClick={() => iniciar(async () => setMsg(await recalcularMes(funcionario, mes)))}>
        <RefreshCw className="size-4" aria-hidden="true" /> Recalcular o mês
      </Botao>
      {msg.sucesso && <span className="text-sm text-green-800" role="status">{msg.sucesso}</span>}
      {msg.erro && <span className="text-sm text-red-800" role="alert">{msg.erro}</span>}
    </span>
  );
}

/** Recalcula todos os funcionários (últimos 2 meses em aberto). */
export function BotaoRecalcularEmpresa() {
  const [msg, setMsg] = useState<{ erro?: string; sucesso?: string }>({});
  const [ocupado, iniciar] = useTransition();
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-2">
      {msg.sucesso && <span className="text-sm text-green-800" role="status">{msg.sucesso}</span>}
      {msg.erro && <span className="text-sm text-red-800" role="alert">{msg.erro}</span>}
      <Botao type="button" variante="secundario" carregando={ocupado} textoCarregando="Recalculando…" className="text-sm" onClick={() => iniciar(async () => setMsg(await recalcularEmpresa()))}>
        <RefreshCw className="size-4" aria-hidden="true" /> Recalcular todos
      </Botao>
    </span>
  );
}
