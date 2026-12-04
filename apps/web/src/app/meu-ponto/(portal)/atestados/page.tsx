import { FileHeart } from "lucide-react";
import type { Metadata } from "next";
import { FormAtestado } from "@/components/portal/form-atestado";
import { PortalShell, SemAcessoPortal } from "@/components/portal/shell";
import { diaNoFuso } from "@/lib/batidas";
import { ROTULO_TRATAMENTO } from "@/lib/jornada/calendario";
import { formatarMinutos } from "@/lib/jornada/regras";
import { carregarAtestados, carregarMeuPonto } from "@/lib/portal/servidor";

export const metadata: Metadata = { title: "Meus atestados", robots: { index: false } };

const STATUS = {
  pendente: { texto: "Aguardando o RH", classe: "bg-orange-50 text-orange-900" },
  aprovado: { texto: "Aprovado", classe: "bg-green-50 text-green-800" },
  recusado: { texto: "Recusado", classe: "bg-red-50 text-red-800" },
  cancelado: { texto: "Cancelado", classe: "bg-muted text-foreground" },
} as const;

const curta = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

export default async function PaginaMeusAtestados() {
  const hoje = diaNoFuso(new Date());
  const r = await carregarMeuPonto(hoje, hoje);
  if (!r.ok) return <SemAcessoPortal />;
  const f = r.dados.funcionario;
  const lista = await carregarAtestados();

  return (
    <PortalShell empresa={f.empresa} slug={f.slug} aba="atestados">
      <section className="rounded-xl border border-border bg-card p-5" aria-labelledby="titulo-enviar">
        <h1 id="titulo-enviar" className="mb-1 flex items-center gap-2 text-lg font-semibold">
          <FileHeart className="size-5 text-primary" aria-hidden="true" /> Enviar atestado
        </h1>
        <p className="mb-4 text-sm text-muted-foreground">Tire uma foto do atestado ou da declaração e mande direto para o RH.</p>
        <FormAtestado hoje={diaNoFuso(new Date(), f.fuso)} />
      </section>

      <section aria-labelledby="titulo-lista">
        <h2 id="titulo-lista" className="mb-2 font-semibold">Meus envios</h2>
        {lista.length ? (
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {lista.map((a) => (
              <li key={a.id} className="flex flex-col gap-1 px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{ROTULO_TRATAMENTO[a.tipo]}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS[a.status].classe}`}>{STATUS[a.status].texto}</span>
                </div>
                <span className="text-sm text-muted-foreground tabular-nums">
                  {a.data_inicio === a.data_fim ? curta(a.data_inicio) : `${curta(a.data_inicio)} a ${curta(a.data_fim)}`}
                  {a.dia_inteiro ? "" : ` · ${formatarMinutos(a.minutos ?? 0)}`}
                </span>
                {a.comentario_decisao && <span className="text-sm">RH: {a.comentario_decisao}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nenhum atestado ainda.</p>
        )}
      </section>
    </PortalShell>
  );
}
