"use client";

import { Building2, LayoutDashboard, Layers, Plus, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const ITENS = [
  { href: "/evolution", rotulo: "Visão geral", Icone: LayoutDashboard },
  { href: "/evolution/clientes", rotulo: "Clientes", Icone: Building2 },
  { href: "/evolution/clientes/novo", rotulo: "Novo cliente", Icone: Plus },
  { href: "/evolution/planos", rotulo: "Planos", Icone: Layers },
  { href: "/evolution/configuracoes", rotulo: "Configurações", Icone: Settings },
] as const;

export function NavEvolution() {
  const caminho = usePathname();
  const ativo = (href: string) =>
    href === "/evolution" ? caminho === href : href === "/evolution/clientes" ? caminho.startsWith(href) && !caminho.endsWith("/novo") : caminho.startsWith(href);
  return (
    <nav aria-label="Menu da Evolution" className="order-last w-full sm:order-none sm:w-auto">
      <ul className="flex gap-1 overflow-x-auto">
        {ITENS.map(({ href, rotulo, Icone }) => (
          <li key={href}>
            <Link
              href={href}
              aria-current={ativo(href) ? "page" : undefined}
              className={`flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium whitespace-nowrap ${
                ativo(href) ? "bg-[#afc326]/15 text-[#d4e36b]" : "text-[#c9d6cd] hover:bg-white/5"
              }`}
            >
              <Icone className="size-4" aria-hidden="true" />
              {rotulo}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
