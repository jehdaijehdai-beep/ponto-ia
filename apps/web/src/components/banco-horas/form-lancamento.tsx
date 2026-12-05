"use client";

import { useState } from "react";
import { lancarManual, type EstadoLancamento } from "@/app/painel/banco-horas/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";

const campo = "min-h-11 w-full min-w-0 rounded-lg border border-border bg-card px-3 text-base font-normal";

export function FormLancamento(props: { funcionario: string; hoje: string; temSaldoAntigo: boolean }) {
  const [versao, setVersao] = useState(0);
  const [mensagem, setMensagem] = useState<string>();
  return <Interno key={versao} {...props} mensagem={mensagem} aoSalvar={(m) => (setMensagem(m), setVersao((v) => v + 1))} />;
}

function Interno({ funcionario, hoje, temSaldoAntigo, mensagem, aoSalvar }: { funcionario: string; hoje: string; temSaldoAntigo: boolean; mensagem?: string; aoSalvar: (m: string) => void }) {
  const [tipo, setTipo] = useState<"pagamento" | "ajuste">("pagamento");
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoLancamento>(async (a, d) => {
    const r = await lancarManual(a, d);
    if (r.sucesso) aoSalvar(r.sucesso);
    return r;
  }, {});
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {mensagem && !estado.erro && <Aviso tipo="sucesso">{mensagem}</Aviso>}
      <input type="hidden" name="funcionario" value={funcionario} />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Tipo</legend>
        {(
          [
            ["pagamento", "Pagamento na folha", "As horas foram pagas como extra e saem do saldo."],
            ["ajuste", "Ajuste", "Correção combinada (crédito ou débito), sempre com motivo."],
          ] as const
        ).map(([v, r, a]) => (
          <label key={v} className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 ${tipo === v ? "border-primary bg-muted" : "border-border"}`}>
            <input type="radio" name="tipo" value={v} checked={tipo === v} onChange={() => setTipo(v)} className="mt-1 size-4 shrink-0 accent-[var(--marca)]" />
            <span>
              <span className="block text-sm font-semibold">{r}</span>
              <span className="block text-xs text-muted-foreground">{a}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {tipo === "ajuste" && (
        <p className="rounded-lg border border-orange-700/30 bg-orange-50 px-3 py-2 text-xs text-orange-900">
          As horas extras entram no banco sozinhas, pelo cálculo das batidas com a jornada. Não lance hora extra aqui: ela contaria duas vezes. Use o ajuste só
          para correções combinadas (ex.: saldo trazido de outro sistema).
        </p>
      )}
      {tipo === "ajuste" && (
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Sentido
          <select name="sinal" defaultValue="mais" className={campo}>
            <option value="mais">Crédito (+) para o funcionário</option>
            <option value="menos">Débito (−) do funcionário</option>
          </select>
        </label>
      )}
      <div className="grid grid-cols-2 gap-3">
        <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
          Horas
          <input name="horas" defaultValue="01:00" inputMode="numeric" placeholder="00:00" maxLength={6} className={`${campo} tabular-nums`} />
        </label>
        <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
          Data
          <input type="date" name="data" defaultValue={hoje} className={campo} />
        </label>
      </div>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        De qual saldo
        <select name="regime" defaultValue={temSaldoAntigo ? "ate_15_12_2026" : "novo"} className={campo}>
          <option value="ate_15_12_2026">Até 15/12/2026 (regra antiga)</option>
          <option value="novo">A partir de 16/12/2026</option>
        </select>
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Motivo
        <textarea name="motivo" rows={2} maxLength={300} required className="min-h-11 rounded-lg border border-border bg-card px-3 py-2 text-base font-normal" />
      </label>
      <Botao type="submit" carregando={pendente} textoCarregando="Lançando…" className="w-full sm:w-fit">
        Lançar
      </Botao>
      <p className="text-xs text-muted-foreground">O lançamento fica no extrato para sempre, com seu nome. Para corrigir, faça um ajuste no sentido contrário.</p>
    </form>
  );
}
