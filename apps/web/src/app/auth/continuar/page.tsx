import type { EmailOtpType } from "@supabase/supabase-js";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginShell } from "@/components/login/login-shell";
import { BotaoEnviar } from "@/components/ui/botao";
import { caminhoInterno } from "@/lib/url";
import { usarLink } from "./actions";
import { TIPOS_LINK, tokenValido } from "./tipos";

export const metadata: Metadata = { title: "Continuar", robots: { index: false, follow: false } };

/** Passo de confirmação: o link só é usado quando a pessoa clica (a prévia do WhatsApp não gasta o link). */
export default async function PaginaContinuar({ searchParams }: { searchParams: Promise<{ token_hash?: string; type?: string; next?: string }> }) {
  const sp = await searchParams;
  const tipo = sp.type as EmailOtpType | undefined;
  if (!tokenValido(sp.token_hash) || !tipo || !TIPOS_LINK.includes(tipo)) redirect("/login?msg=link-invalido");
  const proximo = caminhoInterno(sp.next ?? null, "/painel");
  const convite = tipo === "invite";

  return (
    <LoginShell
      branding={null}
      titulo={convite ? "Bem-vindo ao Ponto.IA" : "Criar nova senha"}
      subtitulo={convite ? "Clique em continuar para criar a sua senha de acesso." : "Clique em continuar para criar uma nova senha."}
    >
      <form action={usarLink} className="flex flex-col gap-5">
        <input type="hidden" name="token_hash" value={sp.token_hash} />
        <input type="hidden" name="type" value={tipo} />
        <input type="hidden" name="next" value={proximo} />
        <BotaoEnviar textoCarregando="Abrindo…" className="w-full">
          Continuar
        </BotaoEnviar>
      </form>
    </LoginShell>
  );
}
