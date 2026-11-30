import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { FormEditarMembro } from "@/components/equipe/form-editar-membro";
import { exigirPerfil, PODE_GERENCIAR } from "@/lib/auth/dal";
import { carregarEquipe } from "../dados";

export const metadata: Metadata = { title: "Editar acesso" };

export default async function PaginaEditarMembro({ params }: { params: Promise<{ usuarioId: string }> }) {
  const { usuarioId: alvoId } = await params;
  const { supabase, empresa, usuarioId } = await exigirPerfil(PODE_GERENCIAR);
  if (alvoId === usuarioId) redirect("/painel/equipe"); // ninguém altera o próprio acesso

  const { membros, filiais } = await carregarEquipe(supabase, empresa.empresa_id);
  const membro = membros.find((m) => m.usuario_id === alvoId);
  if (!membro) notFound();

  const bloqueado = membro.perfil === "dono" && empresa.perfil !== "dono";

  return (
    <div className="max-w-xl">
      <Link href="/painel/equipe" className="mb-4 inline-flex min-h-11 items-center gap-2 rounded text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Voltar para a equipe
      </Link>
      <h1 className="text-2xl font-bold tracking-tight">{membro.nome || membro.email}</h1>
      <p className="mt-1 mb-6 text-muted-foreground">{membro.email}</p>
      {bloqueado ? (
        <p className="rounded-lg border border-border bg-card p-4 text-sm">Apenas um dono pode alterar o acesso de outro dono.</p>
      ) : (
        <div className="rounded-xl border border-border bg-card p-5">
          <FormEditarMembro meuPerfil={empresa.perfil} filiais={filiais} membro={membro} />
        </div>
      )}
    </div>
  );
}
