import { AlertTriangle, Building2, CircleCheck, CircleDashed, CirclePause, Clock, Plus, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EVO, formatarData, formatarQuando } from "@/components/evolution/ui";
import { exigirEvolution } from "@/lib/auth/dal";
import type { AlertaEvolution, ResumoEvolution } from "@/lib/evolution/tipos";

export const metadata: Metadata = { title: "Visão geral" };

function textoAlerta(a: AlertaEvolution): string {
  switch (a.tipo) {
    case "teste_vencido":
      return `Teste terminou em ${formatarData(a.data ?? "")}: liberar ou suspender`;
    case "teste_vencendo":
      return `Teste termina em ${formatarData(a.data ?? "")}`;
    case "sem_batidas":
      return a.data ? `Sem batidas há mais de 7 dias (última: ${formatarQuando(a.data)})` : "Tem funcionários, mas nenhuma batida ainda";
    case "tablet_sem_sinal":
      return `${a.quantidade} tablet(s) sem sinal há mais de 24 h`;
    case "sem_dono":
      return "Sem dono com acesso ao painel: enviar o convite";
  }
}

/** Visão geral da plataforma: só números, sem dados de funcionários (LGPD). */
export default async function PaginaEvolution() {
  const { supabase } = await exigirEvolution();
  const { data } = await supabase.rpc("evolution_resumo");
  const r = (data ?? { ativos: 0, em_teste: 0, suspensos: 0, cancelados: 0, funcionarios: 0, batidas_hoje: 0, alertas: [] }) as ResumoEvolution;

  const cartoes = [
    { rotulo: "Clientes liberados", valor: r.ativos, Icone: CircleCheck, cor: "text-[#d4e36b]" },
    { rotulo: "Em teste", valor: r.em_teste, Icone: CircleDashed, cor: "text-amber-200" },
    { rotulo: "Suspensos", valor: r.suspensos, Icone: CirclePause, cor: "text-red-300" },
    { rotulo: "Funcionários nos clientes ativos", valor: r.funcionarios, Icone: Users, cor: "text-[#e8eee9]" },
    { rotulo: "Batidas hoje", valor: r.batidas_hoje, Icone: Clock, cor: "text-[#e8eee9]" },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Visão geral</h1>
          <p className={EVO.suave}>Clientes do Ponto.IA administrados pela Evolution Automation.</p>
        </div>
        <Link href="/evolution/clientes/novo" className={EVO.botao}>
          <Plus className="size-4" aria-hidden="true" /> Novo cliente
        </Link>
      </div>

      <section aria-label="Números da plataforma" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {cartoes.map(({ rotulo, valor, Icone, cor }) => (
          <div key={rotulo} className={`${EVO.cartao} p-4`}>
            <Icone className={`size-5 ${cor}`} aria-hidden="true" />
            <p className={`mt-2 text-3xl font-bold tabular-nums ${cor}`}>{valor}</p>
            <p className={`text-sm ${EVO.suave}`}>{rotulo}</p>
          </div>
        ))}
      </section>

      <section aria-labelledby="t-alertas" className={`${EVO.cartao} min-w-0`}>
        <h2 id="t-alertas" className="flex items-center gap-2 border-b border-white/10 px-4 py-3 font-semibold">
          <AlertTriangle className="size-5 text-amber-300" aria-hidden="true" />
          Precisa de atenção
        </h2>
        {r.alertas.length === 0 ? (
          <p className={`px-4 py-6 ${EVO.suave}`}>Nada pendente. Todos os clientes estão em dia.</p>
        ) : (
          <ul className="divide-y divide-white/10">
            {r.alertas.map((a, i) => (
              <li key={`${a.tipo}-${a.empresa_id}-${i}`}>
                <Link href={`/evolution/clientes/${a.empresa_id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-white/5">
                  <Building2 className="size-4 shrink-0 text-[#9aa8a0]" aria-hidden="true" />
                  <span className="font-semibold">{a.nome}</span>
                  <span className={`text-sm ${a.tipo === "teste_vencido" || a.tipo === "sem_dono" ? "text-amber-200" : EVO.suave}`}>{textoAlerta(a)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
