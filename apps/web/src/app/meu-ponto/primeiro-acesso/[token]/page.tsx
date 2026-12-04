import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LoginShell } from "@/components/login/login-shell";
import { FormCriarSenha } from "@/components/portal/forms-acesso";
import { Aviso } from "@/components/ui/aviso";
import { obterBranding } from "@/lib/branding";
import { criarClienteAdmin } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Meu ponto — primeiro acesso", robots: { index: false }, referrer: "no-referrer" };

/** Link de primeiro acesso (ou de nova senha) enviado pelo RH: uso único, vale 72 horas. */
export default async function PaginaPrimeiroAcesso({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[0-9a-f]{48}$/.test(token)) notFound();

  // Só o primeiro nome e o nome da empresa (nada de CPF ou dados do cadastro).
  const { data } = await criarClienteAdmin()
    .rpc("portal_convite_info", { p_token: token })
    .maybeSingle<{ primeiro_nome: string; empresa_nome: string; slug: string | null }>();
  const branding = await obterBranding(data?.slug ?? null);

  if (!data) {
    return (
      <LoginShell branding={null} titulo="Link vencido">
        <Aviso tipo="info">Este link venceu ou já foi usado. Peça um novo link de acesso ao RH da sua empresa.</Aviso>
      </LoginShell>
    );
  }
  return (
    <LoginShell branding={branding} titulo={`Olá, ${data.primeiro_nome}!`} subtitulo={`Crie sua senha para acompanhar o seu ponto na ${data.empresa_nome}.`}>
      <FormCriarSenha token={token} />
      <p className="mt-6 text-sm text-muted-foreground">
        Depois, para entrar, use o seu CPF e esta senha. Você vê as suas batidas, os comprovantes, o banco de horas e as próximas folgas.
      </p>
    </LoginShell>
  );
}
