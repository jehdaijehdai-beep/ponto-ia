import { FileCheck2, FileSignature, FileSpreadsheet, FileText, Lock, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BotaoFechar, BotaoGerarNovamente, BotaoReabrir } from "@/components/fechamento/acoes";
import { exigirPerfil, VEEM_RELATORIOS } from "@/lib/auth/dal";
import { diaNoFuso } from "@/lib/batidas";
import { nomeCompetencia } from "@/lib/fechamento/pdf";
import { carregarRegras } from "@/lib/jornada/servidor";

export const metadata: Metadata = { title: "Fechamento do mês" };

type Fechamento = { id: string; competencia: string; status: "fechado" | "reaberto"; fechado_em: string; reaberto_em: string | null; motivo_reabertura: string | null };
type Documento = { id: string; fechamento_id: string; versao: number; codigo: string; gerado_em: string };

const quando = (iso: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(iso));

/** Fechamento mensal: trava o mês e gera o PDF + planilha para a contabilidade (sem e-mail: baixar e guardar). */
export default async function PaginaFechamento() {
  const { supabase, empresa } = await exigirPerfil(VEEM_RELATORIOS, { permitirSuspensa: true });
  const hoje = diaNoFuso(new Date());
  const mesAtual = hoje.slice(0, 7);
  const meses = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(Date.UTC(Number(mesAtual.slice(0, 4)), Number(mesAtual.slice(5, 7)) - 1 - i, 1));
    return d.toISOString().slice(0, 7);
  });
  const inicio = `${meses.at(-1)}-01`;

  const [{ data: fechs }, { data: docs }, { data: incompletos }, { data: pendentes }, { data: correcoes }] = await Promise.all([
    supabase.from("fechamentos_mensais").select("id, competencia, status, fechado_em, reaberto_em, motivo_reabertura").eq("empresa_id", empresa.empresa_id).gte("competencia", inicio),
    supabase.from("fechamentos_documentos").select("id, fechamento_id, versao, codigo, gerado_em").eq("empresa_id", empresa.empresa_id).order("versao", { ascending: false }),
    supabase.from("apuracao_diaria").select("data").eq("empresa_id", empresa.empresa_id).eq("situacao", "incompleto").gte("data", inicio),
    supabase.from("tratamentos_situacao").select("data_inicio").eq("empresa_id", empresa.empresa_id).eq("status", "pendente").gte("data_fim", inicio),
    supabase.from("marcacoes_ajustes_situacao").select("dia").eq("empresa_id", empresa.empresa_id).eq("status", "pendente").gte("dia", inicio),
  ]);
  const porMes = new Map(((fechs ?? []) as Fechamento[]).map((f) => [f.competencia.slice(0, 7), f]));
  // Só os meses desde que a empresa começou a usar o ponto (ou que já têm fechamento): nada de fechar mês vazio.
  const inicioMes = (await carregarRegras(supabase, empresa.empresa_id)).inicio_apuracao?.slice(0, 7) ?? mesAtual;
  const visiveis = meses.filter((m) => m >= inicioMes || porMes.has(m));
  // Assinaturas do espelho pelo Meu ponto (só dos meses fechados).
  type Assinatura = { funcionario_id: string; nome: string; decisao: "concordo" | "discordo" | null; comentario: string | null; assinado_em: string | null };
  const assinaturas = new Map<string, Assinatura[]>(
    await Promise.all(
      ((fechs ?? []) as Fechamento[])
        .filter((f) => f.status === "fechado")
        .map(async (f) => [f.id, ((await supabase.rpc("assinaturas_fechamento", { p_fechamento: f.id })).data ?? []) as Assinatura[]] as const),
    ),
  );
  const docAtual = (fid: string) => ((docs ?? []) as Documento[]).find((d) => d.fechamento_id === fid);
  const ehDono = empresa.perfil === "dono";
  const somenteLeitura = empresa.perfil === "contador";

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-3">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-muted text-primary">
          <FileCheck2 className="size-6" aria-hidden="true" />
        </span>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Fechamento do mês</h1>
          <p className="text-muted-foreground">
            {somenteLeitura ? "PDF e planilha dos meses fechados pela empresa, prontos para baixar." : "Trava o mês e gera o PDF e a planilha para a contabilidade. Os arquivos ficam guardados aqui para baixar quando quiser."}
          </p>
        </div>
      </div>

      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {visiveis.map((m) => {
          const nome = nomeCompetencia(m);
          const f = porMes.get(m);
          const doc = f ? docAtual(f.id) : undefined;
          const emAndamento = m >= mesAtual;
          const pend = [
            ...(() => {
              const n = (incompletos ?? []).filter((x) => (x.data as string).startsWith(m)).length;
              return n ? [`${n} dia(s) com batida faltando`] : [];
            })(),
            ...(() => {
              const n = (pendentes ?? []).filter((x) => (x.data_inicio as string).startsWith(m)).length;
              return n ? [`${n} atestado(s)/abono(s) aguardando aprovação`] : [];
            })(),
            ...(() => {
              const n = (correcoes ?? []).filter((x) => (x.dia as string).startsWith(m)).length;
              return n ? [`${n} correção(ões) de batida aguardando aprovação`] : [];
            })(),
          ];
          return (
            <li key={m} className="relative py-4 pr-4 pl-6">
              <span
                className={`absolute inset-y-4 left-0 w-1 rounded-r-full ${f?.status === "fechado" ? "bg-green-700" : emAndamento ? "bg-border" : "bg-orange-600"}`}
                aria-hidden="true"
              />
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="font-semibold first-letter:uppercase">{nome}</h2>
                  <p className="text-sm text-muted-foreground">
                    {emAndamento
                      ? "Mês em andamento — fecha depois do último dia."
                      : f?.status === "fechado"
                        ? `Fechado em ${quando(f.fechado_em)}${doc ? ` · versão ${doc.versao}` : ""}`
                        : f?.status === "reaberto"
                          ? `Reaberto em ${quando(f.reaberto_em!)}${f.motivo_reabertura ? ` — ${f.motivo_reabertura}` : ""}`
                          : "Aberto"}
                  </p>
                </div>
                {f?.status === "fechado" ? (
                  <span className="inline-flex items-center gap-1 rounded bg-green-50 px-2 py-0.5 text-xs font-semibold text-green-800">
                    <Lock className="size-3" aria-hidden="true" /> Fechado
                  </span>
                ) : (
                  <span className={`rounded px-2 py-0.5 text-xs font-semibold ${emAndamento ? "bg-muted text-muted-foreground" : "bg-orange-50 text-orange-900"}`}>{emAndamento ? "Em andamento" : f ? "Reaberto" : "Aberto"}</span>
                )}
              </div>

              {f?.status === "fechado" && (
                <div className="mt-3 flex flex-col gap-3">
                  {doc ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <a href={`/painel/fechamento/documento/${doc.id}/pdf`} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-on-primary hover:brightness-110">
                        <FileText className="size-4" aria-hidden="true" /> Baixar PDF
                      </a>
                      <a href={`/painel/fechamento/documento/${doc.id}/csv`} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold hover:bg-muted">
                        <FileSpreadsheet className="size-4" aria-hidden="true" /> Baixar planilha
                      </a>
                      <Link href={`/fechamento/${doc.codigo}`} target="_blank" className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-muted-foreground hover:bg-muted">
                        <ShieldCheck className="size-4" aria-hidden="true" /> Código {doc.codigo.slice(0, 8)}…
                      </Link>
                    </div>
                  ) : (
                    <Aviso>O mês está fechado, mas o PDF ainda não foi gerado.</Aviso>
                  )}
                  {(() => {
                    const lista = assinaturas.get(f.id) ?? [];
                    if (!lista.length) return null;
                    const ok = lista.filter((a) => a.decisao === "concordo");
                    const contra = lista.filter((a) => a.decisao === "discordo");
                    const falta = lista.length - ok.length - contra.length;
                    const novas = doc && lista.some((a) => a.assinado_em && a.assinado_em > doc.gerado_em);
                    return (
                      <details className="rounded-lg border border-border px-3 py-2 text-sm">
                        <summary className="flex min-h-9 cursor-pointer items-center gap-2 font-medium">
                          <FileSignature className="size-4 text-primary" aria-hidden="true" />
                          Espelhos: {ok.length} assinado(s){contra.length ? ` · ${contra.length} contestado(s)` : ""}{falta ? ` · ${falta} sem resposta` : ""}
                        </summary>
                        <ul className="mt-2 flex flex-col gap-1.5">
                          {lista.map((a) => (
                            <li key={a.funcionario_id}>
                              <strong>{a.nome}</strong>:{" "}
                              {a.decisao === "concordo" ? (
                                <span className="text-green-800">assinou em {quando(a.assinado_em!)}</span>
                              ) : a.decisao === "discordo" ? (
                                <span className="text-orange-900">não concordou em {quando(a.assinado_em!)} — “{a.comentario}”</span>
                              ) : (
                                <span className="text-muted-foreground">ainda não respondeu</span>
                              )}
                            </li>
                          ))}
                        </ul>
                        {novas && !somenteLeitura && (
                          <div className="mt-3">
                            <BotaoGerarNovamente fechamentoId={f.id} rotulo="Atualizar o PDF com as assinaturas" />
                          </div>
                        )}
                      </details>
                    );
                  })()}
                  <div className="flex flex-wrap gap-2">
                    {!doc && !somenteLeitura && <BotaoGerarNovamente fechamentoId={f.id} />}
                    {ehDono && <BotaoReabrir competencia={m} nome={nome} />}
                  </div>
                </div>
              )}
              {!emAndamento && f?.status !== "fechado" && somenteLeitura && <p className="mt-2 text-sm text-muted-foreground">A empresa ainda não fechou este mês.</p>}
              {!emAndamento && f?.status !== "fechado" && !somenteLeitura && (
                <div className="mt-3">
                  <BotaoFechar competencia={m} nome={nome} pendencias={pend} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground">
        O PDF tem um código de verificação e um QR Code: qualquer pessoa pode conferir em /fechamento/código se o documento é autêntico e se ainda é a versão em vigor. Só o dono reabre um mês fechado.
      </p>
    </div>
  );
}

function Aviso({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg border border-orange-700/30 bg-orange-50 px-3 py-2 text-sm text-orange-900">{children}</p>;
}
