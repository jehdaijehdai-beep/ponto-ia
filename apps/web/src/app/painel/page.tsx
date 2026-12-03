import { Building, ChevronRight, Clock, MapPin, Tablet, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { exigirPainel, PODE_GERENCIAR } from "@/lib/auth/dal";
import { buscarBatidas, diaNoFuso } from "@/lib/batidas";
import { rotuloFuso } from "@/lib/filiais";

export const metadata: Metadata = { title: "Visão geral" };

const OFFLINE_MS = 10 * 60_000;

export default async function PaginaPainel() {
  const { supabase, empresa } = await exigirPainel();
  const hoje = diaNoFuso(new Date());

  // Todas as consultas passam pelo RLS: só vem o que este usuário pode ver.
  const [{ data: filiais }, { data: funcionarios }, { data: tablets }, batidasHoje] = await Promise.all([
    supabase.from("filiais").select("id, nome, fuso, ativo").eq("empresa_id", empresa.empresa_id).order("nome"),
    supabase.from("funcionarios").select("id, filial_id").eq("empresa_id", empresa.empresa_id).eq("ativo", true),
    supabase.from("dispositivos").select("id, filial_id, ultimo_heartbeat").eq("empresa_id", empresa.empresa_id).eq("ativo", true),
    buscarBatidas(supabase, empresa.empresa_id, { de: hoje, ate: hoje }),
  ]);

  // eslint-disable-next-line react-hooks/purity -- página dinâmica: "agora" é lido a cada requisição
  const agora = Date.now();
  const totalFuncionarios = funcionarios?.length ?? 0;
  const presentes = new Set(batidasHoje.map((b) => b.funcionario_id)).size;
  const totalTablets = tablets?.length ?? 0;
  const tabletsOnline = (tablets ?? []).filter((t) => t.ultimo_heartbeat && agora - new Date(t.ultimo_heartbeat).getTime() < OFFLINE_MS).length;
  const filiaisAtivas = (filiais ?? []).filter((f) => f.ativo);
  const contar = (lista: { filial_id: string }[] | null | undefined, id: string) => (lista ?? []).filter((x) => x.filial_id === id).length;

  const cartoes = [
    {
      titulo: "Batidas hoje",
      valor: String(presentes),
      nota: totalFuncionarios ? `de ${totalFuncionarios} funcionário(s) registraram` : "nenhum funcionário ativo",
      icone: Clock,
      href: "/painel/batidas",
      destaque: presentes > 0 ? "text-green-800" : "",
    },
    {
      titulo: "Funcionários",
      valor: String(totalFuncionarios),
      nota: "ativos",
      icone: Users,
      href: empresa.perfil === "contador" ? null : "/painel/funcionarios",
      destaque: "",
    },
    {
      titulo: "Tablets",
      valor: String(totalTablets),
      nota: totalTablets === 0 ? "nenhum conectado" : tabletsOnline === totalTablets ? "todos online" : `${totalTablets - tabletsOnline} sem sinal`,
      icone: Tablet,
      href: empresa.perfil === "contador" ? null : "/painel/tablets",
      destaque: totalTablets > tabletsOnline ? "text-orange-900" : "",
    },
    {
      titulo: "Filiais",
      valor: String(filiaisAtivas.length),
      nota: "ativas",
      icone: Building,
      href: PODE_GERENCIAR.includes(empresa.perfil) ? "/painel/filiais" : null,
      destaque: "",
    },
  ];

  return (
    <div className="flex flex-col gap-6 sm:gap-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Visão geral</h1>
        <p className="mt-1 text-muted-foreground">{empresa.nome_exibicao}</p>
      </div>

      <section aria-label="Indicadores" className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-4">
        {cartoes.map(({ titulo, valor, nota, icone: Icone, href, destaque }) => {
          const conteudo = (
            <>
              <div className="flex items-center justify-between gap-1 text-xs font-medium text-muted-foreground sm:text-sm">
                <span className="truncate">{titulo}</span>
                <Icone className="size-4 shrink-0 sm:size-5" aria-hidden="true" />
              </div>
              <p className={`mt-2 text-2xl font-bold tabular-nums sm:mt-3 sm:text-3xl ${destaque}`}>{valor}</p>
              <p className="mt-1 flex items-center justify-between gap-1 text-xs text-muted-foreground">
                <span>{nota}</span>
                {href && <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
              </p>
            </>
          );
          const classe = "block rounded-xl border border-border bg-card p-3 sm:p-5";
          return href ? (
            <Link key={titulo} href={href} className={`${classe} transition-colors hover:border-primary hover:bg-muted/40`}>
              {conteudo}
            </Link>
          ) : (
            <div key={titulo} className={classe}>
              {conteudo}
            </div>
          );
        })}
      </section>

      <section aria-labelledby="titulo-filiais" className="rounded-xl border border-border bg-card">
        <h2 id="titulo-filiais" className="border-b border-border px-4 py-4 font-semibold sm:px-5">
          Filiais
        </h2>
        {filiais && filiais.length > 0 ? (
          <ul className="divide-y divide-border">
            {filiais.map((f) => (
              <li key={f.id} className={`flex items-center gap-3 px-4 py-3 sm:px-5 ${f.ativo ? "" : "opacity-60"}`}>
                <MapPin className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{f.nome}</span>
                  <span className="block text-xs text-muted-foreground">
                    {rotuloFuso(f.fuso)} · {contar(funcionarios, f.id)} funcionário(s) · {contar(tablets, f.id)} tablet(s)
                  </span>
                </span>
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${f.ativo ? "bg-green-50 text-green-800" : "bg-muted text-muted-foreground"}`}>
                  {f.ativo ? "Ativa" : "Inativa"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-8 text-center text-sm text-muted-foreground">Nenhuma filial cadastrada.</p>
        )}
      </section>
    </div>
  );
}
