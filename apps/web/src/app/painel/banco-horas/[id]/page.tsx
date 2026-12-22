import { ArrowLeft, ChevronLeft, ChevronRight, PiggyBank } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormLancamento } from "@/components/banco-horas/form-lancamento";
import { exigirPainel } from "@/lib/auth/dal";
import { diaNoFuso, formatarDia, MES_REGEX } from "@/lib/batidas";
import { resumirExtrato, ROTULO_LANCAMENTO } from "@/lib/jornada/banco";
import { formatarMinutos } from "@/lib/jornada/regras";
import { carregarExtrato, carregarRegras, carregarSaldos } from "@/lib/jornada/servidor";

export const metadata: Metadata = { title: "Extrato do banco de horas" };

const sinal = (m: number) => `${m > 0 ? "+" : ""}${formatarMinutos(m)}`;
const cor = (m: number) => (m > 0 ? "text-green-800" : m < 0 ? "text-red-800" : "text-muted-foreground");

function mesVizinho(mes: string, n: number) {
  const [a, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** Extrato completo do banco de horas de um funcionário, mês a mês, com saldo corrido. */
export default async function ExtratoBancoHoras({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ mes?: string; detalhe?: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, empresa } = await exigirPainel();
  const hoje = diaNoFuso(new Date());
  const mesAtual = hoje.slice(0, 7);
  const { mes: mesParam, detalhe: detalheParam } = await searchParams;
  const detalhe = detalheParam === "1";
  const mes = mesParam && MES_REGEX.test(mesParam) && mesParam <= mesAtual ? mesParam : mesAtual;
  const primeiro = `${mes}-01`;
  const ultimo = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);

  const { data: f } = await supabase.from("funcionarios").select("id, nome, cargo").eq("id", id).eq("empresa_id", empresa.empresa_id).maybeSingle();
  if (!f) notFound();

  const [saldos, extrato, regras, { data: anteriores }] = await Promise.all([
    carregarSaldos(supabase, empresa.empresa_id, f.id),
    carregarExtrato(supabase, f.id, primeiro, ultimo),
    carregarRegras(supabase, empresa.empresa_id),
    supabase.from("banco_horas_lancamentos").select("minutos").eq("funcionario_id", f.id).lt("data", primeiro),
  ]);
  const s = saldos[0] ?? { saldo_antigo_min: 0, saldo_novo_min: 0, saldo_total_min: 0, a_vencer_30d_min: 0 };
  const saldoAnterior = (anteriores ?? []).reduce((t, l) => t + (l.minutos as number), 0);
  // Por padrão o dia aparece com o resultado final; "ver cada lançamento" mostra tudo como foi gravado.
  const visiveis = detalhe ? extrato.map((l) => ({ ...l, partes: 1 })) : resumirExtrato(extrato);
  const linhas = visiveis.map((l, i) => ({ ...l, corrido: saldoAnterior + visiveis.slice(0, i + 1).reduce((t, x) => t + x.minutos, 0) }));
  const movimento = extrato.reduce((t, l) => t + l.minutos, 0);
  const corrido = saldoAnterior + movimento;
  const gere = ["dono", "admin", "rh"].includes(empresa.perfil);
  const nomeMes = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${primeiro}T12:00:00Z`));

  return (
    <div className="flex flex-col gap-5">
      <Link href="/painel/banco-horas" className="inline-flex min-h-11 w-fit items-center gap-2 rounded text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Voltar para o banco de horas
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-muted text-primary">
            <PiggyBank className="size-6" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight">{f.nome}</h1>
            <p className="text-muted-foreground">
              Extrato do banco de horas{f.cargo ? ` · ${f.cargo}` : ""} ·{" "}
              <Link href={`/painel/batidas/funcionario/${f.id}?mes=${mes}`} className="underline">
                ver batidas
              </Link> ·{" "}
              <Link href={`/painel/horas?mes=${mes}`} className="underline">
                horas do mês
              </Link>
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

      <section aria-label="Saldos de hoje" className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        {(
          [
            ["Saldo total hoje", s.saldo_total_min, "positivo = crédito do funcionário"],
            ["Até 15/12/2026", s.saldo_antigo_min, "regra antiga (separado)"],
            ["A partir de 16/12/2026", s.saldo_novo_min, "regra nova"],
            ["Vence em 30 dias", s.a_vencer_30d_min, "se não compensar, vira hora extra paga"],
          ] as const
        ).map(([t, v, n], i) => (
          <div key={t} className="rounded-xl border border-border bg-card px-3 py-2.5 sm:px-4 sm:py-3">
            <p className="text-xs leading-tight text-muted-foreground sm:text-sm">{t}</p>
            <p className={`text-xl font-bold tabular-nums sm:text-2xl ${i === 3 ? (v > 0 ? "text-orange-800" : "text-muted-foreground") : cor(v)}`}>{i === 3 ? formatarMinutos(v) : sinal(v)}</p>
            <p className="text-xs leading-tight text-muted-foreground">{n}</p>
          </div>
        ))}
      </section>

      <div className={`grid gap-5 [&>*]:min-w-0 ${gere ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]" : ""}`}>
        <section aria-labelledby="t-extrato" className="rounded-xl border border-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <h2 id="t-extrato" className="font-semibold first-letter:uppercase">
              Extrato de {nomeMes}
            </h2>
            <Link
              href={`/painel/banco-horas/${f.id}?mes=${mes}${detalhe ? "" : "&detalhe=1"}`}
              className="inline-flex min-h-11 items-center rounded text-sm font-medium text-primary underline-offset-4 hover:underline"
            >
              {detalhe ? "Ver um resultado por dia" : "Ver cada lançamento"}
            </Link>
          </div>
          <div className="flex justify-between border-b border-border bg-muted/40 px-4 py-2 text-sm">
            <span>Saldo anterior</span>
            <span className={`font-semibold tabular-nums ${cor(saldoAnterior)}`}>{sinal(saldoAnterior)}</span>
          </div>
          {linhas.length ? (
            <ul className="divide-y divide-border text-sm">
              {linhas.map((l) => (
                <li key={l.id} className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-start gap-x-2 px-4 py-2.5 sm:grid-cols-[3.5rem_minmax(0,1fr)_5rem_5rem]">
                  <span className="font-semibold tabular-nums">{formatarDia(l.data, { day: "2-digit", month: "2-digit" })}</span>
                  <span className="min-w-0">
                    <span className="font-medium">{ROTULO_LANCAMENTO[l.tipo] ?? l.tipo}</span>
                    <span className="text-muted-foreground">
                      {" · "}
                      {l.origem === "manual" ? "manual" : "automático"}
                      {l.regime === "ate_15_12_2026" ? " · regra antiga" : ""}
                    </span>
                    {l.motivo && <span className="block text-xs text-muted-foreground">{l.motivo}</span>}
                  </span>
                  <span className={`text-right font-semibold tabular-nums ${cor(l.minutos)}`}>{sinal(l.minutos)}</span>
                  <span className={`col-start-3 text-right text-xs tabular-nums sm:col-start-auto sm:text-sm ${cor(l.corrido)}`} title="Saldo depois do lançamento">
                    {sinal(l.corrido)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-4 py-6 text-center text-muted-foreground">Nenhum lançamento neste mês.</p>
          )}
          <div className="flex justify-between border-t border-border bg-muted/40 px-4 py-2 text-sm">
            <span>
              Movimento do mês <span className={`font-semibold tabular-nums ${cor(movimento)}`}>{sinal(movimento)}</span>
            </span>
            <span>
              Saldo final <span className={`font-semibold tabular-nums ${cor(corrido)}`}>{sinal(corrido)}</span>
            </span>
          </div>
        </section>

        {gere && (
          <section aria-labelledby="t-lancar" className="h-fit rounded-xl border border-border bg-card p-5">
            <h2 id="t-lancar" className="mb-4 text-lg font-semibold">
              Lançamento manual
            </h2>
            {regras.destino_saldo === "pagar" && <p className="mb-3 text-sm text-orange-900">Esta empresa paga as extras na folha; normalmente não há banco de horas.</p>}
            <FormLancamento funcionario={f.id} hoje={hoje} temSaldoAntigo={s.saldo_antigo_min > 0} />
          </section>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Os débitos usam primeiro os créditos mais antigos. Crédito não compensado até o vencimento entra como “Vencimento” e deve ser pago como hora extra na folha. O extrato só aceita inclusões: nada é apagado.
      </p>
    </div>
  );
}
