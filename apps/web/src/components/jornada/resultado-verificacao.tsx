import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import type { ResultadoVerificacao } from "@/lib/jornada/verificador";
import { formatarMinutos } from "@/lib/jornada/regras";

/** Mostra o resultado do verificador da EC 141 (ícone + texto, nunca só cor). */
export function ResultadoVerificacaoView({ r, titulo }: { r: ResultadoVerificacao; titulo: string }) {
  return (
    <div className={`rounded-lg border p-3 text-sm ${r.conforme ? "border-green-700/30 bg-green-50" : "border-destructive/30 bg-red-50"}`}>
      <p className={`flex items-center gap-2 font-semibold ${r.conforme ? "text-green-800" : "text-red-800"}`}>
        {r.conforme ? <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" /> : <XCircle className="size-4 shrink-0" aria-hidden="true" />}
        {titulo}: {r.conforme ? "conforme" : "não conforme"}
      </p>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {r.fase.nome} · {formatarMinutos(r.totalMin)} na semana · escala {r.escala}
      </p>
      {(r.erros.length > 0 || r.alertas.length > 0) && (
        <ul className="mt-2 space-y-1.5">
          {r.erros.map((e) => (
            <li key={e} className="flex gap-2 text-red-900">
              <XCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> <span>{e}</span>
            </li>
          ))}
          {r.alertas.map((a) => (
            <li key={a} className="flex gap-2 text-orange-900">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> <span>{a}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
