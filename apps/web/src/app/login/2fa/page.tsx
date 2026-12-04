import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { sair } from "@/app/login/actions";
import { Cadastrar2FA, Verificar2FA } from "@/components/login/form-2fa";
import { LoginShell } from "@/components/login/login-shell";
import { destinoAposLogin, exigirUsuario } from "@/lib/auth/dal";
import { obterBranding, resolverSlug } from "@/lib/branding";
import { caminhoInterno } from "@/lib/url";

export const metadata: Metadata = { title: "Verificação em duas etapas" };

export default async function Pagina2FA({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { supabase, aal } = await exigirUsuario();
  const { next } = await searchParams;
  const proximo = next ? caminhoInterno(next) : undefined;

  const { data: fatores } = await supabase.auth.mfa.listFactors();
  const temFator = (fatores?.totp?.length ?? 0) > 0;
  if (temFator && aal === "aal2") redirect(proximo ?? (await destinoAposLogin()));

  const branding = await obterBranding(await resolverSlug());

  return (
    <LoginShell
      branding={branding}
      titulo={temFator ? "Verificação em duas etapas" : "Ative a verificação em duas etapas"}
      subtitulo={temFator ? "Confirme que é você para continuar." : "Leva menos de 1 minuto."}
    >
      {temFator ? <Verificar2FA proximo={proximo} /> : <Cadastrar2FA />}
      <form action={sair} className="mt-6 text-center">
        <button type="submit" className="min-h-11 cursor-pointer rounded px-2 text-sm font-medium text-muted-foreground hover:text-foreground hover:underline">
          Sair e entrar com outra conta
        </button>
      </form>
    </LoginShell>
  );
}
