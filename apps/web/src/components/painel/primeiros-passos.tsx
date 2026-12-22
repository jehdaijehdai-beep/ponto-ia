import { CircleCheck, Circle, ChevronRight, ListChecks } from "lucide-react";
import Link from "next/link";

export type PassoInicio = { feito: boolean; titulo: string; detalhe: string; href: string; opcional?: boolean };

/** Lista do que falta para a empresa começar a usar o ponto. Some quando os passos obrigatórios terminam. */
export function PrimeirosPassos({ passos }: { passos: PassoInicio[] }) {
  const obrigatorios = passos.filter((p) => !p.opcional);
  const feitos = obrigatorios.filter((p) => p.feito).length;
  if (feitos === obrigatorios.length) return null;
  return (
    <section aria-labelledby="t-primeiros-passos" className="rounded-xl border border-primary/40 bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-5">
        <h2 id="t-primeiros-passos" className="flex items-center gap-2 font-semibold">
          <ListChecks className="size-5 text-primary" aria-hidden="true" /> Primeiros passos para começar
        </h2>
        <span className="text-sm text-muted-foreground">
          {feitos} de {obrigatorios.length} feitos
        </span>
      </div>
      <ol className="divide-y divide-border">
        {passos.map((p) => (
          <li key={p.titulo}>
            <Link href={p.href} className="flex items-start gap-3 px-4 py-3 hover:bg-muted/40 sm:px-5">
              {p.feito ? (
                <CircleCheck className="mt-0.5 size-5 shrink-0 text-green-700" aria-label="Feito" />
              ) : (
                <Circle className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-label="Falta fazer" />
              )}
              <span className="min-w-0 flex-1">
                <span className={`block text-sm font-semibold ${p.feito ? "text-muted-foreground line-through" : ""}`}>
                  {p.titulo}
                  {p.opcional && <span className="ml-1 font-normal text-muted-foreground">(se houver)</span>}
                </span>
                <span className="block text-sm text-muted-foreground">{p.detalhe}</span>
              </span>
              <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
