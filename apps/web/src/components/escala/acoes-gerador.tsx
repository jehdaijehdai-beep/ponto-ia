"use client";

import { Eraser, FileDown, Sparkles } from "lucide-react";
import { useState, useTransition } from "react";
import { apagarSugestoes, gerarEscalaAutomatica, type EstadoGerador } from "@/app/painel/escala/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";

export function AcoesGerador({ filial, mes, podeGerar }: { filial: string; mes: string; podeGerar: boolean }) {
  const [estado, setEstado] = useState<EstadoGerador>({});
  const [ocupado, iniciar] = useTransition();
  return (
    <div className="flex flex-col gap-2">
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {estado.sucesso && <Aviso tipo="sucesso">{estado.sucesso}</Aviso>}
      <div className="flex flex-wrap items-center gap-2">
        {podeGerar && (
          <>
            <Botao type="button" carregando={ocupado} textoCarregando="Gerando…" onClick={() => iniciar(async () => setEstado(await gerarEscalaAutomatica(filial, mes)))}>
              <Sparkles className="size-4" aria-hidden="true" /> Gerar escala automática
            </Botao>
            <Botao type="button" variante="fantasma" disabled={ocupado} onClick={() => iniciar(async () => setEstado(await apagarSugestoes(filial, mes)))}>
              <Eraser className="size-4" aria-hidden="true" /> Apagar sugestões do gerador
            </Botao>
          </>
        )}
        <a href={`/painel/escala/quadro?mes=${mes}&filial=${filial}`} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-semibold hover:bg-muted">
          <FileDown className="size-4" aria-hidden="true" /> Quadro dos domingos (PDF)
        </a>
      </div>
      {podeGerar && <p className="text-xs text-muted-foreground">O gerador completa as folgas que faltam (de hoje em diante), reveza os domingos e espalha as folgas para não faltar gente. As folgas marcadas à mão não mudam.</p>}
    </div>
  );
}
