import { ArrowLeftRight, Clock3, KeyRound, LogOut } from "lucide-react";
import Link from "next/link";
import { sair } from "@/app/login/actions";
import { NavPainel } from "@/components/painel/nav-painel";
import { exigirPainel, PODE_GERENCIAR } from "@/lib/auth/dal";
import { obterBranding } from "@/lib/branding";

const ROTULO_PERFIL = { dono: "Dono", admin: "Administrador", rh: "RH", gestor: "Gestor", contador: "Contador" } as const;

/** Contador: só consulta (fechamentos, batidas e relatórios). */
const MENU_CONTADOR = [
  { href: "/painel", rotulo: "Visão geral", icone: "visao" },
  { href: "/painel/fechamento", rotulo: "Fechamento", icone: "fechamento" },
  { href: "/painel/batidas", rotulo: "Batidas", icone: "batidas" },
  { href: "/painel/banco-horas", rotulo: "Banco de horas", icone: "banco" },
  { href: "/painel/horas-extras", rotulo: "Horas extras", icone: "extras" },
  { href: "/painel/feriados", rotulo: "Feriados", icone: "feriados" },
] as const;

export default async function LayoutPainel({ children }: { children: React.ReactNode }) {
  const { empresa, empresas, email } = await exigirPainel();
  // O painel também usa a cor da marca da empresa (com contraste garantido pelo banco).
  const marca = empresa.slug ? await obterBranding(empresa.slug) : null;
  const estiloMarca = marca
    ? ({ "--marca": marca.corPrimaria, "--marca-texto": marca.corTextoPrimaria } as React.CSSProperties)
    : undefined;

  return (
    <div className="min-h-dvh" style={estiloMarca}>
      <header className="sticky top-0 z-10 border-b border-border bg-card/95 backdrop-blur print:hidden">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:gap-4 sm:px-6">
          <Link href="/painel" className="flex min-h-11 min-w-11 shrink-0 items-center gap-2 rounded font-bold text-foreground" aria-label="Ponto.IA — visão geral">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-on-primary">
              <Clock3 className="size-5" aria-hidden="true" />
            </span>
            <span className="hidden sm:inline">Ponto.IA</span>
          </Link>
          <span className="h-6 w-px bg-border" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-foreground">{empresa.nome_exibicao}</p>
            <p className="truncate text-xs text-muted-foreground">
              {ROTULO_PERFIL[empresa.perfil]} · {email}
            </p>
          </div>
          <nav aria-label="Conta" className="flex items-center gap-1">
            {empresas.length > 1 && (
              <Link
                href="/escolher-empresa"
                className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium hover:bg-muted"
              >
                <ArrowLeftRight className="size-4" aria-hidden="true" />
                <span className="hidden md:inline">Trocar empresa</span>
              </Link>
            )}
            <Link
              href="/painel/sessoes"
              className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium hover:bg-muted"
            >
              <KeyRound className="size-4" aria-hidden="true" />
              <span className="hidden md:inline">Minhas sessões</span>
            </Link>
            <form action={sair}>
              <button
                type="submit"
                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 text-sm font-medium hover:bg-muted"
              >
                <LogOut className="size-4" aria-hidden="true" />
                <span className="hidden md:inline">Sair</span>
              </button>
            </form>
          </nav>
        </div>
      </header>
      <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-8">
        <NavPainel
          itens={empresa.perfil === "contador" ? MENU_CONTADOR : [
            { href: "/painel", rotulo: "Visão geral", icone: "visao" },
            { href: "/painel/batidas", rotulo: "Batidas", icone: "batidas" },
            { href: "/painel/funcionarios", rotulo: "Funcionários", icone: "funcionarios" },
            { href: "/painel/tablets", rotulo: "Tablets", icone: "tablets" },
            { href: "/painel/banco-horas", rotulo: "Banco de horas", icone: "banco" },
            ...(["dono", "admin", "rh"].includes(empresa.perfil) ? ([{ href: "/painel/horas-extras", rotulo: "Horas extras", icone: "extras" }] as const) : []),
            ...(["dono", "admin", "rh"].includes(empresa.perfil) ? ([{ href: "/painel/fechamento", rotulo: "Fechamento", icone: "fechamento" }] as const) : []),
            { href: "/painel/escala", rotulo: "Escala", icone: "escala" },
            { href: "/painel/atestados", rotulo: "Atestados", icone: "atestados" },
            { href: "/painel/feriados", rotulo: "Feriados", icone: "feriados" },
            ...(["dono", "admin", "rh"].includes(empresa.perfil) ? ([{ href: "/painel/adequacao", rotulo: "Adequação EC 141", icone: "adequacao" }] as const) : []),
            { href: "/painel/notificacoes", rotulo: "Notificações", icone: "notificacoes" },
            ...(PODE_GERENCIAR.includes(empresa.perfil)
              ? ([
                  { href: "/painel/filiais", rotulo: "Filiais", icone: "filiais" },
                  { href: "/painel/equipe", rotulo: "Equipe", icone: "equipe" },
                  { href: "/painel/whatsapp", rotulo: "WhatsApp", icone: "whatsapp" },
                  { href: "/painel/aparencia", rotulo: "Aparência do login", icone: "aparencia" },
                ] as const)
              : []),
          ]}
        />
        {children}
      </div>
    </div>
  );
}
