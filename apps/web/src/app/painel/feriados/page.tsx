import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AcaoFeriado, FormFeriado } from "@/components/feriados/feriados";
import { exigirPainel } from "@/lib/auth/dal";
import { diaNoFuso, formatarDia } from "@/lib/batidas";

export const metadata: Metadata = { title: "Feriados" };

type Feriado = { id: string; data: string; descricao: string; tipo: "feriado" | "facultativo"; empresa_id: string | null; filial_id: string | null };

export default async function PaginaFeriados({ searchParams }: { searchParams: Promise<{ ano?: string }> }) {
  const { supabase, empresa } = await exigirPainel();
  const gere = ["dono", "admin", "rh"].includes(empresa.perfil);
  const anoAtual = Number(diaNoFuso(new Date()).slice(0, 4));
  const { ano: anoParam } = await searchParams;
  const ano = anoParam && /^\d{4}$/.test(anoParam) && Math.abs(Number(anoParam) - anoAtual) <= 5 ? Number(anoParam) : anoAtual;

  const [{ data }, { data: filiais }] = await Promise.all([
    supabase.from("feriados").select("id, data, descricao, tipo, empresa_id, filial_id").gte("data", `${ano}-01-01`).lte("data", `${ano}-12-31`).order("data").returns<Feriado[]>(),
    supabase.from("filiais").select("id, nome").eq("empresa_id", empresa.empresa_id).eq("ativo", true).order("nome"),
  ]);
  const lista = data ?? [];
  const nomeFilial = new Map((filiais ?? []).map((f) => [f.id, f.nome as string]));
  const adotados = new Set(lista.filter((f) => f.empresa_id && !f.filial_id).map((f) => f.data));
  const facultativos = new Set(lista.filter((f) => !f.empresa_id && f.tipo === "facultativo").map((f) => f.data));

  // Agrupa por mês. Ponto facultativo já adotado aparece uma vez só (na linha da empresa).
  const meses = new Map<string, Feriado[]>();
  for (const f of lista.filter((x) => !(x.tipo === "facultativo" && adotados.has(x.data)))) meses.set(f.data.slice(0, 7), [...(meses.get(f.data.slice(0, 7)) ?? []), f]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-muted text-primary">
            <CalendarDays className="size-6" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Feriados</h1>
            <p className="text-muted-foreground">Em feriado ninguém leva falta; quem trabalha recebe em dobro (ou folga na mesma semana).</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link href={`?ano=${ano - 1}`} aria-label="Ano anterior" className="flex size-11 items-center justify-center rounded-lg border border-border bg-card hover:bg-muted">
            <ChevronLeft className="size-5" aria-hidden="true" />
          </Link>
          <span className="min-w-16 text-center text-lg font-semibold tabular-nums">{ano}</span>
          <Link href={`?ano=${ano + 1}`} aria-label="Próximo ano" className="flex size-11 items-center justify-center rounded-lg border border-border bg-card hover:bg-muted">
            <ChevronRight className="size-5" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div className={`grid gap-6 [&>*]:min-w-0 ${gere ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]" : ""}`}>
        <section aria-label={`Feriados de ${ano}`} className="flex flex-col gap-4">
          {[...meses].map(([mes, itens]) => (
            <div key={mes} className="overflow-hidden rounded-xl border border-border bg-card">
              <h2 className="border-b border-border bg-muted/50 px-4 py-2 text-sm font-semibold first-letter:uppercase">
                {new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" }).format(new Date(`${mes}-15T12:00:00Z`))}
              </h2>
              <ul className="divide-y divide-border">
                {itens.map((f) => {
                  const facultativo = f.tipo === "facultativo";
                  const abrangencia = !f.empresa_id ? (facultativo ? "Ponto facultativo nacional" : "Nacional") : f.filial_id ? `Só ${nomeFilial.get(f.filial_id) ?? "filial"}` : facultativos.has(f.data) ? "Empresa toda · ponto facultativo adotado" : "Empresa toda";
                  return (
                    <li key={f.id} className={`flex items-center gap-3 px-4 py-2.5 ${facultativo ? "text-muted-foreground" : ""}`}>
                      <span className="w-16 shrink-0">
                        <span className="block font-semibold tabular-nums text-foreground">{formatarDia(f.data, { day: "2-digit", month: "2-digit" })}</span>
                        <span className="block text-xs">{formatarDia(f.data, { weekday: "short" })}</span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block ${facultativo ? "" : "font-medium text-foreground"}`}>{f.descricao}</span>
                        <span className="block text-xs">
                          {abrangencia}
                        </span>
                      </span>
                      {gere && facultativo && <AcaoFeriado id={f.id} acao="adotar" />}
                      {gere && f.empresa_id && <AcaoFeriado id={f.id} acao="remover" />}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          {lista.length === 0 && <p className="rounded-xl border border-dashed border-border p-6 text-center text-muted-foreground">Nenhum feriado cadastrado para {ano}.</p>}
        </section>

        {gere && (
          <section aria-labelledby="t-novo" className="h-fit rounded-xl border border-border bg-card p-5">
            <h2 id="t-novo" className="mb-1 text-lg font-semibold">
              Feriado estadual ou municipal
            </h2>
            <p className="mb-4 text-sm text-muted-foreground">Os nacionais já vêm cadastrados. Inclua os do seu estado e da sua cidade.</p>
            <FormFeriado filiais={filiais ?? []} ano={ano} />
          </section>
        )}
      </div>
    </div>
  );
}
