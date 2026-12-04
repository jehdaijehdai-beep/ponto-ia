"use client";

import { useState } from "react";
import { salvarRegras, type EstadoJornada } from "@/app/painel/jornada/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";

type Props = {
  inicial: {
    atividade: "comercio" | "outras";
    norma_coletiva_8h24: boolean;
    regime_compensatorio_cct: boolean;
    destino_saldo: "banco" | "pagar";
    prazo_banco: "mes" | "6m" | "12m";
    perc_extra_util: number;
    perc_extra_repouso: number;
    tolerancia_marcacao_min: number;
    tolerancia_dia_min: number;
    divisor_convencao: number | null;
    inicio_apuracao: string | null;
    calculo_dsr: "portaria" | "dias_uteis";
  };
  podeEditar: boolean;
};

const caixa = "min-h-11 w-full min-w-0 rounded-lg border border-border bg-card px-3 font-normal disabled:opacity-60";

function Opcao({ nome, valor, onChange, titulo, descricao, disabled }: { nome: string; valor: boolean; onChange: (v: boolean) => void; titulo: string; descricao: string; disabled: boolean }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-border px-3 py-2.5">
      <input type="checkbox" checked={valor} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-1 size-5 shrink-0 accent-[var(--marca)]" />
      <input type="hidden" name={nome} value={valor ? "sim" : "nao"} />
      <span>
        <span className="block text-sm font-semibold">{titulo}</span>
        <span className="block text-sm text-muted-foreground">{descricao}</span>
      </span>
    </label>
  );
}

function Numero({ nome, rotulo, ajuda, valor, min, max, sufixo, disabled, opcional }: { nome: string; rotulo: string; ajuda: string; valor: number | null; min: number; max: number; sufixo: string; disabled: boolean; opcional?: boolean }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
      {rotulo}
      <span className="flex items-center gap-2">
        <input type="number" name={nome} defaultValue={valor ?? ""} min={min} max={max} step={1} required={!opcional} disabled={disabled} inputMode="numeric" className={`${caixa} tabular-nums`} />
        <span className="shrink-0 text-muted-foreground">{sufixo}</span>
      </span>
      <span className="text-xs font-normal text-muted-foreground">{ajuda}</span>
    </label>
  );
}

function Grupo({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-3 border-t border-border pt-4 first:border-t-0 first:pt-0">
      <legend className="mb-1 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{titulo}</legend>
      {children}
    </fieldset>
  );
}

