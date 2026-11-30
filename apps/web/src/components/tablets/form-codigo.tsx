"use client";

import { Tablet } from "lucide-react";
import { useEffect, useState } from "react";
import { gerarCodigo, type EstadoTablet } from "@/app/painel/tablets/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { Campo } from "@/components/ui/campo";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";

function Contagem({ ate }: { ate: string }) {
  const [resta, setResta] = useState(() => Math.max(0, new Date(ate).getTime() - Date.now()));
  useEffect(() => {
    const id = setInterval(() => setResta(Math.max(0, new Date(ate).getTime() - Date.now())), 1000);
    return () => clearInterval(id);
  }, [ate]);
  if (resta === 0) return <span className="font-semibold text-destructive">Código expirado. Gere outro.</span>;
  const m = Math.floor(resta / 60000);
  const s = Math.floor((resta % 60000) / 1000);
  return (
    <span>
      Expira em{" "}
      <strong className="tabular-nums">
        {m}:{String(s).padStart(2, "0")}
      </strong>
    </span>
  );
}

export function FormCodigoTablet({ filiais, enderecoQuiosque }: { filiais: { id: string; nome: string }[]; enderecoQuiosque: string }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoTablet>(gerarCodigo, {});

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {estado.codigo && estado.expiraEm && (
        <div className="rounded-xl border-2 border-primary bg-muted p-4" role="status">
          <p className="text-sm font-semibold">Código de conexão</p>
          <p className="my-2 font-mono text-4xl font-bold tracking-[0.25em]">{estado.codigo}</p>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            <li>
              No tablet, abra <strong className="break-all text-foreground">{enderecoQuiosque}</strong>
            </li>
            <li>Digite o código acima e toque em Conectar.</li>
          </ol>
          <p className="mt-2 text-sm">
            <Contagem ate={estado.expiraEm} /> · uso único
          </p>
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="filial-tablet" className="text-sm font-medium">
          Filial onde o tablet vai ficar
        </label>
        <select
          id="filial-tablet"
          name="filial"
          defaultValue={filiais.length === 1 ? filiais[0].id : ""}
          className="min-h-11 rounded-lg border border-border bg-card px-3 text-base"
        >
          <option value="" disabled>
            Escolha…
          </option>
          {filiais.map((f) => (
            <option key={f.id} value={f.id}>
              {f.nome}
            </option>
          ))}
        </select>
      </div>
      <Campo rotulo="Nome do tablet" name="nome" placeholder="Ex.: Entrada principal" maxLength={60} autoComplete="off" />
      <Botao type="submit" carregando={pendente} textoCarregando="Gerando…">
        <Tablet className="size-4" aria-hidden="true" /> Gerar código de conexão
      </Botao>
    </form>
  );
}
