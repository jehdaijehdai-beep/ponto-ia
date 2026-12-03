import { AlertTriangle, Banknote, ChevronLeft, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { exigirPerfil, VEEM_RELATORIOS } from "@/lib/auth/dal";
import { diaNoFuso, MES_REGEX } from "@/lib/batidas";
import { custoPeriodo, type CustoPeriodo } from "@/lib/jornada/custos";
import { formatarMinutos, formatarReais } from "@/lib/jornada/regras";
import { carregarRegras, carregarRemuneracoes } from "@/lib/jornada/servidor";

export const metadata: Metadata = { title: "Horas extras" };

function mesVizinho(mes: string, n: number) {
  const [a, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** Horas extras do mês e custo estimado em R$ (dias já encerrados). Só dono/admin/RH: usa o salário. */
export default async function PaginaHorasExtras({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { supabase, empresa } = await exigirPerfil(VEEM_RELATORIOS);
  const mesAtual = diaNoFuso(new Date()).slice(0, 7);
  const { mes: mesParam } = await searchParams;
  const mes = mesParam && MES_REGEX.test(mesParam) && mesParam <= mesAtual ? mesParam : mesAtual;
  const primeiro = `${mes}-01`;
  const ultimo = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);

  const [{ data: funcs }, { data: dias }, { data: lancs }, salarios, regras] = await Promise.all([
    supabase.from("funcionarios").select("id, nome, cargo, filiais(nome)").eq("empresa_id", empresa.empresa_id).eq("ativo", true).order("nome"),
    supabase.from("apuracao_diaria").select("funcionario_id, data, extra_min, extra_repouso_min, noturno_min").eq("empresa_id", empresa.empresa_id).gte("data", primeiro).lte("data", ultimo),
    supabase
      .from("banco_horas_lancamentos")
      .select("funcionario_id, data, minutos, tipo")
      .eq("empresa_id", empresa.empresa_id)
      .in("tipo", ["vencimento", "pagamento"])
      .gte("data", primeiro)
      .lte("data", ultimo),
    carregarRemuneracoes(supabase, empresa.empresa_id),
    carregarRegras(supabase, empresa.empresa_id),
  ]);

  const linhas = ((funcs ?? []) as unknown as { id: string; nome: string; cargo: string | null; filiais: { nome: string } | null }[]).map((f) => {
    const c = custoPeriodo(
      (dias ?? []).filter((d) => d.funcionario_id === f.id).map((d) => ({ data: d.data, extraMin: d.extra_min, extraRepousoMin: d.extra_repouso_min, noturnoMin: d.noturno_min })),
      (lancs ?? []).filter((l) => l.funcionario_id === f.id),
      salarios.filter((s) => s.funcionario_id === f.id),
      regras,
    );
    return { ...f, c, temSalario: salarios.some((s) => s.funcionario_id === f.id) };
  });
  const soma = (k: keyof CustoPeriodo) => linhas.reduce((t, l) => t + (l.c[k] as number), 0);
  const semSalario = linhas.filter((l) => !l.temSalario && (l.c.extraMin || l.c.extraRepousoMin || l.c.noturnoMin || l.c.bancoPagoMin));
  const pagaNaFolha = regras.destino_saldo === "pagar";
  const nomeMes = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${primeiro}T12:00:00Z`));

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-muted text-primary">
            <Banknote className="size-6" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Horas extras</h1>
            <p className="text-muted-foreground">
              {pagaNaFolha ? "A empresa paga as extras na folha." : "As extras vão para o banco de horas; na folha entra o que venceu ou foi pago do banco."} Dias já encerrados.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link href={`?mes=${mesVizinho(mes, -1)}`} aria-label="Mês anterior" className="flex size-11 items-center justify-center rounded-lg border border-border bg-card hover:bg-muted">
            <ChevronLeft className="size-5" aria-hidden="true" />
          </Link>
          <span className="min-w-32 text-center font-semibold first-letter:uppercase sm:min-w-40">{nomeMes}</span>
          {mes >= mesAtual ? (
            <span className="flex size-11 items-center justify-center rounded-lg border border-border opacity-40" aria-hidden="true">
              <ChevronRight className="size-5" />
            </span>
          ) : (
            <Link href={`?mes=${mesVizinho(mes, 1)}`} aria-label="Próximo mês" className="flex size-11 items-center justify-center rounded-lg border border-border bg-card hover:bg-muted">
              <ChevronRight className="size-5" aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>

      <section aria-label="Resumo do mês" className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-card px-3 py-2.5 sm:px-4 sm:py-3">
          <p className="text-xs text-muted-foreground sm:text-sm">Horas extras</p>
          <p className="text-xl font-bold tabular-nums sm:text-2xl">{formatarMinutos(soma("extraMin") + soma("extraRepousoMin"))}</p>
          <p className="text-xs text-muted-foreground">{formatarMinutos(soma("extraRepousoMin"))} em folga/feriado</p>
        </div>
        <div className="rounded-xl border border-border bg-card px-3 py-2.5 sm:px-4 sm:py-3">
          <p className="text-xs text-muted-foreground sm:text-sm">Valor das extras</p>
          <p className="text-xl font-bold tabular-nums sm:text-2xl">{formatarReais(soma("valorExtras"))}</p>
          <p className="text-xs text-muted-foreground">{pagaNaFolha ? "a pagar na folha" : "se fossem pagas (estão no banco)"}</p>
        </div>
        <div className="rounded-xl border border-border bg-card px-3 py-2.5 sm:px-4 sm:py-3">
          <p className="text-xs text-muted-foreground sm:text-sm">Do banco para a folha</p>
          <p className="text-xl font-bold tabular-nums sm:text-2xl">{formatarReais(soma("valorBancoPago"))}</p>
          <p className="text-xs text-muted-foreground">{formatarMinutos(soma("bancoPagoMin"))} vencidas ou pagas</p>
        </div>
        <div className="rounded-xl border border-primary/40 bg-card px-3 py-2.5 sm:px-4 sm:py-3">
          <p className="text-xs text-muted-foreground sm:text-sm">Estimativa na folha</p>
          <p className="text-xl font-bold tabular-nums text-primary sm:text-2xl">{formatarReais(soma("valorFolha"))}</p>
          <p className="text-xs text-muted-foreground">com noturno e reflexo no DSR</p>
        </div>
      </section>

      {semSalario.length > 0 && (
        <div className="flex flex-wrap items-start gap-3 rounded-xl border border-orange-700/30 bg-orange-50 px-4 py-3 text-orange-900" role="status">
          <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <p className="min-w-0 flex-1">
            {semSalario.length} funcionário(s) com horas extras sem salário cadastrado — o valor deles não entra na conta:{" "}
            {semSalario.map((l, i) => (
              <span key={l.id}>
                {i > 0 && ", "}
                <Link href={`/painel/funcionarios/${l.id}#titulo-salario`} className="font-semibold underline">
                  {l.nome}
                </Link>
              </span>
            ))}
            .
          </p>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Horas extras e valores por funcionário em {nomeMes}</caption>
          <thead className="border-b border-border bg-muted/50">
            <tr>
              <th scope="col" className="px-3 py-3 font-medium text-muted-foreground sm:px-4">Funcionário</th>
              <th scope="col" className="px-2 py-3 text-right font-medium text-muted-foreground">
                Extras <span className="hidden sm:inline">{regras.perc_extra_util}%</span>
              </th>
              <th scope="col" className="hidden px-2 py-3 text-right font-medium text-muted-foreground sm:table-cell">Extras {regras.perc_extra_repouso}%</th>
              <th scope="col" className="hidden px-2 py-3 text-right font-medium text-muted-foreground md:table-cell">Noturno</th>
              <th scope="col" className="hidden px-2 py-3 text-right font-medium text-muted-foreground md:table-cell">Do banco</th>
              <th scope="col" className="px-3 py-3 text-right font-medium text-muted-foreground sm:px-4">Na folha</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {linhas.map((l) => (
              <tr key={l.id}>
                <th scope="row" className="px-3 py-2.5 text-left font-normal sm:px-4">
                  <Link href={`/painel/batidas/funcionario/${l.id}?mes=${mes}`} className="font-semibold hover:underline">
                    {l.nome}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    {[l.cargo, l.filiais?.nome].filter(Boolean).join(" · ")}
                    {!l.temSalario && " · sem salário"}
                  </span>
                </th>
                <td className="px-2 py-2.5 text-right tabular-nums">
                  {formatarMinutos(l.c.extraMin)}
                  <span className="block text-xs text-muted-foreground sm:hidden">+{formatarMinutos(l.c.extraRepousoMin)} folga</span>
                </td>
                <td className="hidden px-2 py-2.5 text-right tabular-nums sm:table-cell">{formatarMinutos(l.c.extraRepousoMin)}</td>
                <td className="hidden px-2 py-2.5 text-right tabular-nums md:table-cell">{formatarMinutos(l.c.noturnoMin)}</td>
                <td className="hidden px-2 py-2.5 text-right tabular-nums md:table-cell">{formatarMinutos(l.c.bancoPagoMin)}</td>
                <td className="px-3 py-2.5 text-right font-semibold tabular-nums sm:px-4">{l.temSalario ? formatarReais(l.c.valorFolha) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        Estimativa para conferência: salário-hora pelo divisor da data (220 até 15/12/2026, 210 até 15/12/2027, depois 200), extras com {regras.perc_extra_util}% em dia normal e {regras.perc_extra_repouso}% em
        folga/feriado, adicional noturno de 20% e reflexo de 1/6 no DSR. Confira com o contador antes de lançar na folha.
      </p>
    </div>
  );
}
