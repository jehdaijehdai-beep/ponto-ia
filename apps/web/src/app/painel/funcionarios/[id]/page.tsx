import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BotaoNovoPin, FormEditarFuncionario } from "@/components/funcionarios/forms";
import { exigirPerfil } from "@/lib/auth/dal";

export const metadata: Metadata = { title: "Editar funcionário" };

export default async function PaginaEditarFuncionario({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, empresa } = await exigirPerfil(["dono", "admin", "rh"]);

  const [{ data: f }, { data: filiais }] = await Promise.all([
    supabase
      .from("funcionarios")
      .select("id, nome, cpf_mascarado, filial_id, cargo, departamento, data_admissao, ativo")
      .eq("id", id)
      .eq("empresa_id", empresa.empresa_id)
      .maybeSingle(),
    supabase.from("filiais").select("id, nome").eq("empresa_id", empresa.empresa_id).eq("ativo", true).order("nome"),
  ]);
  if (!f) notFound();

  return (
    <div className="max-w-xl">
      <Link href="/painel/funcionarios" className="mb-4 inline-flex min-h-11 items-center gap-2 rounded text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Voltar para funcionários
      </Link>
      <h1 className="text-2xl font-bold tracking-tight">{f.nome}</h1>
      <p className="mt-1 mb-6 font-mono text-sm text-muted-foreground">CPF {f.cpf_mascarado}</p>
      <div className="flex flex-col gap-6">
        <section className="rounded-xl border border-border bg-card p-5">
          <FormEditarFuncionario filiais={filiais ?? []} funcionario={f} />
        </section>
        <section className="rounded-xl border border-border bg-card p-5" aria-labelledby="titulo-pin">
          <h2 id="titulo-pin" className="mb-1 font-semibold">PIN do tablet</h2>
          <p className="mb-4 text-sm text-muted-foreground">Esqueceu o PIN? Gere um novo e entregue ao funcionário.</p>
          <BotaoNovoPin funcionarioId={f.id} nome={f.nome} />
        </section>
      </div>
    </div>
  );
}
