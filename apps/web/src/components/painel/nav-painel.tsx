"use client";

import { Bell, Building2, Clock, IdCard, LayoutDashboard, Palette, Tablet, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const ICONES = {
  visao: LayoutDashboard,
  batidas: Clock,
  funcionarios: IdCard,
  tablets: Tablet,
  filiais: Building2,
  notificacoes: Bell,
  equipe: Users,
  aparencia: Palette,
} as const;

type Item = { href: string; rotulo: string; icone: keyof typeof ICONES };

export function NavPainel({ itens }: { itens: readonly Item[] }) {
  const caminho = usePathname();
  return (
    <nav aria-label="Painel" className="mb-6 flex flex-wrap gap-2 text-sm print:hidden">
      {itens.map(({ href, rotulo, icone }) => {
        const Icone = ICONES[icone];
        const ativo = href === "/painel" ? caminho === href : caminho.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={ativo ? "page" : undefined}
            className={`flex min-h-11 items-center gap-2 rounded-lg px-3 font-medium transition-colors ${
              ativo ? "bg-primary text-on-primary" : "hover:bg-muted"
            }`}
          >
            <Icone className="size-4" aria-hidden="true" /> {rotulo}
          </Link>
        );
      })}
    </nav>
  );
}
