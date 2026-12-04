import type { Metadata } from "next";
import { FormNovoCliente } from "@/components/evolution/form-cliente";
import { EVO } from "@/components/evolution/ui";
import { exigirEvolution } from "@/lib/auth/dal";
import { resumoPlano } from "@/lib/evolution/planos";
import type { PlanoCatalogo } from "@/lib/evolution/tipos";

export const metadata: Metadata = { title: "Novo cliente" };

export default async function PaginaNovoCliente() {
  const { supabase } = await exigirEvolution();
  const { data } = await supabase.rpc("evolution_planos");
  const planos = ((data ?? []) as PlanoCatalogo[]).filter((p) => p.ativo).map((p) => ({ id: p.id, nome: p.nome, resumo: resumoPlano(p) }));
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Novo cliente</h1>
        <p className={EVO.suave}>Cria a empresa, a matriz e o endereço do login, e convida o dono.</p>
      </div>
      <FormNovoCliente planos={planos} />
    </div>
  );
}
