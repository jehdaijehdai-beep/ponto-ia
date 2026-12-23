import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { LoginShell } from "@/components/login/login-shell";
import { FormEntrarPortal } from "@/components/portal/forms-acesso";
import { obterSessao } from "@/lib/auth/dal";
import { obterBranding } from "@/lib/branding";
import { slugValido } from "@/lib/tenant";

export const metadata: Metadata = { title: "Meu ponto — entrar", robots: { index: false } };

/** Entrada do portal do funcionário: CPF + senha (a senha é criada pelo link do RH). */
export default async function PaginaEntrarPortal({ searchParams }: { searchParams: Promise<{ empresa?: string }> }) {
  const sessao = await obterSessao();
  if (sessao) redirect(sessao.portal ? "/meu-ponto" : "/painel");

  const { empresa } = await searchParams;
  const candidato = ((await headers()).get("x-empresa-slug") || empresa || "").toLowerCase();
  const branding = await obterBranding(slugValido(candidato) ? candidato : null);

  // Volta para o login com a marca da empresa (ou o login geral, se não veio de uma empresa).
  const loginEmpresa = branding ? `/${branding.slug}` : slugValido(candidato) ? `/${candidato}` : "/login";

  return (
    <LoginShell
      branding={branding}
      titulo="Meu ponto"
      subtitulo={branding ? `Suas batidas, folgas e banco de horas na ${branding.nome}.` : "Suas batidas, folgas e banco de horas."}
    >
      <FormEntrarPortal slug={branding?.slug ?? null} />
      <Link
        href={loginEmpresa}
        className="mt-6 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> Voltar para o login da empresa
      </Link>
    </LoginShell>
  );
}
