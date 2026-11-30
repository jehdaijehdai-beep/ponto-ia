import { BadgeCheck, Clock3 } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TIPOS, type TipoMarcacao } from "@/components/quiosque/tipos";
import { criarClienteServidor } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Comprovante de registro de ponto", robots: { index: false } };

function formatarCnpj(c: string) {
  return c.length === 14 ? `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}` : c;
}

/** Comprovante do trabalhador (Portaria 671): aberto pelo QR Code do tablet. */
export default async function PaginaComprovante({ params }: { params: Promise<{ hash: string }> }) {
  const { hash } = await params;
  if (!/^[0-9a-f]{64}$/.test(hash)) notFound();

  const supabase = await criarClienteServidor();
  const { data } = await supabase.rpc("comprovante_por_hash", { p_hash: hash }).maybeSingle<{
    razao_social: string;
    cnpj: string;
    filial: string;
    funcionario: string;
    cpf_mascarado: string;
    tipo: TipoMarcacao;
    data_hora: string;
    fuso: string;
    nsr: number;
    hash: string;
  }>();
  if (!data) notFound();

  const quando = new Date(data.data_hora);
  const dia = new Intl.DateTimeFormat("pt-BR", { dateStyle: "full", timeZone: data.fuso }).format(quando);
  const hora = new Intl.DateTimeFormat("pt-BR", { timeStyle: "medium", timeZone: data.fuso }).format(quando);
  const tipo = TIPOS[data.tipo];

  const linhas: [string, string][] = [
    ["Empresa", data.razao_social],
    ["CNPJ", formatarCnpj(data.cnpj)],
    ["Local", data.filial],
    ["Trabalhador", data.funcionario],
    ["CPF", data.cpf_mascarado],
    ["Data", dia],
    ["Hora", `${hora} (${data.fuso})`],
    ["Marcação", tipo.rotulo],
    ["NSR", String(data.nsr)],
  ];

  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col gap-6 px-5 py-10">
      <div className="flex items-center gap-3 text-xl font-bold">
        <Clock3 className="size-7 text-primary" aria-hidden="true" /> Comprovante de registro de ponto
      </div>
      <div className="flex items-center gap-2 rounded-lg border border-green-700/30 bg-green-50 px-4 py-3 text-sm text-green-800">
        <BadgeCheck className="size-5 shrink-0" aria-hidden="true" />
        Registro autêntico encontrado no sistema Ponto.IA (REP-P).
      </div>
      <dl className="divide-y divide-border rounded-xl border border-border bg-card">
        {linhas.map(([rotulo, valor]) => (
          <div key={rotulo} className="flex gap-4 px-4 py-3">
            <dt className="w-28 shrink-0 text-sm text-muted-foreground">{rotulo}</dt>
            <dd className="font-medium first-letter:uppercase">{valor}</dd>
          </div>
        ))}
        <div className="px-4 py-3">
          <dt className="text-sm text-muted-foreground">Código de verificação (hash)</dt>
          <dd className="mt-1 font-mono text-xs break-all">{data.hash}</dd>
        </div>
      </dl>
      <p className="text-xs text-muted-foreground">
        Guarde este endereço. O código de verificação garante que o registro não foi alterado.
      </p>
    </main>
  );
}
