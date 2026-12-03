import { AlertTriangle, BadgeCheck, FileCheck2 } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { formatarCnpj, nomeCompetencia } from "@/lib/fechamento/pdf";
import { criarClienteServidor } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Verificação de fechamento de ponto", robots: { index: false } };

const SITUACAO = {
  valido: { icone: BadgeCheck, classe: "border-green-700/30 bg-green-50 text-green-800", texto: "Documento autêntico e em vigor (versão mais recente deste mês)." },
  substituido: { icone: AlertTriangle, classe: "border-orange-700/30 bg-orange-50 text-orange-900", texto: "Documento autêntico, mas SUBSTITUÍDO por uma versão mais nova. Peça o PDF atualizado à empresa." },
  reaberto: { icone: AlertTriangle, classe: "border-orange-700/30 bg-orange-50 text-orange-900", texto: "Documento autêntico, mas o mês foi REABERTO pela empresa e pode mudar. Aguarde o novo fechamento." },
} as const;

/** Página pública aberta pelo QR Code do PDF mensal: confirma autenticidade e versão. */
export default async function PaginaVerificacao({ params }: { params: Promise<{ codigo: string }> }) {
  const { codigo } = await params;
  if (!/^[0-9a-f]{32}$/.test(codigo)) notFound();
  const supabase = await criarClienteServidor();
  const { data } = await supabase.rpc("fechamento_por_codigo", { p_codigo: codigo }).maybeSingle<{
    razao_social: string; cnpj: string; competencia: string; versao: number; gerado_em: string; sha256_pdf: string; situacao: keyof typeof SITUACAO;
  }>();
  if (!data) notFound();
  const s = SITUACAO[data.situacao];
  const linhas: [string, string][] = [
    ["Empresa", data.razao_social],
    ["CNPJ", formatarCnpj(data.cnpj)],
    ["Competência", nomeCompetencia(data.competencia.slice(0, 7))],
    ["Versão", String(data.versao)],
    ["Gerado em", new Intl.DateTimeFormat("pt-BR", { dateStyle: "long", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(data.gerado_em))],
  ];
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col gap-6 px-5 py-10">
      <div className="flex items-center gap-3 text-xl font-bold">
        <FileCheck2 className="size-7 text-primary" aria-hidden="true" /> Fechamento mensal de ponto
      </div>
      <div className={`flex items-start gap-2 rounded-lg border px-4 py-3 text-sm ${s.classe}`} role="status">
        <s.icone className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
        {s.texto}
      </div>
      <dl className="divide-y divide-border rounded-xl border border-border bg-card">
        {linhas.map(([r, v]) => (
          <div key={r} className="flex gap-4 px-4 py-3">
            <dt className="w-28 shrink-0 text-sm text-muted-foreground">{r}</dt>
            <dd className="font-medium">{v}</dd>
          </div>
        ))}
        <div className="px-4 py-3">
          <dt className="text-sm text-muted-foreground">Impressão digital do arquivo (SHA-256)</dt>
          <dd className="mt-1 font-mono text-xs break-all">{data.sha256_pdf}</dd>
        </div>
      </dl>
      <p className="text-xs text-muted-foreground">
        Para provar que o PDF não foi alterado, calcule o SHA-256 do arquivo e compare com o valor acima. Esta página não mostra dados dos funcionários.
      </p>
    </main>
  );
}
