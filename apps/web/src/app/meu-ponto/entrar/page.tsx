import type { Metadata } from "next";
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

  return (
    <LoginShell
      branding={branding}
      titulo="Meu ponto"
      subtitulo={branding ? `Suas batidas, folgas e banco de horas na ${branding.nome}.` : "Suas batidas, folgas e banco de horas."}
    >
      <FormEntrarPortal slug={branding?.slug ?? null} />
    </LoginShell>
  );
}
