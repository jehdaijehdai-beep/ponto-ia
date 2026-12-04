import { CalendarDays, Clock3, FileHeart, House, LogOut } from "lucide-react";
import Link from "next/link";
import { sairPortal } from "@/app/meu-ponto/actions";
import { Aviso } from "@/components/ui/aviso";
import { obterBranding } from "@/lib/branding";

type Aba = "hoje" | "mes" | "atestados";

function BotaoSair({ slug }: { slug: string | null }) {
  return (
    <form action={sairPortal}>
      {slug && <input type="hidden" name="slug" value={slug} />}
      <button type="submit" className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
        <LogOut className="size-4" aria-hidden="true" /> Sair
      </button>
    </form>
  );
}

/** Moldura do portal do funcionário (celular primeiro), com a marca da empresa. */
export async function PortalShell({ empresa, slug, aba, children }: { empresa: string; slug: string | null; aba: Aba; children: React.ReactNode }) {
  const branding = await obterBranding(slug);
  const estilo = branding ? ({ "--marca": branding.corPrimaria, "--marca-texto": branding.corTextoPrimaria } as React.CSSProperties) : undefined;
  const abas: { id: Aba; href: string; rotulo: string; icone: typeof House }[] = [
    { id: "hoje", href: "/meu-ponto", rotulo: "Hoje", icone: House },
    { id: "mes", href: "/meu-ponto/mes", rotulo: "Meu mês", icone: CalendarDays },
    { id: "atestados", href: "/meu-ponto/atestados", rotulo: "Atestados", icone: FileHeart },
  ];
  return (
    <div style={estilo} className="min-h-dvh bg-background">
      <header className="sticky top-0 z-10 border-b border-border bg-card/95 backdrop-blur">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-3 px-4 py-2">
          <div className="flex min-w-0 items-center gap-2">
            {branding?.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={branding.logoUrl} alt={branding.nome} className="h-8 w-auto max-w-[140px] object-contain" />
            ) : (
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-on-primary">
                <Clock3 className="size-5" aria-hidden="true" />
              </span>
            )}
            <span className="truncate font-semibold">{branding?.nome ?? empresa}</span>
          </div>
          <BotaoSair slug={slug} />
        </div>
        <nav aria-label="Meu ponto" className="mx-auto flex max-w-xl gap-1 px-2">
          {abas.map((a) => (
            <Link
              key={a.id}
              href={a.href}
              aria-current={a.id === aba ? "page" : undefined}
              className={`inline-flex min-h-11 items-center gap-2 border-b-2 px-3 text-sm font-semibold ${
                a.id === aba ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              <a.icone className="size-4" aria-hidden="true" /> {a.rotulo}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto flex max-w-xl flex-col gap-4 px-4 py-5">{children}</main>
    </div>
  );
}

/** Conta bloqueada pelo RH, funcionário desligado ou empresa suspensa. */
export function SemAcessoPortal() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-5">
      <h1 className="text-2xl font-bold">Acesso indisponível</h1>
      <Aviso tipo="info">O seu acesso ao Meu ponto está bloqueado no momento. Fale com o RH da sua empresa.</Aviso>
      <BotaoSair slug={null} />
    </div>
  );
}
