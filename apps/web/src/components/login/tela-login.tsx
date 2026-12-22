import Link from "next/link";
import { redirect } from "next/navigation";
import { LoginShell } from "@/components/login/login-shell";
import { LoginForm } from "@/components/login/login-form";
import { Aviso } from "@/components/ui/aviso";
import { destinoAposLogin, obterSessao } from "@/lib/auth/dal";
import { obterBranding, resolverSlug } from "@/lib/branding";

// Mensagens fixas (nunca exibir texto vindo da URL).
const MENSAGENS: Record<string, { tipo: "sucesso" | "info"; texto: string }> = {
  "senha-alterada": { tipo: "sucesso", texto: "Senha salva. Agora entre com o seu e-mail e a nova senha." },
  "link-enviado": { tipo: "info", texto: "Se o e-mail estiver cadastrado, você receberá um link em instantes." },
  "link-invalido": { tipo: "info", texto: "O link expirou ou já foi usado. Peça um novo link a quem enviou o convite, ou use “Esqueci minha senha”." },
};

/** Tela de login compartilhada por /login e /{slug-da-empresa}. */
export async function TelaLogin({ slugParam, msg }: { slugParam?: string | null; msg?: string }) {
  if (await obterSessao()) redirect(await destinoAposLogin());

  const slug = await resolverSlug(slugParam);
  const branding = await obterBranding(slug);
  const mensagem = msg ? MENSAGENS[msg] : undefined;

  return (
    <LoginShell
      branding={branding}
      titulo="Entrar"
      subtitulo={branding ? `Acesse o painel de ponto da ${branding.nome}.` : "Acesse o painel de gestão de ponto."}
    >
      {mensagem && (
        <div className="mb-5">
          <Aviso tipo={mensagem.tipo}>{mensagem.texto}</Aviso>
        </div>
      )}
      <LoginForm slug={branding?.slug ?? null} />
      <p className="mt-6 text-center text-sm text-muted-foreground">
        É funcionário?{" "}
        <Link href={branding ? `/meu-ponto/entrar?empresa=${branding.slug}` : "/meu-ponto/entrar"} className="font-medium text-primary underline-offset-4 hover:underline">
          Entre no Meu ponto
        </Link>
      </p>
    </LoginShell>
  );
}
