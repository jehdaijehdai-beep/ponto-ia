import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AssinaturaEspelho } from "@/components/portal/assinatura";
import { PedirCorrecao } from "@/components/portal/pedir-correcao";
import { PortalShell, SemAcessoPortal } from "@/components/portal/shell";
import { ROTULO_STATUS_AJUSTE } from "@/lib/ajustes";
import { diaNoFuso, formatarDia, horaNoFuso, MES_REGEX, somarDias } from "@/lib/batidas";
import { diasNoMes } from "@/lib/jornada/escala";
import { fraseDaConta } from "@/lib/jornada/horas-mes";
import { formatarMinutos } from "@/lib/jornada/regras";
import { diasDoMes, formatarSaldo, totaisDoMes, type Marcador } from "@/lib/portal/resumo";
import { carregarAjustes, carregarEspelhos, carregarMeuPonto, type MeuAjuste } from "@/lib/portal/servidor";

export const metadata: Metadata = { title: "Meu mês", robots: { index: false } };

const TOM: Record<Marcador["tom"], string> = {
  neutro: "bg-muted text-foreground",
  folga: "bg-blue-50 text-blue-900",
  alerta: "bg-orange-50 text-orange-900",
  erro: "bg-red-50 text-red-800",
  ok: "bg-green-50 text-green-800",
};

