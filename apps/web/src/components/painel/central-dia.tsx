import {
  AlarmClock,
  BriefcaseMedical,
  CalendarOff,
  CircleSlash,
  Clock,
  Coffee,
  LogOut,
  PartyPopper,
  UserCheck,
  UserX,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { formatarMinutos } from "@/lib/jornada/regras";
import { ROTULO_SITUACAO, type DiaPresenca, type Situacao } from "@/lib/painel/central";

/** Cada situação tem ícone + texto (nunca só cor). */
export const VISUAL_SITUACAO: Record<Situacao, { icone: LucideIcon; classe: string }> = {
  atrasado: { icone: AlarmClock, classe: "bg-orange-50 text-orange-900 ring-orange-200" },
  nao_veio: { icone: UserX, classe: "bg-red-50 text-red-800 ring-red-200" },
  trabalhando: { icone: UserCheck, classe: "bg-green-50 text-green-800 ring-green-200" },
  intervalo: { icone: Coffee, classe: "bg-amber-50 text-amber-900 ring-amber-200" },
  saiu: { icone: LogOut, classe: "bg-muted text-muted-foreground ring-border" },
  a_chegar: { icone: Clock, classe: "bg-muted text-muted-foreground ring-border" },
  afastado: { icone: BriefcaseMedical, classe: "bg-sky-50 text-sky-900 ring-sky-200" },
  feriado: { icone: PartyPopper, classe: "bg-muted text-muted-foreground ring-border" },
  folga: { icone: CalendarOff, classe: "bg-muted text-muted-foreground ring-border" },
  sem_jornada: { icone: CircleSlash, classe: "bg-muted text-muted-foreground ring-border" },
};

export function SeloSituacao({ situacao }: { situacao: Situacao }) {
  const { icone: Icone, classe } = VISUAL_SITUACAO[situacao];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${classe}`}>
      <Icone className="size-3.5" aria-hidden="true" /> {ROTULO_SITUACAO[situacao]}
    </span>
  );
}

const diaCurto = (d: string) => new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`)).replace(".", "");
const diaMes = (d: string) => d.slice(8, 10) + "/" + d.slice(5, 7);

/**
 * Presença nos últimos 7 dias (um só dado: % dos esperados que vieram). Barra fina sobre um trilho,
 * número escrito embaixo e detalhe ao passar o mouse ou focar; a tabela fica disponível para leitor de tela.
 */
export function GraficoPresenca({ dias }: { dias: DiaPresenca[] }) {
  const comDados = dias.some((d) => d.esperados > 0);
  return (
    <div>
      {comDados ? (
        <div className="flex h-44 items-end gap-2 sm:gap-3" aria-hidden="true">
          {dias.map((d) => {
            const pct = d.esperados ? Math.round((d.presentes / d.esperados) * 100) : 0;
            return (
              <div key={d.data} className="group relative flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5" tabIndex={0}>
                <span className="text-xs font-semibold tabular-nums">{d.esperados ? `${pct}%` : "—"}</span>
                <div className="relative flex w-full max-w-10 flex-1 items-end overflow-hidden rounded-t bg-muted">
                  <div className="w-full rounded-t bg-secondary transition-[height]" style={{ height: `${pct}%` }} />
                </div>
                <span className="text-xs text-muted-foreground first-letter:uppercase">{diaCurto(d.data)}</span>
                {/* detalhe ao passar o mouse / focar */}
                <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden w-44 -translate-x-1/2 rounded-lg border border-border bg-card p-2.5 text-xs shadow-lg group-hover:block group-focus:block">
                  <p className="font-semibold first-letter:uppercase">
                    {diaCurto(d.data)}, {diaMes(d.data)}
                  </p>
                  {d.esperados ? (
                    <ul className="mt-1 space-y-0.5 text-muted-foreground">
                      <li>
                        <span className="font-medium text-foreground tabular-nums">{d.presentes}</span> de {d.esperados} vieram
                      </li>
                      {d.faltas > 0 && <li>{d.faltas} falta(s) sem justificativa</li>}
                      {d.afastados > 0 && <li>{d.afastados} com atestado ou folga do banco</li>}
                      {d.incompletos > 0 && <li>{d.incompletos} com batida faltando</li>}
                    </ul>
                  ) : (
                    <p className="mt-1 text-muted-foreground">Ninguém escalado</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="py-10 text-center text-sm text-muted-foreground">O gráfico aparece depois do primeiro dia calculado.</p>
      )}
      <table className="sr-only">
        <caption>Presença nos últimos 7 dias</caption>
        <thead>
          <tr>
            <th scope="col">Dia</th>
            <th scope="col">Esperados</th>
            <th scope="col">Vieram</th>
            <th scope="col">Faltas sem justificativa</th>
            <th scope="col">Atestado ou folga</th>
          </tr>
        </thead>
        <tbody>
          {dias.map((d) => (
            <tr key={d.data}>
              <th scope="row">{diaMes(d.data)}</th>
              <td>{d.esperados}</td>
              <td>{d.presentes}</td>
              <td>{d.faltas}</td>
              <td>{d.afastados}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Lista curta de destaques do mês (top 5), com barra proporcional e o valor escrito. */
export function ListaDestaque({
  titulo,
  icone: Icone,
  itens,
  valor,
  vazio,
  hrefDe,
}: {
  titulo: string;
  icone: LucideIcon;
  itens: { id: string; nome: string; minutos: number; dias: number }[];
  valor: "horas" | "dias";
  vazio: string;
  hrefDe: (id: string) => string;
}) {
  const max = Math.max(1, ...itens.map((i) => (valor === "horas" ? i.minutos : i.dias)));
  return (
    <section className="rounded-xl border border-border bg-card" aria-label={titulo}>
      <h3 className="flex items-center gap-2 border-b border-border px-4 py-3 text-sm font-semibold">
        <Icone className="size-4 text-muted-foreground" aria-hidden="true" /> {titulo}
      </h3>
      {itens.length ? (
        <ol className="divide-y divide-border">
          {itens.map((i, n) => {
            const v = valor === "horas" ? i.minutos : i.dias;
            return (
              <li key={i.id}>
                <Link href={hrefDe(i.id)} className="flex flex-col gap-1.5 px-4 py-2.5 hover:bg-muted/40">
                  <span className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate">
                      <span className="mr-1.5 text-muted-foreground tabular-nums">{n + 1}.</span>
                      {i.nome}
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">
                      {valor === "horas" ? formatarMinutos(i.minutos) : `${i.dias} dia${i.dias > 1 ? "s" : ""}`}
                      <span className="ml-1 text-xs font-normal text-muted-foreground">
                        {valor === "horas" ? `· ${i.dias} dia${i.dias > 1 ? "s" : ""}` : `· ${formatarMinutos(i.minutos)}`}
                      </span>
                    </span>
                  </span>
                  <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                    <span className="block h-full rounded-full bg-secondary" style={{ width: `${Math.max(4, (v / max) * 100)}%` }} />
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="px-4 py-6 text-center text-sm text-muted-foreground">{vazio}</p>
      )}
    </section>
  );
}
