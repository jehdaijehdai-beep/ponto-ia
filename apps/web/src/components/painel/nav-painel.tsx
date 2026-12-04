"use client";

import {
  Bell, Building2, Calculator, CalendarDays, CalendarRange, Clock, FileCheck2, FileHeart, IdCard, Landmark, LayoutDashboard, Menu, MessageCircle, Palette, PiggyBank, Scale, Tablet, Users, X,
} from "lucide-react";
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
  fiscalizacao: Landmark,
  atestados: FileHeart,
  feriados: CalendarDays,
  adequacao: Scale,
  equipe: Users,
  aparencia: Palette,
} as const;

export type ItemMenu = { href: string; rotulo: string; icone: keyof typeof ICONES };
export type GrupoMenu = { titulo: string; itens: readonly ItemMenu[] };

const ativoEm = (caminho: string, href: string) => (href === "/painel" ? caminho === href : caminho === href || caminho.startsWith(`${href}/`));

function Lista({ grupos, caminho }: { grupos: readonly GrupoMenu[]; caminho: string }) {
  return (
    <div className="flex flex-col gap-5">
      {grupos.map((g) => (
        <div key={g.titulo}>
          <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-lateral-texto/60 uppercase">{g.titulo}</p>
          <ul className="flex flex-col gap-0.5">
            {g.itens.map(({ href, rotulo, icone }) => {
              const Icone = ICONES[icone];
              const ativo = ativoEm(caminho, href);
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={ativo ? "page" : undefined}
                    className={`relative flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${
                      ativo ? "bg-lateral-hover text-white" : "text-lateral-texto hover:bg-lateral-hover hover:text-white"
                    }`}
                  >
                    {ativo && <span className="absolute inset-y-2 left-0 w-1 rounded-full bg-lateral-ativo" aria-hidden="true" />}
                    <Icone className={`size-[18px] shrink-0 ${ativo ? "text-lateral-ativo" : ""}`} aria-hidden="true" />
                    {rotulo}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

/**
 * Menu do painel, agrupado (Dia a dia · Horas · Pessoas · Configurações).
 * Computador: barra lateral fixa. Celular: barra no topo com o botão "Menu" (gaveta) e 4 atalhos embaixo.
 * `marca` e `conta` vêm prontos do servidor (logo/empresa e trocar empresa/sessões/sair).
 */
export function NavPainel({
  grupos,
  atalhos,
  marca,
  conta,
}: {
  grupos: readonly GrupoMenu[];
  atalhos: readonly ItemMenu[];
  marca: React.ReactNode;
  conta: React.ReactNode;
}) {
  const caminho = usePathname();
  const gaveta = useRef<HTMLDialogElement>(null);

  // Trocou de página: fecha a gaveta.
  useEffect(() => {
    gaveta.current?.close();
  }, [caminho]);

  return (
    <>
      {/* Computador */}
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 flex-col bg-lateral print:hidden lg:flex">
        <div className="border-b border-white/10 px-4 py-4">{marca}</div>
        <nav aria-label="Painel" className="flex-1 overflow-y-auto px-3 py-4 [scrollbar-width:thin]">
          <Lista grupos={grupos} caminho={caminho} />
        </nav>
        <div className="border-t border-white/10 px-3 py-3">{conta}</div>
      </aside>

      {/* Celular e tablet: topo */}
      <header className="sticky top-0 z-20 flex h-14 items-center gap-2 bg-lateral px-3 print:hidden lg:hidden">
        <button
          type="button"
          onClick={() => gaveta.current?.showModal()}
          className="flex size-11 cursor-pointer items-center justify-center rounded-lg text-white hover:bg-lateral-hover"
          aria-label="Abrir o menu"
        >
          <Menu className="size-6" aria-hidden="true" />
        </button>
        <div className="min-w-0 flex-1">{marca}</div>
      </header>

      <dialog
        ref={gaveta}
        aria-label="Menu do painel"
        className="m-0 h-dvh max-h-dvh w-[min(86vw,320px)] max-w-none bg-lateral p-0 backdrop:bg-black/60 lg:hidden"
        onClick={(e) => e.target === e.currentTarget && gaveta.current?.close()}
      >
        <div className="flex h-full flex-col">
          <div className="flex items-center gap-2 border-b border-white/10 px-3 py-3">
            <div className="min-w-0 flex-1">{marca}</div>
            <button type="button" onClick={() => gaveta.current?.close()} className="flex size-11 cursor-pointer items-center justify-center rounded-lg text-white hover:bg-lateral-hover" aria-label="Fechar o menu">
              <X className="size-6" aria-hidden="true" />
            </button>
          </div>
          <nav aria-label="Painel" className="flex-1 overflow-y-auto px-3 py-4">
            <Lista grupos={grupos} caminho={caminho} />
          </nav>
          <div className="border-t border-white/10 px-3 py-3">{conta}</div>
        </div>
      </dialog>

      {/* Celular: atalhos embaixo */}
      <nav aria-label="Atalhos" className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-card pb-[env(safe-area-inset-bottom)] print:hidden lg:hidden">
        <ul className="grid grid-cols-4">
          {atalhos.map(({ href, rotulo, icone }) => {
            const Icone = ICONES[icone];
            const ativo = ativoEm(caminho, href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={ativo ? "page" : undefined}
                  className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${ativo ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}
                >
                  <Icone className="size-5" aria-hidden="true" />
                  {rotulo}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