export function FormRegras({ inicial, podeEditar }: Props) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoJornada>(salvarRegras, {});
  const [cct8h24, setCct8h24] = useState(inicial.norma_coletiva_8h24);
  const [compensatorio, setCompensatorio] = useState(inicial.regime_compensatorio_cct);
  const [destino, setDestino] = useState(inicial.destino_saldo);
  const off = !podeEditar;

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5" noValidate>
      {!podeEditar && <Aviso tipo="info">Só o dono ou um administrador altera as regras. Você pode consultar.</Aviso>}

      <Grupo titulo="Atividade e convenção coletiva">
        <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
          Atividade da empresa
          <select name="atividade" defaultValue={inicial.atividade} disabled={off} className={caixa}>
            <option value="comercio">Comércio (domingo de folga 1x a cada 3 semanas)</option>
            <option value="outras">Outras atividades (domingo de folga 1x a cada 4 semanas)</option>
          </select>
        </label>
        <Opcao
          nome="norma_coletiva_8h24"
          valor={cct8h24}
          onChange={setCct8h24}
          disabled={off}
          titulo="A convenção/acordo coletivo autoriza jornada de até 8h24 (42h em 5 dias)"
          descricao="EC 141, art. 7º. Vale só até 15/12/2027. Sem isso, acima de 8h por dia é hora extra."
        />
        <Opcao
          nome="regime_compensatorio_cct"
          valor={compensatorio}
          onChange={setCompensatorio}
          disabled={off}
          titulo="A convenção/acordo coletivo prevê regime compensatório de folgas"
          descricao="Permite escala diferente da 5x2 (ex.: 6x1) com média de 2 folgas por semana no mês e no máximo 6 dias seguidos (CF art. 7º §2º; Portaria 2.041 art. 4º)."
        />
      </Grupo>

      <Grupo titulo="Horas extras e banco de horas">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
            Horas a mais do dia vão para
            <select name="destino_saldo" value={destino} onChange={(e) => setDestino(e.target.value as "banco" | "pagar")} disabled={off} className={caixa}>
              <option value="banco">Banco de horas (compensa com folga)</option>
              <option value="pagar">Pagamento na folha (sem banco de horas)</option>
            </select>
            <span className="text-xs font-normal text-muted-foreground">
              {destino === "banco" ? "Extras entram como crédito; atrasos e faltas, como débito." : "Extras são pagas todo mês; atrasos e faltas aparecem para desconto."}
            </span>
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
            Prazo para compensar o banco
            <select name="prazo_banco" defaultValue={inicial.prazo_banco} disabled={off || destino === "pagar"} className={caixa}>
              <option value="mes">No mesmo mês (acordo tácito ou individual)</option>
              <option value="6m">Em até 6 meses (acordo individual escrito)</option>
              <option value="12m">Em até 12 meses (convenção/acordo coletivo)</option>
            </select>
            <span className="text-xs font-normal text-muted-foreground">CLT art. 59 §§2º, 5º e 6º. O que vencer sem folga vira pagamento.</span>
          </label>
          {destino === "pagar" && <input type="hidden" name="prazo_banco" value={inicial.prazo_banco} />}
          <Numero nome="perc_extra_util" rotulo="Adicional da hora extra em dia normal" ajuda="Mínimo de 50% pela Constituição; a convenção pode prever mais." valor={inicial.perc_extra_util} min={50} max={200} sufixo="%" disabled={off} />
          <Numero nome="perc_extra_repouso" rotulo="Adicional em folga ou feriado trabalhado" ajuda="Sem folga compensatória, o padrão é 100% (pagamento em dobro)." valor={inicial.perc_extra_repouso} min={100} max={300} sufixo="%" disabled={off} />
          <Numero nome="divisor_convencao" rotulo="Divisor da convenção (opcional)" ajuda="Deixe em branco para usar o legal: 220, depois 210 e 200 (EC 141). Só preencha se a convenção prevê um menor." valor={inicial.divisor_convencao} min={100} max={220} sufixo="horas" disabled={off} opcional />
          <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
            Reflexo das extras no DSR
            <select name="calculo_dsr" defaultValue={inicial.calculo_dsr} disabled={off} className={caixa}>
              <option value="portaria">1/6 das extras (Portaria MTE 2.041/2026)</option>
              <option value="dias_uteis">Extras ÷ dias úteis × domingos e feriados</option>
            </select>
            <span className="text-xs font-normal text-muted-foreground">Só muda a estimativa em R$ das extras pagas. Use a mesma conta do seu contador.</span>
          </label>
        </div>
      </Grupo>

      <Grupo titulo="Tolerância de atraso e saída antecipada">
        <div className="grid gap-3 sm:grid-cols-2">
          <Numero nome="tolerancia_marcacao_min" rotulo="Por batida" ajuda="Até 5 minutos em cada batida não contam (CLT art. 58 §1º)." valor={inicial.tolerancia_marcacao_min} min={0} max={5} sufixo="min" disabled={off} />
          <Numero nome="tolerancia_dia_min" rotulo="Por dia" ajuda="Somando o dia, até 10 minutos não contam (CLT art. 58 §1º)." valor={inicial.tolerancia_dia_min} min={0} max={10} sufixo="min" disabled={off} />
        </div>
      </Grupo>

      <Grupo titulo="Início do cálculo">
        <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium sm:max-w-sm">
          Calcular faltas, extras e banco a partir de
          <input type="date" name="inicio_apuracao" defaultValue={inicial.inicio_apuracao ?? ""} disabled={off} className={caixa} />
          <span className="text-xs font-normal text-muted-foreground">
            {inicial.inicio_apuracao
              ? "Preenchido sozinho no dia da primeira batida. Antes dessa data nada é contado (nem falta)."
              : "Fica em branco até a primeira batida no tablet; aí é preenchido sozinho."}{" "}
            A data de admissão de cada funcionário também é respeitada.
          </span>
        </label>
      </Grupo>

      <div aria-live="polite" className="flex flex-col gap-2 empty:hidden">
        {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
        {estado.sucesso && <Aviso tipo="sucesso">{estado.sucesso}</Aviso>}
      </div>
      {podeEditar && (
        <Botao type="submit" carregando={pendente} textoCarregando="Salvando e recalculando…" className="w-full sm:w-fit">
          Salvar regras
        </Botao>
      )}
    </form>
  );
}
