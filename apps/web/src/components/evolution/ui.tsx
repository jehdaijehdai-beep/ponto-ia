import { CircleCheck, CircleDashed, CirclePause, CircleX } from "lucide-react";

/** Visual do painel Evolution: fundo escuro da logo e verde-lima de destaque. */
export const EVO = {
  fundo: "bg-[#0b0d10]",
  cartao: "rounded-xl border border-white/10 bg-[#13171b]",
  texto: "text-[#e8eee9]",
  suave: "text-[#9aa8a0]",
  campo:
    "min-h-11 w-full rounded-lg border border-white/15 bg-[#0b0d10] px-3 text-base text-[#e8eee9] placeholder:text-[#9aa8a0]/70 focus-visible:outline-3 focus-visible:outline-[#afc326]",
  botao:
    "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#afc326] px-4 text-[15px] font-semibold text-[#0b0d10] transition-[filter] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60",
  botaoSecundario:
    "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/15 px-4 text-[15px] font-semibold text-[#e8eee9] hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-60",
  botaoPerigo:
    "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-red-400/40 px-4 text-[15px] font-semibold text-red-300 hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-60",
  link: "font-semibold text-[#afc326] underline-offset-2 hover:underline",
} as const;

export type StatusEmpresa = "ativa" | "suspensa" | "cancelada";

const dataBr = (d: string) => d.split("-").reverse().join("/");

/** Situação do cliente com ícone + texto (nunca só cor). */
export function situacaoCliente(status: StatusEmpresa, testeAte: string | null) {
  if (status === "suspensa") return { rotulo: "Suspenso", Icone: CirclePause, classe: "border-red-400/40 bg-red-500/10 text-red-300" };
  if (status === "cancelada") return { rotulo: "Cancelado", Icone: CircleX, classe: "border-white/15 bg-white/5 text-[#9aa8a0]" };
  if (testeAte) return { rotulo: `Em teste até ${dataBr(testeAte)}`, Icone: CircleDashed, classe: "border-amber-400/40 bg-amber-500/10 text-amber-200" };
  return { rotulo: "Liberado", Icone: CircleCheck, classe: "border-[#afc326]/40 bg-[#afc326]/10 text-[#d4e36b]" };
}

export function SeloSituacao({ status, testeAte }: { status: StatusEmpresa; testeAte: string | null }) {
  const { rotulo, Icone, classe } = situacaoCliente(status, testeAte);
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${classe}`}>
      <Icone className="size-3.5" aria-hidden="true" />
      {rotulo}
    </span>
  );
}

export function MensagemEvo({ tipo, children }: { tipo: "erro" | "sucesso"; children: React.ReactNode }) {
  return (
    <p
      role={tipo === "erro" ? "alert" : "status"}
      className={`rounded-lg border px-3 py-2 text-sm ${tipo === "erro" ? "border-red-400/40 bg-red-500/10 text-red-200" : "border-[#afc326]/40 bg-[#afc326]/10 text-[#d4e36b]"}`}
    >
      {children}
    </p>
  );
}

export const formatarData = dataBr;
export const formatarQuando = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(iso));
export const formatarCnpj = (c: string) => c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
