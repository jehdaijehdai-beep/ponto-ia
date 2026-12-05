import { AlertTriangle, CalendarRange, CheckCircle2, ChevronLeft, ChevronRight, Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AcoesGerador } from "@/components/escala/acoes-gerador";
import { GradeEscala, type DiaGrade, type LinhaGrade } from "@/components/escala/grade";
import { exigirPerfil, OPERAM } from "@/lib/auth/dal";
import { diaNoFuso, MES_REGEX, somarDias } from "@/lib/batidas";
import { conferirEscala, diasNoMes, estadoDoDia } from "@/lib/jornada/escala";
import { jornadaVigente } from "@/lib/jornada/jornada";
import { carregarFeriados, carregarJornadas, carregarRegras } from "@/lib/jornada/servidor";
import { feriadosDaFilial } from "@/lib/jornada/calendario";

export const metadata: Metadata = { title: "Escala de folgas" };

function mesVizinho(mes: string, n: number) {
  const [a, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7);
}
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** Escala de folgas do mês por filial, com a conferência das regras da EC 141/2026 para cada funcionário. */
export default async function PaginaEscala({ searchParams }: { searchParams: Promise<{ mes?: string; filial?: string }> }) {
  const { supabase, empresa } = await exigirPerfil(OPERAM);
  const mesAtual = diaNoFuso(new Date()).slice(0, 7);
  const limite = mesVizinho(mesAtual, 3);
  const { mes: mesParam, filial: filialParam } = await searchParams;
  const mes = mesParam && MES_REGEX.test(mesParam) && mesParam <= limite ? mesParam : mesAtual;
  const [ano, m] = mes.split("-").map(Number);
  const n = diasNoMes(ano, m);
  const primeiro = `${mes}-01`;
  const ultimo = `${mes}-${String(n).padStart(2, "0")}`;
  const desde = somarDias(primeiro, -21); // 3 semanas antes: domingos e sequência que vem do mês anterior

  const { data: filiais } = await supabase.from("filiais").select("id, nome").eq("empresa_id", empresa.empresa_id).eq("ativo", true).order("nome");
  const filial = (filiais ?? []).find((f) => f.id === filialParam) ?? (filiais ?? [])[0];

  const [{ data: funcs }, jornadas, regras, { data: folgas }, listaFeriados, { data: fechado }] = await Promise.all([
    supabase.from("funcionarios").select("id, nome, cargo").eq("empresa_id", empresa.empresa_id).eq("filial_id", filial?.id ?? "").eq("ativo", true).order("nome"),
    carregarJornadas(supabase, empresa.empresa_id),
    carregarRegras(supabase, empresa.empresa_id),
    supabase.from("escala_folgas").select("funcionario_id, data, compensa_data, origem").eq("empresa_id", empresa.empresa_id).gte("data", desde).lte("data", ultimo),
    carregarFeriados(supabase, primeiro, ultimo),
    supabase.from("fechamentos_mensais").select("id").eq("empresa_id", empresa.empresa_id).eq("competencia", primeiro).eq("status", "fechado").maybeSingle(),
  ]);
  const feriados = filial ? feriadosDaFilial(listaFeriados, filial.id) : new Map<string, string>();
  const dias: DiaGrade[] = Array.from({ length: n }, (_, i) => {
    const data = `${mes}-${String(i + 1).padStart(2, "0")}`;
    const dow = new Date(`${data}T12:00:00Z`).getUTCDay();
    return { data, dia: i + 1, semana: SEMANA[dow], domingo: dow === 0, feriado: feriados.get(data) };
  });

  const conferencias: { nome: string; erros: string[]; alertas: string[] }[] = [];
  const linhas: LinhaGrade[] = (funcs ?? []).map((f) => {
    const js = jornadas.filter((j) => j.funcionario_id === f.id);
    const escala = new Set((folgas ?? []).filter((x) => x.funcionario_id === f.id).map((x) => x.data as string));
    const estados = dias.map((d) => estadoDoDia(js, escala, d.data));
    const compensatorias = dias.map((d) => (folgas ?? []).some((x) => x.funcionario_id === f.id && x.data === d.data && x.compensa_data));
    const sugeridas = dias.map((d) => (folgas ?? []).some((x) => x.funcionario_id === f.id && x.data === d.data && x.origem === "gerador"));
    const todasFolgas = new Set<string>();
    const diasSemJornada = new Set<string>();
    for (let d = desde; d <= ultimo; d = somarDias(d, 1)) {
      const e = estadoDoDia(js, escala, d);
      if (e === "folga_fixa" || e === "folga_escala") todasFolgas.add(d);
      else if (e === "sem_jornada") diasSemJornada.add(d);
    }
    const semJornada = js.length === 0;
    const c = semJornada
      ? null
      : conferirEscala({ ano, mes: m, folgas: todasFolgas, atividade: regras.atividade, regimeCompensatorioCct: regras.regime_compensatorio_cct, semJornada: diasSemJornada });
    // Explica por que o gerador põe folga toda semana: a jornada tem menos folgas fixas do que a regra pede.
    const explicacoes: string[] = [];
    const jFim = jornadaVigente(js, ultimo);
    if (jFim && ultimo >= "2026-12-16" && !regras.regime_compensatorio_cct) {
      const fixas = jFim.dias.filter((x) => !x).length;
      if (fixas < 2)
        explicacoes.push(
          `A jornada tem ${fixas === 0 ? "nenhuma folga fixa" : "só 1 folga fixa"} por semana, e a partir de 16/12/2026 a EC 141 exige 2. Por isso o gerador sugere ${2 - fixas} folga(s) a mais em cada semana. Para não precisar, ajuste a jornada para 5 dias de trabalho (aba Jornada do funcionário) ou, se houver convenção coletiva, ative o regime compensatório em Regras.`,
        );
    }
    if (c && (c.erros.length || c.alertas.length || explicacoes.length)) conferencias.push({ nome: f.nome, erros: c.erros, alertas: [...explicacoes, ...c.alertas] });
    if (semJornada) conferencias.push({ nome: f.nome, erros: ["Sem jornada cadastrada: cadastre a jornada para montar a escala."], alertas: [] });
    return { id: f.id, nome: f.nome, cargo: f.cargo ?? "", estados, compensatorias, sugeridas, conforme: !!c && c.conforme, problemas: semJornada ? 1 : (c?.erros.length ?? 0) };
  });
  const nomeMes = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${primeiro}T12:00:00Z`));
  const qs = (novoMes: string) => `?mes=${novoMes}${filial ? `&filial=${filial.id}` : ""}`;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-muted text-primary">
            <CalendarRange className="size-6" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Escala de folgas</h1>
            <p className="text-muted-foreground">Toque no dia para marcar ou tirar a folga. A conferência da EC 141/2026 atualiza na hora.</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link href={qs(mesVizinho(mes, -1))} aria-label="Mês anterior" className="flex size-11 items-center justify-center rounded-lg border border-border bg-card hover:bg-muted">
            <ChevronLeft className="size-5" aria-hidden="true" />
          </Link>
          <span className="min-w-32 text-center font-semibold first-letter:uppercase sm:min-w-40">{nomeMes}</span>
          {mes >= limite ? (
            <span className="flex size-11 items-center justify-center rounded-lg border border-border opacity-40" aria-hidden="true">
              <ChevronRight className="size-5" />
            </span>
          ) : (
            <Link href={qs(mesVizinho(mes, 1))} aria-label="Próximo mês" className="flex size-11 items-center justify-center rounded-lg border border-border bg-card hover:bg-muted">
              <ChevronRight className="size-5" aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>

      {(filiais ?? []).length > 1 && (
        <nav aria-label="Filial" className="flex flex-wrap gap-2">
          {(filiais ?? []).map((f) => (
            <Link
              key={f.id}
              href={`?mes=${mes}&filial=${f.id}`}
              aria-current={f.id === filial?.id ? "page" : undefined}
              className={`inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium ${f.id === filial?.id ? "bg-primary text-on-primary" : "border border-border bg-card hover:bg-muted"}`}
            >
              {f.nome}
            </Link>
          ))}
        </nav>
      )}

      {fechado && (
        <p className="flex items-center gap-2 rounded-xl border border-green-700/30 bg-green-50 px-4 py-3 text-sm text-green-900" role="status">
          <Lock className="size-4 shrink-0" aria-hidden="true" /> Mês fechado: a escala fica só para consulta.
        </p>
      )}

      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-5 rounded border border-border bg-card" /> dia de trabalho (toque para dar folga)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="flex size-5 items-center justify-center rounded bg-primary text-[10px] font-semibold text-on-primary">F</span> folga marcada
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="flex size-5 items-center justify-center rounded border-2 border-dashed border-primary bg-primary/10 text-[10px] font-semibold text-primary">S</span> folga sugerida
          pelo gerador
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="flex size-5 items-center justify-center rounded bg-muted text-[10px] font-semibold">F</span> folga fixa da jornada
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="flex size-5 items-center justify-center rounded text-[10px] font-semibold text-muted-foreground">·</span> sem jornada (antes de começar a valer)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-5 rounded bg-primary/10" /> domingo
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-5 rounded bg-violet-50" /> feriado
        </span>
      </p>

      {filial && <AcoesGerador filial={filial.id} mes={mes} podeGerar={!fechado && mes >= mesAtual && linhas.length > 0} />}

      {linhas.length ? (
        <GradeEscala dias={dias} linhas={linhas} editavel={!fechado} />
      ) : (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-muted-foreground">Nenhum funcionário ativo nesta filial.</p>
      )}

      <section aria-labelledby="t-conf" className="rounded-xl border border-border bg-card p-4">
        <h2 id="t-conf" className="mb-2 flex items-center gap-2 font-semibold">
          {conferencias.some((c) => c.erros.length) ? (
            <AlertTriangle className="size-4 text-orange-700" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="size-4 text-green-700" aria-hidden="true" />
          )}
          Conferência da escala ({regras.atividade === "comercio" ? "comércio" : "demais atividades"})
        </h2>
        {conferencias.length === 0 ? (
          <p className="text-sm text-muted-foreground">Todas as escalas desta filial estão dentro da regra neste mês.</p>
        ) : (
          <ul className="space-y-3 text-sm">
            {conferencias.map((c) => (
              <li key={c.nome}>
                <p className="font-semibold">{c.nome}</p>
                {c.erros.map((e) => (
                  <p key={e} className="text-red-800">
                    • {e}
                  </p>
                ))}
                {c.alertas.map((a) => (
                  <p key={a} className="text-orange-900">
                    • {a}
                  </p>
                ))}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          Regras: 1 folga por semana até 15/12/2026 e 2 a partir de 16/12/2026{regras.regime_compensatorio_cct ? " (com convenção: média no mês e ao menos 1 por semana)" : ""}; no máximo 6 dias seguidos de trabalho; domingo de folga ao menos 1x a cada{" "}
          {regras.atividade === "comercio" ? "3 semanas (comércio)" : "4 semanas (preferencialmente)"}. Confirme com a convenção coletiva.
        </p>
      </section>
    </div>
  );
}
