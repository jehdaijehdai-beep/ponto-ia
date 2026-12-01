"use client";

import { Delete } from "lucide-react";

/** Teclado numérico próprio (estilo caixa eletrônico). Teclas de 96 px. */
export function TecladoNumerico({
  valor,
  tamanho = 6,
  onChange,
  desabilitado,
}: {
  valor: string;
  tamanho?: number;
  onChange: (v: string) => void;
  desabilitado?: boolean;
}) {
  const tocar = (d: string) => {
    if (!desabilitado && valor.length < tamanho) onChange(valor + d);
  };
  const tecla =
    "flex h-20 cursor-pointer select-none items-center justify-center rounded-2xl bg-white text-3xl font-bold text-slate-900 shadow-sm ring-1 ring-slate-200 transition active:scale-95 active:bg-slate-100 disabled:opacity-40 sm:h-24 sm:text-4xl";

  return (
    <div className="flex w-full max-w-md flex-col items-center gap-6">
      <div className="flex gap-3" aria-label={`${valor.length} de ${tamanho} números digitados`} role="status">
        {Array.from({ length: tamanho }).map((_, i) => (
          <span
            key={i}
            className={`size-6 rounded-full border-4 ${i < valor.length ? "border-slate-900 bg-slate-900" : "border-slate-300"}`}
          />
        ))}
      </div>
      <div className="grid w-full max-w-md grid-cols-3 gap-3 sm:gap-4">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <button key={d} type="button" className={tecla} onClick={() => tocar(d)} disabled={desabilitado}>
            {d}
          </button>
        ))}
        <button type="button" className={`${tecla} text-xl! sm:text-2xl!`} onClick={() => onChange("")} disabled={desabilitado}>
          Limpar
        </button>
        <button type="button" className={tecla} onClick={() => tocar("0")} disabled={desabilitado}>
          0
        </button>
        <button
          type="button"
          className={tecla}
          onClick={() => onChange(valor.slice(0, -1))}
          disabled={desabilitado}
          aria-label="Apagar último número"
        >
          <Delete className="size-9" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
