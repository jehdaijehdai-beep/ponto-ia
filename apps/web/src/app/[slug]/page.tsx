import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TelaLogin } from "@/components/login/tela-login";
import { slugValido } from "@/lib/tenant";

export const metadata: Metadata = { title: "Entrar" };

// app.pontoia.com.br/{slug-da-empresa} -> login com a marca da empresa.
// Slug inexistente mostra o login neutro (não revela se a empresa existe).
export default async function PaginaLoginEmpresa({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ msg?: string }> }) {
  const { slug } = await params;
  if (!slugValido(slug)) notFound();
  // msg só escolhe uma das mensagens fixas da tela (o texto da URL nunca é exibido).
  const { msg } = await searchParams;
  return <TelaLogin slugParam={slug} msg={typeof msg === "string" ? msg : undefined} />;
}
