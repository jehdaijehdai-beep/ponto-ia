"use client";

import { Bell, Calculator, CalendarRange, FileCheck2, Building2, CalendarDays, Clock, FileHeart, IdCard, LayoutDashboard, MessageCircle, Palette, PiggyBank, Scale, Tablet, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

const ICONES = {
  visao: LayoutDashboard,
  batidas: Clock,
  funcionarios: IdCard,
  tablets: Tablet,
  filiais: Building2,
  notificacoes: Bell,
  banco: PiggyBank,
  horas: Calculator,
  escala: CalendarRange,
  whatsapp: MessageCircle,
  fechamento: FileCheck2,
  atestados: FileHeart,
  feriados: CalendarDays,
  adequacao: Scale,
  equipe: Users,
  aparencia: Palette,
} as const;

type Item = { href: string; rotulo: string; icone: keyof typeof ICONES };

/**
 * Menu do painel. No celular: uma linha só, deslizando para o lado (a página atual
 * fica sempre visível). No computador: quebra em várias linhas se precisar.
 */
export function NavPainel({ itens }: { itens: readonly Item[] }) {
  const caminho = usePathname();
  const ativoRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    ativoRef.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [caminho]);

  return (
    <nav aria-label="Painel" className="-mx-4 mb-6 print:hidden sm:mx-0">
      <ul className="flex snap-x gap-2 overflow-x-auto px-4 pb-1 text-sm [scrollbar-width:none] sm:flex-wrap sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden">
        {itens.map(({ href, rotulo, icone }) => {
          const Icone = ICONES[icone];
          const ativo = href === "/painel" ? caminho === href : caminho.startsWith(href);
          return (
            <li key={href} className="shrink-0 snap-start">
              <Link
                ref={ativo ? ativoRef : undefined}
                href={href}
                aria-current={ativo ? "page" : undefined}
                className={`flex min-h-11 items-center gap-2 rounded-lg px-3 font-medium whitespace-nowrap transition-colors ${
                  ativo ? "bg-primary text-on-primary" : "bg-card ring-1 ring-border hover:bg-muted sm:bg-transparent sm:ring-0"
                }`}
              >
                <Icone className="size-4" aria-hidden="true" /> {rotulo}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
