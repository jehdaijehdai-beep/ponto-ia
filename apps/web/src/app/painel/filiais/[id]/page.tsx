import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormFilial } from "@/components/filiais/form-filial";
import { exigirPerfil, PODE_GERENCIAR } from "@/lib/auth/dal";
import type { Endereco } from "@/lib/filiais";

export const metadata: Metadata = { title: "Editar filial" };

export default async function PaginaEditarFilial({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, empresa } = await exigirPerfil(PODE_GERENCIAR);

  const [{ data: f }, { count }] = await Promise.all([
    supabase.from("filiais").select("id, nome, cnpj, fuso, endereco, ativo").eq("id", id).eq("empresa_id", empresa.empresa_id).maybeSingle(),
    supabase.from("funcionarios").select("id", { count: "exact", head: true }).eq("filial_id", id).eq("ativo", true),
  ]);
  if (!f) notFound();

  return (
    <div className="max-w-xl">
      <Link href="/painel/filiais" className="mb-4 inline-flex min-h-11 items-center gap-2 rounded text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Voltar para filiais
      </Link>
      <h1 className="mb-6 text-2xl font-bold tracking-tight">{f.nome}</h1>
      <div className="rounded-xl border border-border bg-card p-5">
        <FormFilial filial={{ ...f, endereco: f.endereco as Endereco }} funcionariosAtivos={count ?? 0} />
      </div>
    </div>
  );
}