function mesVizinho(ano: number, mes: number, delta: number) {
  const d = new Date(Date.UTC(ano, mes - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export default async function PaginaMeuMes({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const atual = diaNoFuso(new Date()).slice(0, 7);
  const { m } = await searchParams;
  const competencia = m && MES_REGEX.test(m) && m >= "2020-01" && m <= atual ? m : atual;
  const [ano, mes] = competencia.split("-").map(Number);
  const ultimo = `${competencia}-${String(diasNoMes(ano, mes)).padStart(2, "0")}`;

  const r = await carregarMeuPonto(`${competencia}-01`, ultimo);
  if (!r.ok) return <SemAcessoPortal />;
  const d = r.dados;
  const hoje = diaNoFuso(new Date(), d.funcionario.fuso);
  const linhas = diasDoMes(d, ano, mes, hoje);
  const totais = totaisDoMes(d, hoje);
  const nomeMes = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(ano, mes - 1, 15)));
  const espelho = (await carregarEspelhos()).find((e) => e.competencia.startsWith(competencia));
  const ajustes = await carregarAjustes(`${competencia}-01`, ultimo);
  const vivos = ajustes.filter((a) => a.status === "pendente" || a.status === "aprovado");
  const desconsideradas = new Map(vivos.filter((a) => a.tipo === "desconsiderar" && a.marcacao_nsr).map((a) => [a.marcacao_nsr!, a.status]));
  const incluidasDoDia = (dia: string) => vivos.filter((a) => a.tipo === "incluir" && a.dia === dia && a.data_hora && a.fuso);
  // Pedido só dos últimos 30 dias e de mês ainda não fechado (o banco confere de novo).
  const limitePedido = somarDias(hoje, -30);
  const podePedir = (dia: string) => !espelho && dia >= limitePedido && dia <= hoje;
  const rotuloAjuste = (a: MeuAjuste) =>
    a.tipo === "incluir"
      ? `Incluir ${a.data_hora && a.fuso ? horaNoFuso(a.data_hora, a.fuso) : ""}`
      : `Desconsiderar ${a.marcacao_data_hora ? horaNoFuso(a.marcacao_data_hora, d.funcionario.fuso) : ""}`;
  const quando = (iso: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: d.funcionario.fuso }).format(new Date(iso));

  return (
    <PortalShell empresa={d.funcionario.empresa} slug={d.funcionario.slug} aba="mes">
      <div className="flex items-center justify-between gap-2">
        <Link href={`/meu-ponto/mes?m=${mesVizinho(ano, mes, -1)}`} aria-label="Mês anterior" className="inline-flex size-11 items-center justify-center rounded-lg border border-border bg-card hover:bg-muted">
          <ChevronLeft className="size-5" aria-hidden="true" />
        </Link>
        <h1 className="text-xl font-bold first-letter:uppercase">{nomeMes}</h1>
        {competencia < atual ? (
          <Link href={`/meu-ponto/mes?m=${mesVizinho(ano, mes, 1)}`} aria-label="Próximo mês" className="inline-flex size-11 items-center justify-center rounded-lg border border-border bg-card hover:bg-muted">
            <ChevronRight className="size-5" aria-hidden="true" />
          </Link>
        ) : (
          <span className="size-11" aria-hidden="true" />
        )}
      </div>

      {espelho && (
        <AssinaturaEspelho
          competencia={competencia}
          nomeMes={nomeMes.split(" de ")[0]}
          assinatura={espelho.decisao && espelho.assinado_em ? { decisao: espelho.decisao, comentario: espelho.comentario, em: quando(espelho.assinado_em) } : null}
        />
      )}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Resumo do mês">
        {[
          ["Trabalhado", formatarMinutos(totais.trabalhadoMin)],
          ["Horas extras", formatarSaldo(totais.extraMin + totais.extraRepousoMin)],
          ["Atrasos e faltas", formatarSaldo(-(totais.atrasoMin + totais.faltaMin + totais.folgaBancoMin))],
          ["Saldo do mês", formatarSaldo(totais.saldoMin)],
        ].map(([rotulo, valor]) => (
          <div key={rotulo} className="rounded-xl border border-border bg-card p-3">
            <p className="text-xs text-muted-foreground">{rotulo}</p>
            <p className="text-lg font-bold tabular-nums">{valor}</p>
          </div>
        ))}
      </section>
      <p className="-mt-2 text-xs text-muted-foreground">
        <span className="tabular-nums">{fraseDaConta(totais)}</span>
        {totais.faltas > 0 && ` · ${totais.faltas} falta(s)`}
        {totais.diasIncompletos > 0 && ` · ${totais.diasIncompletos} dia(s) com batida faltando ficam de fora até a correção`}. O dia de hoje entra amanhã, quando o dia fecha.
      </p>

      <ol className="flex flex-col divide-y divide-border rounded-xl border border-border bg-card">
        {linhas.map((l) => (
          <li key={l.data} className={`flex flex-col gap-1 px-4 py-3 ${l.data === hoje ? "bg-muted/60" : ""}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold first-letter:uppercase">
                {formatarDia(l.data, { weekday: "short", day: "2-digit" })}
                {l.data === hoje && <span className="ml-2 text-xs font-normal text-muted-foreground">hoje</span>}
              </span>
              <span className="flex items-center gap-2">
                {l.marcador && <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TOM[l.marcador.tom]}`}>{l.marcador.texto}</span>}
                {l.saldoMin !== null && l.saldoMin !== 0 && (
                  <span className={`text-sm font-semibold tabular-nums ${l.saldoMin < 0 ? "text-destructive" : "text-green-700"}`}>{formatarSaldo(l.saldoMin)}</span>
                )}
              </span>
            </div>
            {(l.batidas.length > 0 || incluidasDoDia(l.data).length > 0) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                {l.batidas.map((b) => {
                  const fora = desconsideradas.get(b.nsr);
                  return (
                    <Link
                      key={b.nsr}
                      href={`/comprovante/${b.hash}`}
                      className={`inline-flex min-h-11 items-center gap-1 rounded px-1 font-medium tabular-nums hover:underline ${fora === "aprovado" ? "text-muted-foreground line-through" : "text-primary"}`}
                      aria-label={`Comprovante da batida das ${b.hora}${fora === "aprovado" ? " (desconsiderada)" : ""}`}
                    >
                      {b.hora}
                      {fora === "pendente" && <span className="rounded bg-orange-50 px-1 text-xs font-normal text-orange-900 no-underline">desconsiderar?</span>}
                    </Link>
                  );
                })}
                {incluidasDoDia(l.data).map((a) => (
                  <span key={a.id} className="inline-flex min-h-11 items-center gap-1 px-1 font-medium tabular-nums">
                    {horaNoFuso(a.data_hora!, a.fuso!)}
                    <span className={`rounded px-1 text-xs font-normal ${a.status === "aprovado" ? "bg-blue-50 text-blue-900" : "bg-orange-50 text-orange-900"}`}>
                      {a.status === "aprovado" ? "incluída" : "pedido"}
                    </span>
                  </span>
                ))}
                {l.trabalhadoMin !== null && <span className="text-muted-foreground">{formatarMinutos(l.trabalhadoMin)} trabalhadas</span>}
              </div>
            )}
            {podePedir(l.data) && (
              <div className="flex flex-wrap items-center gap-2">
                <PedirCorrecao
                  dia={l.data}
                  rotuloDia={formatarDia(l.data, { weekday: "long", day: "2-digit", month: "2-digit" })}
                  batidas={l.batidas.filter((b) => !desconsideradas.has(b.nsr)).map((b) => ({ nsr: b.nsr, hora: b.hora, tipo: b.tipo }))}
                />
              </div>
            )}
          </li>
        ))}
      </ol>
      <p className="text-xs text-muted-foreground">Toque num horário para abrir o comprovante oficial da batida. Esqueceu de bater ou bateu errado? Use “Pedir correção” no dia.</p>

      {ajustes.length > 0 && (
        <section aria-labelledby="t-pedidos" className="flex flex-col gap-2">
          <h2 id="t-pedidos" className="text-lg font-semibold">
            Correções de batida
          </h2>
          <ul className="flex flex-col divide-y divide-border rounded-xl border border-border bg-card">
            {ajustes.map((a) => (
              <li key={a.id} className="flex flex-col gap-1 px-4 py-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold tabular-nums">
                    {formatarDia(a.dia, { day: "2-digit", month: "2-digit" })} · {rotuloAjuste(a)}
                  </span>
                  <span className={`rounded px-2 py-0.5 text-xs font-semibold ${a.status === "aprovado" ? "bg-green-50 text-green-800" : a.status === "pendente" ? "bg-orange-50 text-orange-900" : a.status === "recusado" ? "bg-red-50 text-red-800" : "bg-muted text-muted-foreground"}`}>
                    {ROTULO_STATUS_AJUSTE[a.status]}
                  </span>
                </div>
                <p>{a.motivo}</p>
                <p className="text-xs text-muted-foreground">{a.origem === "funcionario" ? "Pedido por você" : "Lançada pelo RH"}</p>
                {a.comentario_decisao && <p className="text-xs text-muted-foreground">Resposta do RH: {a.comentario_decisao}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </PortalShell>
  );
}
