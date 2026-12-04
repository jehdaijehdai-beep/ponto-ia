import { FileHeart, Paperclip } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AcoesTratamento } from "@/components/atestados/acoes-tratamento";
import { FormTratamento } from "@/components/atestados/form-tratamento";
import { DecidirAjuste } from "@/components/batidas/decidir-ajuste";
import { TIPOS } from "@/components/quiosque/tipos";
import { COLUNAS_AJUSTE, type Ajuste } from "@/lib/ajustes";
import { exigirPerfil } from "@/lib/auth/dal";
import { diaNoFuso, formatarDia, horaNoFuso } from "@/lib/batidas";
import { ROTULO_STATUS, ROTULO_TRATAMENTO, type StatusTratamento, type TipoTratamento } from "@/lib/jornada/calendario";
import { formatarMinutos } from "@/lib/jornada/regras";

export const metadata: Metadata = { title: "Atestados e abonos" };

type Linha = {
  id: string;
  funcionario_id: string;
  tipo: TipoTratamento;
  data_inicio: string;
  data_fim: string;
  dia_inteiro: boolean;
  enviado_pelo_funcionario: boolean;
  minutos: number | null;
  motivo: string | null;
  anexo_path: string | null;
  status: StatusTratamento;
  comentario_decisao: string | null;
  criado_em: string;
};

const COR_STATUS: Record<StatusTratamento, string> = {
  pendente: "bg-orange-50 text-orange-900",
  aprovado: "bg-green-50 text-green-800",
  recusado: "bg-red-50 text-red-800",
  cancelado: "bg-muted text-muted-foreground",
};

const curta = (d: string) => formatarDia(d, { day: "2-digit", month: "2-digit", year: "numeric" });

