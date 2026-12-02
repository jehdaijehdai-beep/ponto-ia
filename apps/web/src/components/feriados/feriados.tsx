"use client";

import { useState, useTransition } from "react";
import { adotarFacultativo, criarFeriado, removerFeriado, type EstadoFeriado } from "@/app/painel/feriados/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { Campo } from "@/components/ui/campo";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";

const select = "min-h-11 w-full min-w-0 rounded-lg border border-border bg-card px-3 text-base";

export function FormFeriado({ filiais, ano }: { filiais: { id: string; nome: string }[]; ano: number }) {
  const [versao, setVersao] = useState(0);
  const [mensagem, setMensagem] = useState<string>();
  return <Interno key={versao} filiais={filiais} ano={ano} mensagem={mensagem} aoSalvar={(m) => (setMensagem(m), setVersao((v) => v + 1))} />;
}

function Interno({ filiais, ano, mensagem, aoSalvar }: { filiais: { id: string; nome: string }[]; ano: number; mensagem?: string; aoSalvar: (m: string) => void }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoFeriado>(async (a, d) => {
    const r = await criarFeriado(a, d);
    if (r.sucesso) aoSalvar(r.sucesso);
    return r;
  }, {});
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {mensagem && !estado.erro && <Aviso tipo="sucesso">{mensagem}</Aviso>}
      <Campo rotulo="Data" name="data" type="date" min={`${ano - 1}-01-01`} required />
      <Campo rotulo="Nome do feriado" name="descricao" placeholder="Ex.: Aniversário da cidade" maxLength={80} required autoComplete="off" />
      <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
        Vale para
        <select name="filial" defaultValue="" className={`${select} font-normal`}>
          <option value="">Empresa toda</option>
          {filiais.map((f) => (
            <option key={f.id} value={f.id}>
              Só a filial {f.nome}
            </option>
          ))}
        </select>
        <span className="text-xs font-normal text-muted-foreground">Use “só a filial” para feriado municipal de uma cidade diferente.</span>
      </label>
      <Botao type="submit" carregando={pendente} textoCarregando="Salvando…" className="w-full sm:w-fit">
        Cadastrar feriado
      </Botao>
    </form>
  );
}

/** Botão de ação de uma linha (adotar facultativo ou remover feriado local). */
export function AcaoFeriado({ id, acao }: { id: string; acao: "adotar" | "remover" }) {
  const [erro, setErro] = useState<string>();
  const [ocupado, iniciar] = useTransition();
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Botao
        type="button"
        variante={acao === "adotar" ? "secundario" : "fantasma"}
        carregando={ocupado}
        className="min-h-9 px-3 text-sm"
        aria-label={acao === "adotar" ? "Adotar como feriado na empresa" : "Remover feriado"}
        onClick={() =>
          iniciar(async () => {
            const r = acao === "adotar" ? await adotarFacultativo(id) : await removerFeriado(id);
            setErro(r.erro);
          })
        }
      >
        {acao === "adotar" ? "Adotar" : "Remover"}
      </Botao>
      {erro && (
        <span className="text-xs text-red-800" role="alert">
          {erro}
        </span>
      )}
    </span>
  );
}
