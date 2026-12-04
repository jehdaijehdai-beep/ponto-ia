"use client";

import { FileSignature } from "lucide-react";
import { useState } from "react";
import { assinarEspelho, type EstadoAssinatura } from "@/app/meu-ponto/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";

type Props = {
  competencia: string; // AAAA-MM
  nomeMes: string;
  assinatura: { decisao: "concordo" | "discordo"; comentario: string | null; em: string } | null;
};

/** Cartão do espelho do mês fechado: assinar (concordo) ou apontar o que está errado. */
export function AssinaturaEspelho({ competencia, nomeMes, assinatura }: Props) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoAssinatura>(assinarEspelho, {});
  const [modo, setModo] = useState<"concordo" | "discordo">("concordo");

  if (assinatura) {
    return (
      <section className="rounded-xl border border-border bg-card p-5" aria-labelledby="titulo-assinatura">
        <h2 id="titulo-assinatura" className="mb-2 flex items-center gap-2 font-semibold">
          <FileSignature className="size-5 text-primary" aria-hidden="true" /> Espelho de {nomeMes}
        </h2>
        {estado.sucesso && <div className="mb-3"><Aviso tipo="sucesso">{estado.sucesso}</Aviso></div>}
        {assinatura.decisao === "concordo" ? (
          <p className="text-sm">
            Você <strong>assinou eletronicamente</strong> em {assinatura.em}.
          </p>
        ) : (
          <p className="text-sm">
            Você <strong>não concordou</strong> em {assinatura.em}: “{assinatura.comentario}”. O RH vai analisar.
          </p>
        )}
      </section>
    );
  }

  return (
    <section className="rounded-xl border-2 border-primary bg-card p-5" aria-labelledby="titulo-assinatura">
      <h2 id="titulo-assinatura" className="mb-1 flex items-center gap-2 font-semibold">
        <FileSignature className="size-5 text-primary" aria-hidden="true" /> Assine o espelho de {nomeMes}
      </h2>
      <p className="mb-4 text-sm text-muted-foreground">A empresa fechou o mês. Confira os dias abaixo e diga se está tudo certo.</p>
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
        <input type="hidden" name="competencia" value={competencia} />
        <input type="hidden" name="decisao" value={modo} />
        <div role="radiogroup" aria-label="Sua resposta" className="grid grid-cols-2 gap-2">
          {(["concordo", "discordo"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={modo === m}
              onClick={() => setModo(m)}
              className={`min-h-11 cursor-pointer rounded-lg border px-3 text-sm font-semibold ${modo === m ? "border-primary bg-primary text-on-primary" : "border-border bg-card hover:bg-muted"}`}
            >
              {m === "concordo" ? "Está certo" : "Tem erro"}
            </button>
          ))}
        </div>
        {modo === "concordo" ? (
          <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-border px-3 py-2.5">
            <input type="checkbox" name="conferi" value="sim" className="mt-1 size-5 shrink-0 accent-[var(--marca)]" />
            <span className="text-sm">Conferi as minhas batidas, as horas e os totais deste mês.</span>
          </label>
        ) : (
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            O que está errado?
            <textarea name="comentario" rows={3} maxLength={500} placeholder="Ex.: dia 20 saí às 19h e não apareceu a hora extra." className="rounded-lg border border-border bg-card px-3 py-2 text-base font-normal" />
          </label>
        )}
        <Botao type="submit" carregando={pendente} textoCarregando="Registrando…">
          {modo === "concordo" ? "Assinar eletronicamente" : "Enviar para o RH"}
        </Botao>
        <p className="text-xs text-muted-foreground">Fica registrado o dia, a hora e o aparelho usado. Depois de enviada, a resposta não pode ser mudada.</p>
      </form>
    </section>
  );
}