export default async function PaginaAtestados({ searchParams }: { searchParams: Promise<{ funcionario?: string }> }) {
  const { supabase, empresa } = await exigirPerfil(["dono", "admin", "rh", "gestor"]);
  const aprova = ["dono", "admin", "rh"].includes(empresa.perfil);
  const { funcionario } = await searchParams;
  const filtro = funcionario && /^[0-9a-f-]{36}$/i.test(funcionario) ? funcionario : undefined;

  const [{ data: funcs }, { data: linhas }, { data: ajustesPend }] = await Promise.all([
    supabase.from("funcionarios").select("id, nome, ativo").eq("empresa_id", empresa.empresa_id).order("nome"),
    (() => {
      let q = supabase
        .from("tratamentos_situacao")
        .select("id, funcionario_id, tipo, data_inicio, data_fim, dia_inteiro, minutos, motivo, anexo_path, status, comentario_decisao, criado_em, enviado_pelo_funcionario")
        .eq("empresa_id", empresa.empresa_id)
        .order("criado_em", { ascending: false })
        .limit(100);
      if (filtro) q = q.eq("funcionario_id", filtro);
      return q.returns<Linha[]>();
    })(),
    (() => {
      let q = supabase
        .from("marcacoes_ajustes_situacao")
        .select(COLUNAS_AJUSTE)
        .eq("empresa_id", empresa.empresa_id)
        .eq("status", "pendente")
        .order("criado_em", { ascending: true })
        .limit(100);
      if (filtro) q = q.eq("funcionario_id", filtro);
      return q.returns<Ajuste[]>();
    })(),
  ]);
  const correcoes = ajustesPend ?? [];
  const nomes = new Map((funcs ?? []).map((f) => [f.id, f.nome as string]));
  const filtrado = filtro && nomes.has(filtro) ? filtro : undefined;
  const lista = linhas ?? [];
  const pendentes = lista.filter((l) => l.status === "pendente");
  const demais = lista.filter((l) => l.status !== "pendente");

  const Item = ({ l }: { l: Linha }) => (
    <li className="flex flex-col gap-2 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Link href={`/painel/batidas/funcionario/${l.funcionario_id}?mes=${l.data_inicio.slice(0, 7)}`} className="font-semibold hover:underline">
            {nomes.get(l.funcionario_id) ?? "Funcionário"}
          </Link>
          <p className="text-sm text-muted-foreground">
            {ROTULO_TRATAMENTO[l.tipo]} ·{" "}
            <span className="tabular-nums">
              {l.data_inicio === l.data_fim ? curta(l.data_inicio) : `${curta(l.data_inicio)} a ${curta(l.data_fim)}`}
              {l.dia_inteiro ? "" : ` · ${formatarMinutos(l.minutos ?? 0)}`}
            </span>
          </p>
        </div>
        <span className={`shrink-0 rounded px-2 py-0.5 text-xs font-semibold ${COR_STATUS[l.status]}`}>{ROTULO_STATUS[l.status]}</span>
      </div>
      {l.enviado_pelo_funcionario && <p className="text-xs font-medium text-primary">Enviado pelo funcionário no Meu ponto</p>}
      {l.motivo && <p className="text-sm">{l.motivo}</p>}
      {l.comentario_decisao && <p className="text-sm text-muted-foreground">Decisão: {l.comentario_decisao}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {l.anexo_path && aprova && (
          <a
            href={`/painel/atestados/anexo/${l.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm font-semibold hover:bg-muted"
          >
            <Paperclip className="size-4" aria-hidden="true" /> Ver documento
          </a>
        )}
        {l.anexo_path && !aprova && <span className="text-xs text-muted-foreground">Com documento anexado</span>}
        {aprova && (l.status === "pendente" || l.status === "aprovado") && <AcoesTratamento id={l.id} status={l.status} />}
      </div>
    </li>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-3">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-muted text-primary">
          <FileHeart className="size-6" aria-hidden="true" />
        </span>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Atestados e abonos</h1>
          <p className="text-muted-foreground">Justificam faltas e atrasos no cálculo das horas. A batida original nunca é alterada.</p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] [&>*]:min-w-0">
        <section aria-labelledby="t-lancar" className="h-fit rounded-xl border border-border bg-card p-5">
          <h2 id="t-lancar" className="mb-4 text-lg font-semibold">
            Lançar
          </h2>
          <FormTratamento
            funcionarios={(funcs ?? []).filter((f) => f.ativo).map((f) => ({ id: f.id, nome: f.nome }))}
            inicial={filtrado}
            hoje={diaNoFuso(new Date())}
            aprovaDireto={aprova}
          />
        </section>

        <div className="flex flex-col gap-6">
          {filtrado && (
            <p className="text-sm">
              Mostrando só <strong>{nomes.get(filtrado)}</strong>.{" "}
              <Link href="/painel/atestados" className="font-semibold underline">
                Ver todos
              </Link>
            </p>
          )}
          {correcoes.length > 0 && (
            <section aria-labelledby="t-correcoes">
              <h2 id="t-correcoes" className="mb-2 text-lg font-semibold">
                Correções de batida aguardando ({correcoes.length})
              </h2>
              <ul className="divide-y divide-border rounded-xl border border-orange-700/30 bg-card">
                {correcoes.map((a) => {
                  const hora = a.tipo === "incluir" ? a.data_hora && a.fuso && horaNoFuso(a.data_hora, a.fuso) : a.marcacao_data_hora && a.marcacao_fuso && horaNoFuso(a.marcacao_data_hora, a.marcacao_fuso);
                  const tipoB = a.tipo === "incluir" ? a.tipo_marcacao : a.marcacao_tipo;
                  return (
                    <li key={a.id} className="flex flex-col gap-2 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Link href={`/painel/batidas/funcionario/${a.funcionario_id}?mes=${a.dia.slice(0, 7)}`} className="font-semibold hover:underline">
                            {nomes.get(a.funcionario_id) ?? "Funcionário"}
                          </Link>
                          <p className="text-sm text-muted-foreground">
                            {a.tipo === "incluir" ? "Incluir batida esquecida" : "Desconsiderar batida"} ·{" "}
                            <span className="tabular-nums">
                              {curta(a.dia)} · {hora} {tipoB ? `(${TIPOS[tipoB].rotulo})` : ""}
                            </span>
                          </p>
                        </div>
                        {aprova && <DecidirAjuste ajuste={a.id} status="pendente" />}
                      </div>
                      <p className="text-xs font-medium text-primary">{a.origem === "funcionario" ? "Pedido pelo funcionário no Meu ponto" : "Lançada por um gestor"}</p>
                      <p className="text-sm">{a.motivo}</p>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {pendentes.length > 0 && (
            <section aria-labelledby="t-pendentes">
              <h2 id="t-pendentes" className="mb-2 text-lg font-semibold">
                Aguardando aprovação ({pendentes.length})
              </h2>
              <ul className="divide-y divide-border rounded-xl border border-orange-700/30 bg-card">
                {pendentes.map((l) => (
                  <Item key={l.id} l={l} />
                ))}
              </ul>
            </section>
          )}
          <section aria-labelledby="t-lancados">
            <h2 id="t-lancados" className="mb-2 text-lg font-semibold">
              Lançamentos
            </h2>
            {demais.length ? (
              <ul className="divide-y divide-border rounded-xl border border-border bg-card">
                {demais.map((l) => (
                  <Item key={l.id} l={l} />
                ))}
              </ul>
            ) : (
              <p className="rounded-xl border border-dashed border-border p-6 text-center text-muted-foreground">Nenhum lançamento ainda.</p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
