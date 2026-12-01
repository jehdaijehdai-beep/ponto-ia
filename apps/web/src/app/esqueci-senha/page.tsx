import type { Metadata } from "next";
import Link from "next/link";
import { LoginShell } from "@/components/login/login-shell";
import { BotaoEnviar } from "@/components/ui/botao";
import { Campo } from "@/components/ui/campo";
import { obterBranding, resolverSlug } from "@/lib/branding";
import { solicitarRedefinicao } from "./actions";

export const metadata: Metadata = { title: "Esqueci minha senha" };

export default async function PaginaEsqueciSenha({ searchParams }: { searchParams: Promise<{ empresa?: string }> }) {
  const { empresa } = await searchParams;
  const branding = await obterBranding(await resolverSlug(empresa));

  return (
    <LoginShell
      branding={branding}
      titulo="Esqueci minha senha"
      subtitulo="Informe seu e-mail. Se ele estiver cadastrado, enviaremos um link para criar uma nova senha."
    >
      <form action={solicitarRedefinicao} className="flex flex-col gap-5">
        <Campo rotulo="E-mail" name="email" type="email" autoComplete="username" inputMode="email" required autoFocus />
        <BotaoEnviar textoCarregando="Enviando…" className="w-full">
          Enviar link
        </BotaoEnviar>
        <Link
          href={branding ? `/${branding.slug}` : "/login"}
          className="inline-flex min-h-11 items-center self-center rounded text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          Voltar para o login
        </Link>
      </form>
    </LoginShell>
  );
}
