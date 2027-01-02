import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AtivarDigital, type MinhaChave } from "@/components/portal/ativar-digital";
import { BaterPonto } from "@/components/portal/bater-ponto";
import { PortalShell, SemAcessoPortal } from "@/components/portal/shell";
import { Aviso } from "@/components/ui/aviso";
import { obterSessao } from "@/lib/auth/dal";
import { diaNoFuso } from "@/lib/batidas";
import { carregarMeuPonto } from "@/lib/portal/servidor";
import type { ContextoBatida } from "./actions";

export const metadata: Metadata = { title: "Bater ponto", robots: { index: false } };

export default async function PaginaBaterPonto() {
  const hoje = diaNoFuso(new Date());
  const r = await carregarMeuPonto(hoje, hoje);
  if (!r.ok) return <SemAcessoPortal />;
  const f = r.dados.funcionario;
  const sessao = await obterSessao();
  if (!sessao) redirect("/meu-ponto/entrar");
  const { data } = await sessao.supabase.rpc("portal_batida_contexto");
  const ctx = data as ContextoBatida | null;
  const { data: chaves } = ctx?.liberada ? await sessao.supabase.rpc("portal_chaves_acesso") : { data: [] };

  return (
    <PortalShell empresa={f.empresa} slug={f.slug} aba="hoje">
      <div>
        <Link href="/meu-ponto" className="mb-2 inline-flex min-h-11 items-center gap-2 rounded text-sm font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden="true" /> Voltar
        </Link>
        <h1 className="text-2xl font-bold tracking-tight">Bater ponto</h1>
        <p className="mt-1 text-sm text-muted-foreground">{ctx?.filial ?? f.filial}</p>
      </div>
      {ctx?.liberada ? (
        <>
          <BaterPonto proxima={ctx.proxima} temArea={ctx.tem_area && !ctx.externa} temDigital={ctx.tem_digital} />
          <AtivarDigital chaves={(chaves ?? []) as MinhaChave[]} />
        </>
      ) : (
        <Aviso tipo="info">A batida pelo celular não está liberada para você. Use o tablet da empresa ou fale com o RH.</Aviso>
      )}
    </PortalShell>
  );
}
