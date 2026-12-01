"use client";

import { useState } from "react";
import { salvarRegras, type EstadoJornada } from "@/app/painel/jornada/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";

type Props = {
  inicial: { atividade: "comercio" | "outras"; norma_coletiva_8h24: boolean; regime_compensatorio_cct: boolean; destino_saldo: "banco" | "pagar" | "misto" };
};

function Opcao({ nome, valor, onChange, titulo, descricao }: { nome: string; valor: boolean; onChange: (v: boolean) => void; titulo: string; descricao: string }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-border px-3 py-2.5">
      <input type="checkbox" checked={valor} onChange={(e) => onChange(e.target.checked)} className="mt-1 size-5 shrink-0 accent-[var(--marca)]" />
      <input type="hidden" name={nome} value={valor ? "sim" : "nao"} />
      <span>
        <span className="block text-sm font-semibold">{titulo}</span>
        <span className="block text-sm text-muted-foreground">{descricao}</span>
      </span>
    </label>
  );
}

export function FormRegras({ inicial }: Props) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoJornada>(salvarRegras, {});
  const [cct8h24, setCct8h24] = useState(inicial.norma_coletiva_8h24);
  const [compensatorio, setCompensatorio] = useState(inicial.regime_compensatorio_cct);

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3" noValidate>
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {estado.sucesso && <Aviso tipo="sucesso">{estado.sucesso}</Aviso>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
          Atividade da empresa
          <select name="atividade" defaultValue={inicial.atividade} className="min-h-11 w-full min-w-0 rounded-lg border border-border bg-card px-3 font-normal">
            <option value="comercio">Comércio (domingo 1x/3 semanas)</option>
            <option value="outras">Outras atividades (domingo 1x/4 semanas)</option>
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
          Saldo positivo de horas vai para
          <select name="destino_saldo" defaultValue={inicial.destino_saldo} className="min-h-11 w-full min-w-0 rounded-lg border border-border bg-card px-3 font-normal">
            <option value="banco">Banco de horas</option>
            <option value="pagar">Pagar como hora extra</option>
            <option value="misto">Misto (parte banco, parte paga)</option>
          </select>
        </label>
      </div>
      <Opcao
        nome="norma_coletiva_8h24"
        valor={cct8h24}
        onChange={setCct8h24}
        titulo="A convenção/acordo coletivo autoriza jornada de até 8h24 (42h em 5 dias)"
        descricao="EC 141, art. 7º. Vale só até 15/12/2027. Sem isso, acima de 8h por dia é hora extra."
      />
      <Opcao
        nome="regime_compensatorio_cct"
        valor={compensatorio}
        onChange={setCompensatorio}
        titulo="A convenção/acordo coletivo prevê regime compensatório de folgas"
        descricao="Permite escala diferente da 5x2 (ex.: 6x1) com média de 2 folgas por semana no mês e no máximo 6 dias seguidos (CF art. 7º §2º; Portaria 2.041 art. 4º)."
      />
      <Botao type="submit" carregando={pendente} textoCarregando="Salvando…" className="w-full sm:w-fit">
        Salvar regras
      </Botao>
    </form>
  );
}
