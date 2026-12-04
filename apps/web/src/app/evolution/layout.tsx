import { LogOut } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { sair } from "@/app/login/actions";
import { NavEvolution } from "@/components/evolution/nav";
import { EVO } from "@/components/evolution/ui";
import { exigirEvolution } from "@/lib/auth/dal";

export const metadata: Metadata = { title: { template: "%s · Evolution", default: "Evolution" }, robots: { index: false, follow: false } };

/** Painel da Evolution Automation (dona da plataforma): só a equipe, sempre com 2FA. */
export default async function LayoutEvolution({ children }: { children: React.ReactNode }) {
  const { email } = await exigirEvolution();
  return (
    <div className={`min-h-dvh ${EVO.fundo} ${EVO.texto}`} style={{ colorScheme: "dark" }}>
      <header className="border-b border-white/10 bg-[#0d0c11]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6 lg:px-8">
          <Link href="/evolution" className="flex min-h-11 items-center gap-3" aria-label="Evolution Automation — visão geral">
            {/* eslint-disable-next-line @next/next/no-img-element -- logo estático pequeno */}
            <img src="/evolution/simbolo-128.png" alt="" width={36} height={42} className="h-10 w-auto" />
            <span className="leading-tight">
              <span className="block text-[15px] font-bold tracking-wide">EVOLUTION</span>
              <span className="block text-[11px] tracking-[0.2em] text-[#9aa8a0]">AUTOMATION</span>
            </span>
          </Link>
          <NavEvolution />
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden max-w-56 truncate text-sm text-[#9aa8a0] sm:inline" title={email}>
              {email}
            </span>
            <form action={sair}>
              <button type="submit" className={EVO.botaoSecundario}>
                <LogOut className="size-4" aria-hidden="true" /> Sair
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">{children}</main>
    </div>
  );
}
