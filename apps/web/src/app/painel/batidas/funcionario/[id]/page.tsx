import { ArrowLeft, ChevronLeft, ChevronRight, FolderOpen } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CelulaBatidas } from "@/components/batidas/celula-batidas";
import { ORDEM_TIPOS, TIPOS } from "@/components/quiosque/tipos";
import { exigirPainel } from "@/lib/auth/dal";
import { buscarBatidas, diaNoFuso, formatarDia, MES_REGEX, porTipo, type Batida } from "@/lib/batidas";

export const metadata: Metadata = { title: "Pasta do funcionário" };

function mesVizinho(mes: string, n: number) {
  const [a, m] = mes.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

/** "Pasta" do funcionário: o mês inteiro, dia por dia, com os 4 horários. */
export default async function PastaFuncionario({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ mes?: string }>;
}) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, empresa } = await exigirPainel();
  const hoje = diaNoFuso(new Date());
  const mesAtual = hoje.slice(0, 7);
  const { mes: mesParam } = await searchParams;
  const mes = mesParam && MES_REGEX.test(mesParam) && mesParam <= mesAtual ? mesParam : mesAtual;

  const { data: f } = await supabase
    .from("funcionarios")
    .select("id, nome, cargo, departamento, filial_id, ativo, filiais(nome)")
    .eq("id", id)
    .eq("empresa_id", empresa.empresa_id)
    .maybeSingle<{ id: string; nome: string; cargo: string | null; departamento: string | null; filial_id: string; ativo: boolean; filiais: { nome: string } | null }>();
  if (!f) notFound();

  const primeiro = `${mes}-01`;
  const ultimoDoMes = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const ultimo = ultimoDoMes > hoje ? hoje : ultimoDoMes;
  const batidas = await buscarBatidas(supabase, empresa.empresa_id, { de: primeiro, ate: ultimo, funcionarioId: f.id });

  const porDia = new Map<string, Batida[]>();
  for (const b of batidas) {
    const d = diaNoFuso(b.data_hora, b.fuso);
    porDia.set(d, [...(porDia.get(d) ?? []), b]);
  }
  const dias: string[] = [];
  for (let d = ultimo; d >= primeiro; d = new Date(new Date(`${d}T12:00:00Z`).getTime() - 86400000).toISOString().slice(0, 10)) dias.push(d);

  const nomeMes = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${primeiro}T12:00:00Z`));

  return (
    <div className="flex flex-col gap-5">
      <Link href="/painel/batidas" className="inline-flex min-h-11 w-fit items-center gap-2 rounded text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Voltar para as batidas do dia
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="flex size-12 items-center justify-center rounded-xl bg-muted text-primary">
            <FolderOpen className="size-6" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{f.nome}</h1>
            <p className="text-muted-foreground">
              {[f.cargo, f.departamento, f.filiais?.nome].filter(Boolean).join(" · ")}
              {!f.ativo && " · Desligado"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link href={`?mes=${mesVizinho(mes, -1)}`} aria-label="Mês anterior" className="flex size-11 items-center justify-center rounded-lg border border-border bg-card hover:bg-muted">
            <ChevronLeft className="size-5" aria-hidden="true" />
          </Link>
          <span className="min-w-40 text-center font-semibold first-letter:uppercase">{nomeMes}</span>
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

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-card px-4 py-3">
          <p className="text-sm text-muted-foreground">Dias com registro</p>
          <p className="text-2xl font-bold tabular-nums">{porDia.size}</p>
        </div>
        <div className="rounded-xl border border-border bg-card px-4 py-3">
          <p className="text-sm text-muted-foreground">Batidas no mês</p>
          <p className="text-2xl font-bold tabular-nums">{batidas.length}</p>
        </div>
        <div className="rounded-xl border border-border bg-card px-4 py-3">
          <p className="text-sm text-muted-foreground">Horas trabalhadas</p>
          <p className="text-sm text-muted-foreground">Cálculo de jornada chega na Etapa 2</p>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full min-w-[720px] text-left text-sm">
          <caption className="sr-only">Batidas de {f.nome} em {nomeMes}</caption>
          <thead className="border-b border-border bg-muted/50">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium text-muted-foreground">Dia</th>
              {ORDEM_TIPOS.map((t) => {
                const { rotulo, cor, icone: Icone } = TIPOS[t];
                return (
                  <th key={t} scope="col" className="px-2 py-3 font-semibold">
                    <span className="inline-flex items-center gap-1.5" style={{ color: cor }}>
                      <Icone className="size-4" aria-hidden="true" /> {rotulo}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {dias.map((d) => {
              const doDia = porDia.get(d) ?? [];
              const grupos = porTipo(doDia);
              const fimDeSemana = [0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay());
              const diaCurto = formatarDia(d, { dateStyle: "short" });
              return (
                <tr key={d} className={fimDeSemana && doDia.length === 0 ? "bg-muted/30" : ""}>
                  <th scope="row" className="px-4 py-2 text-left font-normal whitespace-nowrap">
                    <span className="font-semibold tabular-nums">{formatarDia(d, { day: "2-digit", month: "2-digit" })}</span>{" "}
                    <span className="text-muted-foreground">{formatarDia(d, { weekday: "short" })}</span>
                  </th>
                  {ORDEM_TIPOS.map((t) => (
                    <td key={t} className="px-2 py-1.5 align-top">
                      <CelulaBatidas batidas={grupos[t]} tipo={t} nome={f.nome} dia={diaCurto} />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
