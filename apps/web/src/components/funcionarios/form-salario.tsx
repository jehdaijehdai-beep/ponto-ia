"use client";

import { useState } from "react";
import { salvarSalario, type EstadoFuncionario } from "@/app/painel/funcionarios/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";

const campo = "min-h-11 w-full min-w-0 rounded-lg border border-border bg-card px-3 text-base font-normal";

export function FormSalario(props: { funcionarioId: string; hoje: string; atual: number | null }) {
  const [versao, setVersao] = useState(0);
  const [mensagem, setMensagem] = useState<string>();
  return <Interno key={versao} {...props} mensagem={mensagem} aoSalvar={(m) => (setMensagem(m), setVersao((v) => v + 1))} />;
}

function Interno({ funcionarioId, hoje, atual, mensagem, aoSalvar }: { funcionarioId: string; hoje: string; atual: number | null; mensagem?: string; aoSalvar: (m: string) => void }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoFuncionario>(async (a, d) => {
    const r = await salvarSalario(a, d);
    if (r.sucesso) aoSalvar(r.sucesso);
    return r;
  }, {});
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {mensagem && !estado.erro && <Aviso tipo="sucesso">{mensagem}</Aviso>}
      <input type="hidden" name="funcionario" value={funcionarioId} />
      <div className="grid grid-cols-2 gap-3">
        <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
          Salário mensal (R$)
          <input
            name="salario"
            inputMode="decimal"
            autoComplete="off"
            placeholder="2.100,00"
            defaultValue={atual ? atual.toLocaleString("pt-BR", { minimumFractionDigits: 2 }) : ""}
            maxLength={14}
            className={`${campo} tabular-nums`}
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
          Vale a partir de
          <input type="date" name="vigente_desde" defaultValue={hoje} className={campo} />
        </label>
      </div>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Observação (opcional)
        <input name="observacao" maxLength={200} placeholder="Ex.: reajuste da convenção" className={campo} />
      </label>
      <Botao type="submit" carregando={pendente} textoCarregando="Salvando…" className="w-full sm:w-fit">
        Salvar salário
      </Botao>
    </form>
  );
}
