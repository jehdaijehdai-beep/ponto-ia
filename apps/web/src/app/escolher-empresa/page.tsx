import { Building2, ChevronRight, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { sair } from "@/app/login/actions";
import { LoginShell } from "@/components/login/login-shell";
import { exigirUsuario, minhasEmpresas } from "@/lib/auth/dal";
import { obterBranding, resolverSlug } from "@/lib/branding";
import { escolherEmpresa } from "./actions";

export const metadata: Metadata = { title: "Escolher empresa" };

const ROTULO_PERFIL = { dono: "Dono", admin: "Administrador", rh: "RH", gestor: "Gestor", contador: "Contador" } as const;

export default async function PaginaEscolherEmpresa() {
  await exigirUsuario();
  const empresas = await minhasEmpresas();
  if (empresas.length === 0) redirect("/sem-acesso");

  const branding = await obterBranding(await resolverSlug());

  return (
    <LoginShell branding={branding} titulo="Escolha a empresa" subtitulo="Sua conta tem acesso a mais de uma empresa.">
      <ul className="flex flex-col gap-3">
        {empresas.map((e) => (
          <li key={e.empresa_id}>
            <form action={escolherEmpresa}>
              <input type="hidden" name="empresa_id" value={e.empresa_id} />
              <button
                type="submit"
                className="flex min-h-16 w-full cursor-pointer items-center gap-4 rounded-xl border border-border bg-card px-4 py-3 text-left transition-colors duration-200 hover:border-primary hover:bg-muted"
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-primary">
                  <Building2 className="size-5" aria-hidden="true" />
                </span>
                <span className="flex-1">
                  <span className="block font-semibold text-foreground">{e.nome_exibicao}</span>
                  <span className="flex items-center gap-1 text-sm text-muted-foreground">
                    {ROTULO_PERFIL[e.perfil]}
                    {e.exige_2fa && (
                      <>
                        {" · "}
                        <ShieldCheck className="size-3.5" aria-hidden="true" /> 2FA
                      </>
                    )}
                  </span>
                </span>
                <ChevronRight className="size-5 text-muted-foreground" aria-hidden="true" />
              </button>
            </form>
          </li>
        ))}
      </ul>
      <form action={sair} className="mt-6 text-center">
        <button type="submit" className="min-h-11 cursor-pointer rounded px-2 text-sm font-medium text-muted-foreground hover:text-foreground hover:underline">
          Sair
        </button>
      </form>
    </LoginShell>
  );
}
