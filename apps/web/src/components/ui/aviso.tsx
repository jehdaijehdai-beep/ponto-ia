import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";

type Tipo = "erro" | "sucesso" | "info" | "alerta";

const config: Record<Tipo, { icone: typeof Info; classe: string }> = {
  erro: { icone: XCircle, classe: "border-destructive/30 bg-red-50 text-red-800" },
  sucesso: { icone: CheckCircle2, classe: "border-green-700/30 bg-green-50 text-green-800" },
  info: { icone: Info, classe: "border-blue-700/30 bg-blue-50 text-blue-900" },
  alerta: { icone: AlertTriangle, classe: "border-orange-700/30 bg-orange-50 text-orange-900" },
};

/** Mensagem com ícone + texto (nunca só cor). role=alert para erros. */
export function Aviso({ tipo = "info", children }: { tipo?: Tipo; children: React.ReactNode }) {
  const { icone: Icone, classe } = config[tipo];
  return (
    <div
      role={tipo === "erro" ? "alert" : "status"}
      className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-sm ${classe}`}
    >
      <Icone className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}
