"use client";

import { Loader2 } from "lucide-react";
import { useOptimistic, useState, useTransition } from "react";
import { alternarFolga } from "@/app/painel/escala/actions";
import type { EstadoDia } from "@/lib/jornada/escala";

export type DiaGrade = { data: string; dia: number; semana: string; domingo: boolean; feriado?: string };
export type LinhaGrade = {
  id: string;
  nome: string;
  cargo: string;
  estados: EstadoDia[];
  compensatorias?: boolean[];
  /** Folgas criadas pelo gerador automático (aparecem diferentes das marcadas à mão). */
  sugeridas?: boolean[];
  conforme: boolean;
  problemas: number;
};

/** Grade do mês: clique no dia de trabalho para marcar folga; clique na folga da escala para desmarcar. */
export function GradeEscala({ dias, linhas, editavel }: { dias: DiaGrade[]; linhas: LinhaGrade[]; editavel: boolean }) {
  const [erro, setErro] = useState<string>();
  const [, iniciar] = useTransition();
  const [salvando, setSalvando] = useState<Set<string>>(new Set());
  const [otimista, alternarLocal] = useOptimistic(linhas, (atual, chave: string) => {
    const [id, i] = chave.split("|");
    return atual.map((l) =>
      l.id !== id ? l : { ...l, estados: l.estados.map((e, k) => (k !== Number(i) ? e : e === "trabalho" ? "folga_escala" : e === "folga_escala" ? "trabalho" : e)) },
    );
  });

  // Vários toques seguidos são aceitos: cada dia salva por conta própria (o mesmo dia não é enviado duas vezes ao mesmo tempo).
  const clicar = (l: LinhaGrade, i: number) => {
    const chave = `${l.id}|${i}`;
    if (!editavel || salvando.has(chave)) return;
    setErro(undefined);
    setSalvando((s) => new Set(s).add(chave));
    iniciar(async () => {
      alternarLocal(chave);
      const r = await alternarFolga(l.id, dias[i].data);
      if (r.erro) setErro(r.erro);
      setSalvando((s) => {
        const n = new Set(s);
        n.delete(chave);
        return n;
      });
    });
  };

  return (
    <div className="flex flex-col gap-2">
      {erro && (
        <p className="rounded-lg border border-destructive/30 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
          {erro}
        </p>
      )}
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="border-separate border-spacing-0 text-xs">
          <caption className="sr-only">Escala de folgas do mês: F = folga</caption>
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-10 w-28 min-w-28 border-b border-border bg-muted px-2 py-2 text-left font-medium text-muted-foreground sm:w-auto sm:min-w-48 sm:px-3">
                Funcionário
              </th>
              {dias.map((d) => (
                <th
                  key={d.data}
                  scope="col"
                  title={d.feriado ? `Feriado: ${d.feriado}` : undefined}
                  className={`min-w-10 border-b border-border px-0.5 py-1.5 text-center font-medium ${d.domingo ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}
                >
                  <span className="block tabular-nums">{d.dia}</span>
                  <span className="block text-[10px] uppercase">{d.feriado ? "fer" : d.semana}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {otimista.map((l) => (
              <tr key={l.id}>
                <th scope="row" className="sticky left-0 z-10 w-28 max-w-28 border-b border-border bg-card px-2 py-1.5 text-left font-normal sm:w-auto sm:max-w-none sm:px-3">
                  <span className="block truncate text-sm font-semibold sm:max-w-56">{l.nome}</span>
                  <span className={`block truncate text-[11px] ${l.conforme ? "text-green-800" : "text-red-800"}`}>
                    {l.conforme ? "Dentro da regra" : `${l.problemas} problema(s)`}
                  </span>
                </th>
                {l.estados.map((e, i) => {
                  const d = dias[i];
                  const fundo = d.feriado ? "bg-violet-50" : d.domingo ? "bg-primary/5" : "";
                  const sugerida = e === "folga_escala" && !!l.sugeridas?.[i];
                  const rotulo = `${l.nome}, dia ${d.dia}: ${e === "trabalho" ? "trabalho" : e === "sem_jornada" ? "sem jornada" : e === "folga_fixa" ? "folga fixa da jornada" : l.compensatorias?.[i] ? "folga compensatória" : sugerida ? "folga sugerida pelo gerador" : "folga marcada"}`;
                  if (e === "folga_fixa" || e === "sem_jornada")
                    return (
                      <td key={d.data} className={`border-b border-border p-0.5 text-center ${fundo}`}>
                        <span role="img" aria-label={rotulo} title={rotulo} className={`flex size-9 items-center justify-center rounded-md font-semibold ${e === "folga_fixa" ? "bg-muted text-muted-foreground" : "text-border"}`}>
                          {e === "folga_fixa" ? "F" : "·"}
                        </span>
                      </td>
                    );
                  const folga = e === "folga_escala";
                  const compensatoria = folga && !!l.compensatorias?.[i];
                  return (
                    <td key={d.data} className={`border-b border-border p-0.5 text-center ${fundo}`}>
                      <button
                        type="button"
                        disabled={!editavel}
                        aria-pressed={folga}
                        aria-label={rotulo}
                        title={editavel ? (folga ? "Tirar a folga" : "Marcar folga") : rotulo}
                        onClick={() => clicar(l, i)}
                        className={`flex size-9 items-center justify-center rounded-md font-semibold transition-colors ${
                          sugerida
                            ? "border-2 border-dashed border-primary bg-primary/10 text-primary"
                            : folga
                              ? "bg-primary text-on-primary"
                              : "border border-border bg-card text-transparent hover:bg-muted hover:text-muted-foreground"
                        } ${editavel ? "cursor-pointer" : "cursor-default"}`}
                      >
                        {salvando.has(`${l.id}|${i}`) ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : compensatoria ? "C" : sugerida ? "S" : "F"}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
