import { CalendarHeart, ChevronRight, FileCheck2, FileSignature, PiggyBank, Smartphone, Sun } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PortalShell, SemAcessoPortal } from "@/components/portal/shell";
import { diaNoFuso, formatarDia, somarDias } from "@/lib/batidas";
import { formatarMinutos } from "@/lib/jornada/regras";
import { batidasPorDia, formatarSaldo, proximasFolgas, ROTULO_BATIDA, tipoDoDia } from "@/lib/portal/resumo";
import { batidaCelularLiberada, carregarEspelhos, carregarMeuPonto } from "@/lib/portal/servidor";

export const metadata: Metadata = { title: "Meu ponto", robots: { index: false } };

export default async function PaginaMeuPonto() {
  const base = diaNoFuso(new Date());
  const r = await carregarMeuPonto(somarDias(base, -1), somarDias(base, 45));
  if (!r.ok) return <SemAcessoPortal />;
  const d = r.dados;
  const f = d.funcionario;
  const hoje = diaNoFuso(new Date(), f.fuso);
  const batidasHoje = batidasPorDia(d.marcacoes).get(hoje) ?? [];
  const tipoHoje = d.jornadas.length ? tipoDoDia(d, hoje) : { folga: false, rotulo: null };
  const folgas = proximasFolgas(d, hoje, somarDias(hoje, 44), 5);
  const saldo = d.banco.saldo_min;
  const aAssinar = (await carregarEspelhos()).filter((e) => !e.decisao);
  const podeBater = await batidaCelularLiberada();

  return (
    <PortalShell empresa={f.empresa} slug={f.slug} aba="hoje">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Olá, {f.nome.split(" ")[0]}!</h1>
        <p className="mt-1 text-sm text-muted-foreground first-letter:uppercase">
          {formatarDia(hoje)} · {f.filial}
        </p>
      </div>

      {podeBater && (
        <Link href="/meu-ponto/bater" className="flex min-h-16 items-center justify-center gap-3 rounded-xl bg-primary px-5 text-lg font-bold text-on-primary hover:brightness-110">
          <Smartphone className="size-6" aria-hidden="true" /> Bater ponto
        </Link>
      )}

      {aAssinar.map((e) => {
        const nome = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" }).format(new Date(`${e.competencia.slice(0, 7)}-15T12:00:00Z`));
        return (
          <Link key={e.competencia} href={`/meu-ponto/mes?m=${e.competencia.slice(0, 7)}`} className="flex min-h-14 items-center gap-3 rounded-xl border-2 border-primary bg-card px-4 py-3 hover:bg-muted">
            <FileSignature className="size-6 shrink-0 text-primary" aria-hidden="true" />
            <span className="flex-1 text-sm">
              <strong className="block text-base">O espelho de {nome} está pronto</strong>
              Confira as suas horas e assine.
            </span>
            <ChevronRight className="size-5" aria-hidden="true" />
          </Link>
        );
      })}

      <section className="rounded-xl border border-border bg-card p-5" aria-labelledby="titulo-hoje">
        <h2 id="titulo-hoje" className="mb-3 flex items-center gap-2 font-semibold">
          <Sun className="size-5 text-primary" aria-hidden="true" /> Hoje
        </h2>
        {tipoHoje.folga && (
          <p className="mb-3 rounded-lg bg-muted px-3 py-2 text-sm">
            Hoje é <strong>{tipoHoje.rotulo === "Folga" ? "sua folga" : tipoHoje.rotulo}</strong>. Bom descanso!
          </p>
        )}
        {batidasHoje.length ? (
          <ul className="divide-y divide-border">
            {batidasHoje.map((b) => (
              <li key={b.nsr} className="flex items-center justify-between gap-3 py-2">
                <span>
                  <strong className="text-lg tabular-nums">{b.hora}</strong> <span className="text-sm text-muted-foreground">{ROTULO_BATIDA[b.tipo]}</span>
                </span>
                <Link href={`/comprovante/${b.hash}`} className="inline-flex min-h-11 items-center gap-1 rounded text-sm font-medium text-primary hover:underline">
                  <FileCheck2 className="size-4" aria-hidden="true" /> Comprovante
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nenhuma batida hoje ainda.</p>
        )}
      </section>

      <section className="rounded-xl border border-border bg-card p-5" aria-labelledby="titulo-banco">
        <h2 id="titulo-banco" className="mb-1 flex items-center gap-2 font-semibold">
          <PiggyBank className="size-5 text-primary" aria-hidden="true" /> Banco de horas
        </h2>
        <p className={`text-3xl font-bold tabular-nums ${saldo < 0 ? "text-destructive" : ""}`}>{formatarSaldo(saldo)}</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {saldo > 0 ? "Horas a seu favor." : saldo < 0 ? "Horas que você deve à empresa." : "Sem saldo no momento."}
          {d.banco.a_vencer_30d_min > 0 && (
            <>
              {" "}
              <strong className="text-foreground">{formatarMinutos(d.banco.a_vencer_30d_min)}</strong> vencem nos próximos 30 dias: combine a folga com o seu gestor.
            </>
          )}
        </p>
      </section>

      <section className="rounded-xl border border-border bg-card p-5" aria-labelledby="titulo-folgas">
        <h2 id="titulo-folgas" className="mb-3 flex items-center gap-2 font-semibold">
          <CalendarHeart className="size-5 text-primary" aria-hidden="true" /> Próximas folgas
        </h2>
        {folgas.length ? (
          <ul className="divide-y divide-border">
            {folgas.map((x) => (
              <li key={x.data} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="font-medium first-letter:uppercase">{formatarDia(x.data, { weekday: "long", day: "2-digit", month: "2-digit" })}</span>
                <span className="text-muted-foreground">{x.rotulo}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{d.jornadas.length ? "Nenhuma folga nas próximas semanas." : "A sua jornada ainda não foi cadastrada pelo RH."}</p>
        )}
      </section>

      <Link href="/meu-ponto/mes" className="flex min-h-14 items-center justify-between rounded-xl border border-border bg-card px-5 font-semibold hover:bg-muted">
        Ver o meu mês completo <ChevronRight className="size-5" aria-hidden="true" />
      </Link>
    </PortalShell>
  );
}
