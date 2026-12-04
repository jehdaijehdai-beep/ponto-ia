import { Layers, Plus } from "lucide-react";
import type { Metadata } from "next";
import { FormPlano } from "@/components/evolution/planos";
import { EVO } from "@/components/evolution/ui";
import { exigirEvolution } from "@/lib/auth/dal";
import { resumoPlano } from "@/lib/evolution/planos";
import type { PlanoCatalogo } from "@/lib/evolution/tipos";

export const metadata: Metadata = { title: "Planos" };

export default async function PaginaPlanos() {
  const { supabase } = await exigirEvolution();
  const { data } = await supabase.rpc("evolution_planos");
  const planos = (data ?? []) as PlanoCatalogo[];
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Planos</h1>
        <p className={EVO.suave}>O que cada plano permite. Mudar um plano vale na hora para todos os clientes dele; quem já passou do limite não perde nada, só não cadastra mais.</p>
      </div>

      {planos.map((p) => (
        <section key={p.id} aria-labelledby={`t-${p.id}`} className={`${EVO.cartao} p-5`}>
          <h2 id={`t-${p.id}`} className="flex flex-wrap items-center gap-2 text-lg font-semibold">
            <Layers className="size-5 text-[#9aa8a0]" aria-hidden="true" /> {p.nome}
            <span className={`text-sm font-normal ${EVO.suave}`}>
              · {p.clientes} cliente(s){!p.ativo && " · fora de venda"}
            </span>
          </h2>
          <p className={`mb-4 text-sm ${EVO.suave}`}>{resumoPlano(p)}</p>
          <details>
            <summary className={`${EVO.link} cursor-pointer text-sm`}>Editar</summary>
            <div className="mt-4">
              <FormPlano plano={p} />
            </div>
          </details>
        </section>
      ))}

      <section aria-labelledby="t-novo" className={`${EVO.cartao} p-5`}>
        <h2 id="t-novo" className="mb-4 flex items-center gap-2 text-lg font-semibold">
          <Plus className="size-5 text-[#9aa8a0]" aria-hidden="true" /> Novo plano
        </h2>
        <FormPlano />
      </section>
    </div>
  );
}
