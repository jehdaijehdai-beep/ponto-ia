import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TelaLogin } from "@/components/login/tela-login";
import { slugValido } from "@/lib/tenant";

export const metadata: Metadata = { title: "Entrar" };

// app.pontoia.com.br/{slug-da-empresa} -> login com a marca da empresa.
// Slug inexistente mostra o login neutro (não revela se a empresa existe).
export default async function PaginaLoginEmpresa({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!slugValido(slug)) notFound();
  return <TelaLogin slugParam={slug} />;
}
