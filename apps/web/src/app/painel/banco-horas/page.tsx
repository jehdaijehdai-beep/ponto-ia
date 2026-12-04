import { PiggyBank } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BotaoRecalcularEmpresa } from "@/components/banco-horas/botao-recalcular";
import { exigirPainel } from "@/lib/auth/dal";
import { diaNoFuso, formatarDia, somarDias } from "@/lib/batidas";
import { formatarMinutos } from "@/lib/jornada/regras";
import { carregarRegras, carregarSaldos } from "@/lib/jornada/servidor";

export const metadata: Metadata = { title: "Banco de horas" };

const ROTULO_PRAZO = { mes: "no mês", "6m": "em 6 meses", "12m": "em 12 meses" } as const;

function Valor({ v }: { v: number }) {
  return (
    <span className={`font-semibold tabular-nums ${v > 0 ? "text-green-800" : v < 0 ? "text-red-800" : "text-muted-foreground"}`}>
      {v > 0 ? "+" : ""}
      {formatarMinutos(v)}
    </span>
  );
}

/** Saldo do banco de horas de todos os funcionários (o RLS limita às filiais permitidas). */
export default async function PaginaBancoHoras() {
  const { supabase, empresa } = await exigirPainel();
  const [{ data: funcs }, saldos, regras] = await Promise.all([
    supabase.from("funcionarios").select("id, nome, cargo, ativo, filiais(nome)").eq("empresa_id", empresa.empresa_id).eq("ativo", true).order("nome"),
    carregarSaldos(supabase, empresa.empresa_id),
    carregarRegras(supabase, empresa.empresa_id),
  ]);
  const porFunc = new Map(saldos.map((s) => [s.funcionario_id, s]));
  const linhas = ((funcs ?? []) as unknown as { id: string; nome: string; cargo: string | null; filiais: { nome: string } | null }[]).map((f) => ({
    ...f,
    s: porFunc.get(f.id) ?? { saldo_antigo_min: 0, saldo_novo_min: 0, saldo_total_min: 0, a_vencer_30d_min: 0 },
  }));
  const credito = linhas.reduce((t, l) => t + Math.max(0, l.s.saldo_total_min), 0);
  const debito = linhas.reduce((t, l) => t + Math.min(0, l.s.saldo_total_min), 0);
  const ontem = somarDias(diaNoFuso(new Date()), -1);
  const podeRecalcular = ["dono", "admin", "rh"].includes(empresa.perfil);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-muted text-primary">
          <PiggyBank className="size-6" aria-hidden="true" />
        </span>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Banco de horas</h1>
          <p className="text-muted-foreground">
            Atualizado até ontem ({formatarDia(ontem, { day: "2-digit", month: "2-digit" })}) · compensação {ROTULO_PRAZO[regras.prazo_banco]} ·{" "}
            <Link href="/painel/adequacao#regras" className="font-medium underline">
              regras
            </Link>
          </p>
        </div>
      </div>
      {podeRecalcular && <BotaoRecalcularEmpresa />}
      </div>

      {regras.destino_saldo === "pagar" && (
        <p className="rounded-xl border border-orange-700/30 bg-orange-50 px-4 py-3 text-orange-900" role="status">
          Esta empresa paga as horas extras na folha (sem banco de horas): os saldos abaixo são só do período anterior.{" "}
          <Link href="/painel/adequacao#regras" className="font-semibold underline">
            Mudar nas regras
          </Link>
          .
        </p>
      )}

      <p className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm">
        O banco guarda o saldo de <strong>todos os meses</strong>. A conta de cada mês (extras − atrasos − faltas) está em{" "}
        <Link href="/painel/horas" className="font-semibold underline">
          Horas do mês
        </Link>
        : o saldo do mês de lá é o que entrou aqui.
      </p>

      <section aria-label="Resumo" className="grid grid-cols-2 gap-2 sm:gap-3">
        <div className="rounded-xl border border-border bg-card px-4 py-3">
          <p className="text-sm text-muted-foreground">Horas a compensar (crédito dos funcionários)</p>
          <p className="text-2xl font-bold tabular-nums text-green-800">{formatarMinutos(credito)}</p>
        </div>
        <div className="rounded-xl border border-border bg-card px-4 py-3">
          <p className="text-sm text-muted-foreground">Horas devidas pelos funcionários</p>
          <p className="text-2xl font-bold tabular-nums text-red-800">{formatarMinutos(-debito)}</p>
        </div>
      </section>

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Saldo do banco de horas por funcionário</caption>
          <thead className="border-b border-border bg-muted/50">
            <tr>
              <th scope="col" className="px-3 py-3 font-medium text-muted-foreground sm:px-4">Funcionário</th>
              <th scope="col" className="hidden px-3 py-3 text-right font-medium text-muted-foreground sm:table-cell">Até 15/12/2026</th>
              <th scope="col" className="hidden px-3 py-3 text-right font-medium text-muted-foreground sm:table-cell">Desde 16/12/2026</th>
              <th scope="col" className="hidden px-3 py-3 text-right font-medium text-muted-foreground md:table-cell">Vence em 30 dias</th>
              <th scope="col" className="px-3 py-3 text-right font-medium text-muted-foreground sm:px-4">Saldo</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {linhas.map((l) => (
              <tr key={l.id}>
                <th scope="row" className="px-3 py-2.5 text-left font-normal sm:px-4">
                  <Link href={`/painel/banco-horas/${l.id}`} className="font-semibold hover:underline">
                    {l.nome}
                  </Link>
                  <span className="block text-xs text-muted-foreground">{[l.cargo, l.filiais?.nome].filter(Boolean).join(" · ")}</span>
                </th>
                <td className="hidden px-3 py-2.5 text-right sm:table-cell">
                  <Valor v={l.s.saldo_antigo_min} />
                </td>
                <td className="hidden px-3 py-2.5 text-right sm:table-cell">
                  <Valor v={l.s.saldo_novo_min} />
                </td>
                <td className="hidden px-3 py-2.5 text-right tabular-nums md:table-cell">
                  <span className={l.s.a_vencer_30d_min > 0 ? "font-semibold text-orange-800" : "text-muted-foreground"}>{formatarMinutos(l.s.a_vencer_30d_min)}</span>
                </td>
                <td className="px-3 py-2.5 text-right sm:px-4">
                  <Valor v={l.s.saldo_total_min} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        Só entram dias encerrados, a partir do início do cálculo da empresa e da admissão de cada um, de funcionários com jornada cadastrada. O saldo de antes de 16/12/2026 fica separado, como pede a Portaria MTE 2.041/2026. Confira com o contador antes de pagar ou descontar.
      </p>
    </div>
  );
}
