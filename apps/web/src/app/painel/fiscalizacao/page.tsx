import { Download, FileClock, FileText, Landmark, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { exigirPerfil } from "@/lib/auth/dal";
import { diaNoFuso } from "@/lib/batidas";
import { EXPORTAM_FISCAL, identificacaoRep } from "@/lib/legal/servidor";

export const metadata: Metadata = { title: "Fiscalização (AFD e AEJ)" };

type Exportacao = { id: string; data_inicio: string; data_fim: string; marcacoes: number; criado_em: string };

const quando = (iso: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(iso));
const data = (d: string) => d.split("-").reverse().join("/");
const campo = "min-h-11 rounded-lg border border-border bg-card px-3";

/** Arquivos que o auditor fiscal do trabalho pode pedir (Portaria MTP 671/2021): AFD e AEJ. */
export default async function PaginaFiscalizacao() {
  const { supabase, empresa } = await exigirPerfil([...EXPORTAM_FISCAL], { permitirSuspensa: true });
  const hoje = diaNoFuso(new Date());
  const inicioMes = `${hoje.slice(0, 7)}-01`;
  const rep = identificacaoRep();
  const { data: historico } = await supabase
    .from("exportacoes_fiscais")
    .select("id, data_inicio, data_fim, marcacoes, criado_em")
    .eq("empresa_id", empresa.empresa_id)
    .order("criado_em", { ascending: false })
    .limit(10);
  const exportacoes = (historico ?? []) as Exportacao[];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-3">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-muted text-primary">
          <Landmark className="size-6" aria-hidden="true" />
        </span>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Fiscalização</h1>
          <p className="text-muted-foreground">Arquivos oficiais do ponto para entregar ao auditor fiscal do trabalho (Portaria 671/2021).</p>
        </div>
      </div>

      {rep.pendencias.length > 0 && (
        <Aviso tipo="alerta">
          <p className="font-semibold">Os arquivos já podem ser gerados, mas ainda falta a identificação oficial do programa:</p>
          <ul className="mt-1 list-disc pl-5">
            {rep.pendencias.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Aviso>
      )}

      <section aria-labelledby="t-gerar" className="rounded-xl border border-border bg-card p-4 sm:p-5">
        <h2 id="t-gerar" className="text-lg font-semibold">
          Gerar arquivos
        </h2>
        <form action="/painel/fiscalizacao/arquivo" method="get" className="mt-3 flex flex-col gap-4">
          <div className="flex flex-wrap gap-4">
            <label className="flex flex-col gap-1 text-sm font-medium">
              De
              <input type="date" name="de" required defaultValue={inicioMes} max={hoje} className={`${campo} font-normal`} />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Até
              <input type="date" name="ate" required defaultValue={hoje} max={hoje} className={`${campo} font-normal`} />
            </label>
          </div>
          <div className="flex flex-wrap gap-3">
            <Botao type="submit" name="tipo" value="afd">
              <Download className="size-4" aria-hidden="true" />
              Baixar AFD
            </Botao>
            <Botao type="submit" name="tipo" value="aej" variante="secundario">
              <Download className="size-4" aria-hidden="true" />
              Baixar AEJ
            </Botao>
          </div>
        </form>
        <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2">
          <div className="flex gap-2">
            <FileText className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div>
              <dt className="font-semibold">AFD — Arquivo Fonte de Dados</dt>
              <dd className="text-muted-foreground">Todas as batidas como foram registradas, com NSR, CPF e o código de segurança (SHA-256) de cada uma. Nenhuma correção entra aqui.</dd>
            </div>
          </div>
          <div className="flex gap-2">
            <FileClock className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div>
              <dt className="font-semibold">AEJ — Arquivo Eletrônico de Jornada</dt>
              <dd className="text-muted-foreground">A jornada tratada: horários contratuais, batidas incluídas ou desconsideradas (com motivo), faltas, folgas e banco de horas.</dd>
            </div>
          </div>
        </dl>
      </section>

      <Aviso tipo="info">
        A assinatura digital dos arquivos (arquivo .p7s, com certificado ICP-Brasil) será ligada assim que o certificado da empresa
        desenvolvedora for instalado. Cada download fica registrado abaixo, porque os arquivos contêm o CPF dos funcionários.
      </Aviso>

      <section aria-labelledby="t-hist" className="flex flex-col gap-3">
        <h2 id="t-hist" className="flex items-center gap-2 text-lg font-semibold">
          <ShieldCheck className="size-5 text-primary" aria-hidden="true" />
          Últimas exportações
        </h2>
        {exportacoes.length === 0 ? (
          <p className="text-muted-foreground">Nenhum arquivo gerado ainda.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border rounded-xl border border-border bg-card">
            {exportacoes.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <span>
                  Período <strong>{data(e.data_inicio)}</strong> a <strong>{data(e.data_fim)}</strong> · {e.marcacoes} batida(s)
                </span>
                <span className="text-muted-foreground">{quando(e.criado_em)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
