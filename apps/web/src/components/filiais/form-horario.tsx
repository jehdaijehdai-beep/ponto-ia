"use client";

import { useState, useTransition } from "react";
import { salvarHorarioFilial, type EstadoFilial } from "@/app/painel/filiais/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import type { HorarioFuncionamento } from "@/lib/jornada/calendario";
import { NOMES_DIAS } from "@/lib/jornada/jornada";

type Dia = { abre: string; fecha: string } | null;
const PADRAO: Dia[] = [...Array(5).fill({ abre: "08:00", fecha: "18:00" }), { abre: "08:00", fecha: "12:00" }, null];
const campo = "min-h-11 w-full min-w-0 rounded-lg border border-border bg-card px-2 text-base tabular-nums";

export function FormHorarioFilial({ filialId, inicial }: { filialId: string; inicial: HorarioFuncionamento }) {
  const [dias, setDias] = useState<Dia[]>(inicial && inicial.length === 7 ? inicial : PADRAO);
  const [estado, setEstado] = useState<EstadoFilial>({});
  const [salvando, iniciar] = useTransition();

  const mudar = (i: number, d: Dia) => setDias((a) => a.map((x, k) => (k === i ? d : x)));

  return (
    <div className="flex flex-col gap-4">
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {estado.sucesso && <Aviso tipo="sucesso">{estado.sucesso}</Aviso>}
      <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
        {dias.map((d, i) => (
          <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 p-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={!!d}
                onChange={(e) => mudar(i, e.target.checked ? { abre: "08:00", fecha: "18:00" } : null)}
                className="size-5 shrink-0 accent-[var(--marca)]"
              />
              {NOMES_DIAS[i]}
            </label>
            {d ? (
              <div className="col-span-2 grid grid-cols-2 gap-2 sm:col-span-1">
                <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
                  Abre
                  <input type="time" value={d.abre} onChange={(e) => mudar(i, { ...d, abre: e.target.value })} className={campo} />
                </label>
                <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
                  Fecha
                  <input type="time" value={d.fecha} onChange={(e) => mudar(i, { ...d, fecha: e.target.value })} className={campo} />
                </label>
              </div>
            ) : (
              <span className="text-sm text-muted-foreground">fechada</span>
            )}
          </li>
        ))}
      </ul>
      <Botao
        type="button"
        carregando={salvando}
        textoCarregando="Salvando…"
        className="w-full sm:w-fit"
        onClick={() =>
          iniciar(async () => {
            if (dias.some((d) => d && (!d.abre || !d.fecha))) return setEstado({ erro: "Preencha abertura e fechamento de cada dia aberto." });
            setEstado(await salvarHorarioFilial(filialId, dias));
          })
        }
      >
        Salvar horário
      </Botao>
    </div>
  );
}
