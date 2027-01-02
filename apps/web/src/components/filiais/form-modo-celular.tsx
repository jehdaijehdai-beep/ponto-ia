"use client";

import { MapPinned, Route } from "lucide-react";
import { salvarModoCelular, type EstadoFilial } from "@/app/painel/filiais/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";

const OPCOES = [
  {
    valor: "area",
    icone: MapPinned,
    titulo: "No local da filial",
    texto: "Para lojas e escritórios. O sistema confere se a pessoa estava dentro da área da filial; fora dela a batida vale e fica marcada para conferir.",
  },
  {
    valor: "externo",
    icone: Route,
    titulo: "Trabalho externo",
    texto: "Para vendas externas, visitas e entregas. Não confere área: só registra onde a batida foi feita.",
  },
] as const;

/** Regra da empresa para a batida pelo celular (cada funcionário pode ter uma exceção no cadastro). */
export function FormModoCelular({ modo }: { modo: "area" | "externo" }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoFilial>(salvarModoCelular, {});
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {estado.sucesso && <Aviso tipo="sucesso">{estado.sucesso}</Aviso>}
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">Como a batida pelo celular funciona</legend>
        {OPCOES.map(({ valor, icone: Icone, titulo, texto }) => (
          <label key={valor} className="flex cursor-pointer gap-3 rounded-lg border border-border p-3 has-[:checked]:border-primary has-[:checked]:bg-muted">
            <input type="radio" name="modo" value={valor} defaultChecked={modo === valor} className="mt-1 size-4 accent-[var(--color-primary)]" />
            <span className="text-sm">
              <strong className="flex items-center gap-2 text-base">
                <Icone className="size-4 text-primary" aria-hidden="true" /> {titulo}
              </strong>
              {texto}
            </span>
          </label>
        ))}
      </fieldset>
      <Botao type="submit" carregando={pendente} className="self-start">
        Salvar
      </Botao>
    </form>
  );
}
