import { Lock } from "lucide-react";

/** Aviso de recurso que não faz parte do plano do cliente. */
export function ForaDoPlano({ recurso, plano }: { recurso: string; plano: string }) {
  return (
    <div role="status" className="flex items-start gap-3 rounded-xl border border-border bg-card px-5 py-4">
      <Lock className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div>
        <p className="font-semibold">{recurso} não faz parte do seu plano ({plano}).</p>
        <p className="mt-1 text-muted-foreground">Para liberar, fale com a equipe da Evolution Automation.</p>
      </div>
    </div>
  );
}
