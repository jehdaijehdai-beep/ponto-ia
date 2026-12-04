import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ListaClientes } from "@/components/evolution/lista-clientes";
import { EVO, MensagemEvo } from "@/components/evolution/ui";
import { exigirEvolution } from "@/lib/auth/dal";
import type { ClienteLista } from "@/lib/evolution/tipos";

export const metadata: Metadata = { title: "Clientes" };

export default async function PaginaClientes({ searchParams }: { searchParams: Promise<{ excluido?: string }> }) {
  const sp = await searchParams;
  const { supabase } = await exigirEvolution();
  const { data } = await supabase.rpc("evolution_clientes");
  const clientes = (data ?? []) as ClienteLista[];
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Clientes</h1>
          <p className={EVO.suave}>{clientes.length} empresa(s) cadastrada(s).</p>
        </div>
        <Link href="/evolution/clientes/novo" className={EVO.botao}>
          <Plus className="size-4" aria-hidden="true" /> Novo cliente
        </Link>
      </div>
      {/* Mensagem fixa: da URL só vem a escolha de mostrar ou não. */}
      {sp.excluido === "1" && <MensagemEvo tipo="sucesso">Cliente excluído de vez.</MensagemEvo>}
      <ListaClientes clientes={clientes} />
    </div>
  );
}
