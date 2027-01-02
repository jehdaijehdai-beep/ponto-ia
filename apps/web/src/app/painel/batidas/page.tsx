import { ChevronLeft, ChevronRight, FolderOpen, Search, ShieldAlert, Smartphone } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CelulaBatidas } from "@/components/batidas/celula-batidas";
import { ORDEM_TIPOS, TIPOS } from "@/components/quiosque/tipos";
import { exigirPainel, OPERAM } from "@/lib/auth/dal";
import { buscarBatidas, DIA_REGEX, diaNoFuso, formatarDia, porTipo, somarDias, type Batida } from "@/lib/batidas";

export const metadata: Metadata = { title: "Batidas" };

type Filtro = "todos" | "com" | "sem";

export default async function PaginaBatidas({
  searchParams,
}: {
  searchParams: Promise<{ dia?: string; filial?: string; q?: string; mostrar?: string }>;
}) {
  const { supabase, empresa } = await exigirPainel();
  const sp = await searchParams;
  const hoje = diaNoFuso(new Date());
  const dia = sp.dia && DIA_REGEX.test(sp.dia) && sp.dia <= hoje ? sp.dia : hoje;
  const filialId = sp.filial && /^[0-9a-f-]{36}$/i.test(sp.filial) ? sp.filial : "";
  const busca = (sp.q ?? "").trim().slice(0, 60);
  const mostrar: Filtro = sp.mostrar === "com" || sp.mostrar === "sem" ? sp.mostrar : "todos";

  const operaPonto = OPERAM.includes(empresa.perfil);
  const [{ data: filiais }, { data: funcionarios }, batidas, { data: suspeitas }] = await Promise.all([
    supabase.from("filiais").select("id, nome").eq("empresa_id", empresa.empresa_id).eq("ativo", true).order("nome"),
    supabase
      .from("funcionarios")
      .select("id, nome, cargo, filial_id, ativo")
      .eq("empresa_id", empresa.empresa_id)
      .order("nome"),
    buscarBatidas(supabase, empresa.empresa_id, { de: dia, ate: dia }),
    operaPonto
      ? supabase.rpc("batidas_celular_suspeitas", { p_empresa: empresa.empresa_id, p_de: somarDias(hoje, -29), p_ate: hoje })
      : Promise.resolve({ data: null }),
  ]);
  const paraConferir = Array.isArray(suspeitas) ? suspeitas.length : 0;

  const porFuncionario = new Map<string, Batida[]>();
  for (const b of batidas) porFuncionario.set(b.funcionario_id, [...(porFuncionario.get(b.funcionario_id) ?? []), b]);

  // Ativos + desligados que bateram neste dia.
  const base = (funcionarios ?? []).filter((f) => f.ativo || porFuncionario.has(f.id));
  const naFilial = base.filter((f) => !filialId || f.filial_id === filialId);
  const comRegistro = naFilial.filter((f) => porFuncionario.has(f.id)).length;
  const linhas = naFilial
    .filter((f) => !busca || f.nome.toLowerCase().includes(busca.toLowerCase()))
    .filter((f) => (mostrar === "com" ? porFuncionario.has(f.id) : mostrar === "sem" ? !porFuncionario.has(f.id) : true));

  const nomeFilial = new Map((filiais ?? []).map((f) => [f.id, f.nome]));
  const ehHoje = dia === hoje;
  const diaCurto = formatarDia(dia, { dateStyle: "short" });

  const link = (mudar: Record<string, string>) => {
    const p = new URLSearchParams({ dia, ...(filialId && { filial: filialId }), ...(busca && { q: busca }), mostrar, ...mudar });
    return `/painel/batidas?${p}`;
  };

  return (
    <div className="flex flex-col gap-5">
      {operaPonto && (paraConferir > 0 || batidas.some((b) => b.metodo_identificacao === "celular")) && (
        <Link
          href="/painel/batidas/celular"
          className={`inline-flex min-h-11 items-center gap-2 self-start rounded-lg border px-4 text-sm font-semibold ${paraConferir > 0 ? "border-orange-700/30 bg-orange-50 text-orange-900 hover:bg-orange-100" : "border-border bg-card hover:bg-muted"}`}
        >
          {paraConferir > 0 ? <ShieldAlert className="size-4" aria-hidden="true" /> : <Smartphone className="size-4" aria-hidden="true" />}
          {paraConferir > 0
            ? `${paraConferir} ${paraConferir === 1 ? "batida pelo celular" : "batidas pelo celular"} para conferir (30 dias)`
            : "Batidas pelo celular para conferir"}
        </Link>
      )}
      {/* Cabeçalho com navegação de dia */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Batidas</h1>
          <p className="mt-1 text-muted-foreground first-letter:uppercase">{formatarDia(dia)}</p>
        </div>
        <div className="flex items-center gap-2">
          <Link href={link({ dia: somarDias(dia, -1) })} aria-label="Dia anterior" className="flex size-11 items-center justify-center rounded-lg border border-border bg-card hover:bg-muted">
            <ChevronLeft className="size-5" aria-hidden="true" />
          </Link>
          <form className="flex items-center gap-2">
            {filialId && <input type="hidden" name="filial" value={filialId} />}
            <input type="hidden" name="mostrar" value={mostrar} />
            <label htmlFor="dia" className="sr-only">Escolher dia</label>
            <input id="dia" name="dia" type="date" defaultValue={dia} max={hoje} className="min-h-11 rounded-lg border border-border bg-card px-3" />
            <button type="submit" className="min-h-11 cursor-pointer rounded-lg border border-border bg-card px-4 font-semibold hover:bg-muted">Ir</button>
          </form>
          {ehHoje ? (
            <span className="flex size-11 items-center justify-center rounded-lg border border-border opacity-40" aria-hidden="true">
              <ChevronRight className="size-5" />
            </span>
          ) : (
            <Link href={link({ dia: somarDias(dia, 1) })} aria-label="Próximo dia" className="flex size-11 items-center justify-center rounded-lg border border-border bg-card hover:bg-muted">
              <ChevronRight className="size-5" aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>

      {/* Resumo */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <Resumo titulo="Funcionários" valor={naFilial.length} />
        <Resumo titulo="Com registro" valor={comRegistro} destaque="text-green-800" />
        <Resumo titulo={ehHoje ? "Ainda sem registro" : "Sem registro"} valor={naFilial.length - comRegistro} destaque="text-orange-900" />
      </div>

      {/* Filtros */}
      <form className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-3">
        <input type="hidden" name="dia" value={dia} />
        <div className="flex min-w-48 flex-1 flex-col gap-1">
          <label htmlFor="q" className="text-sm font-medium">Buscar funcionário</label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input id="q" name="q" defaultValue={busca} placeholder="Nome" className="min-h-11 w-full rounded-lg border border-border bg-background pr-3 pl-9" />
          </div>
        </div>
        {(filiais ?? []).length > 1 && (
          <div className="flex flex-col gap-1">
            <label htmlFor="filial" className="text-sm font-medium">Filial</label>
            <select id="filial" name="filial" defaultValue={filialId} className="min-h-11 rounded-lg border border-border bg-background px-3">
              <option value="">Todas</option>
              {(filiais ?? []).map((f) => (
                <option key={f.id} value={f.id}>{f.nome}</option>
              ))}
            </select>
          </div>
        )}
        <div className="flex flex-col gap-1">
          <label htmlFor="mostrar" className="text-sm font-medium">Mostrar</label>
          <select id="mostrar" name="mostrar" defaultValue={mostrar} className="min-h-11 rounded-lg border border-border bg-background px-3">
            <option value="todos">Todos</option>
            <option value="com">Só com registro</option>
            <option value="sem">Só sem registro</option>
          </select>
        </div>
        <button type="submit" className="min-h-11 cursor-pointer rounded-lg bg-primary px-5 font-semibold text-on-primary hover:brightness-110">Filtrar</button>
      </form>

      {/* Celular: um cartão por funcionário, 4 horários em grade 2x2 */}
      <ul className="flex flex-col gap-3 md:hidden">
        {linhas.map((f) => {
          const suas = porFuncionario.get(f.id) ?? [];
          const grupos = porTipo(suas);
          return (
            <li key={f.id} className={`rounded-xl border border-border bg-card p-3 ${f.ativo ? "" : "opacity-60"}`}>
              <Link href={`/painel/batidas/funcionario/${f.id}?mes=${dia.slice(0, 7)}`} className="flex min-h-11 items-center gap-2 rounded">
                <FolderOpen className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{f.nome}</span>
                  <span className="block text-xs text-muted-foreground">{[f.cargo, !filialId && nomeFilial.get(f.filial_id)].filter(Boolean).join(" · ")}</span>
                </span>
                {suas.length === 0 && <span className="shrink-0 rounded-full bg-orange-50 px-2 py-0.5 text-xs font-semibold text-orange-900">Sem registro</span>}
              </Link>
              {suas.length > 0 && (
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-border pt-2">
                  {ORDEM_TIPOS.map((t) => {
                    const { rotulo, cor, icone: Icone } = TIPOS[t];
                    return (
                      <div key={t} className="flex min-w-0 items-center justify-between gap-1">
                        <dt className="flex min-w-0 items-center gap-1 text-xs font-semibold" style={{ color: cor }}>
                          <Icone className="size-3.5 shrink-0" aria-hidden="true" /> <span className="truncate">{rotulo}</span>
                        </dt>
                        <dd className="text-sm">
                          <CelulaBatidas batidas={grupos[t]} tipo={t} nome={f.nome} dia={diaCurto} />
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              )}
            </li>
          );
        })}
        {linhas.length === 0 && <li className="rounded-xl border border-border bg-card px-4 py-10 text-center text-muted-foreground">Nenhum funcionário encontrado com esses filtros.</li>}
      </ul>

      {/* Computador: tabela, uma linha por funcionário */}
      <div className="hidden overflow-x-auto rounded-xl border border-border bg-card md:block">
        <table className="w-full min-w-[760px] text-left text-sm">
          <caption className="sr-only">Batidas de {diaCurto}, uma linha por funcionário</caption>
          <thead className="border-b border-border bg-muted/50">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium text-muted-foreground">Funcionário</th>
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
            {linhas.map((f) => {
              const suas = porFuncionario.get(f.id) ?? [];
              const grupos = porTipo(suas);
              return (
                <tr key={f.id} className={f.ativo ? "" : "opacity-60"}>
                  <th scope="row" className="px-4 py-2 text-left font-normal">
                    <Link href={`/painel/batidas/funcionario/${f.id}?mes=${dia.slice(0, 7)}`} className="group inline-flex items-center gap-2 rounded">
                      <FolderOpen className="size-4 text-muted-foreground group-hover:text-primary" aria-hidden="true" />
                      <span>
                        <span className="block font-semibold group-hover:underline">{f.nome}</span>
                        <span className="block text-xs text-muted-foreground">
                          {[f.cargo, !filialId && nomeFilial.get(f.filial_id)].filter(Boolean).join(" · ")}
                          {suas.length === 0 && (
                            <span className="ml-1 rounded-full bg-orange-50 px-2 py-0.5 font-semibold text-orange-900">Sem registro</span>
                          )}
                        </span>
                      </span>
                    </Link>
                  </th>
                  {ORDEM_TIPOS.map((t) => (
                    <td key={t} className="px-2 py-2 align-top">
                      <CelulaBatidas batidas={grupos[t]} tipo={t} nome={f.nome} dia={diaCurto} />
                    </td>
                  ))}
                </tr>
              );
            })}
            {linhas.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-muted-foreground">Nenhum funcionário encontrado com esses filtros.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">Toque ou clique num horário para comparar a foto da batida com a foto de cadastro e marcar como conferida ou suspeita. Clique no nome para abrir a pasta do funcionário com o mês inteiro.</p>
    </div>
  );
}

function Resumo({ titulo, valor, destaque = "" }: { titulo: string; valor: number; destaque?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-3 py-2.5 sm:px-4 sm:py-3">
      <p className="text-xs leading-tight text-muted-foreground sm:text-sm">{titulo}</p>
      <p className={`text-xl font-bold tabular-nums sm:text-2xl ${destaque}`}>{valor}</p>
    </div>
  );
}
