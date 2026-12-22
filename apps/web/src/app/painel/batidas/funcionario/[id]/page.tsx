import { AlertTriangle, ArrowLeft, CalendarDays, ChevronLeft, ChevronRight, FilePlus2, FolderOpen, Lock, PiggyBank } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BotaoRecalcular } from "@/components/banco-horas/botao-recalcular";
import { BotaoCompensar } from "@/components/escala/botao-compensar";
import { CelulaBatidas } from "@/components/batidas/celula-batidas";
import { CorrigirDia } from "@/components/batidas/corrigir-dia";
import { DecidirAjuste } from "@/components/batidas/decidir-ajuste";
import { batidasEfetivas, COLUNAS_AJUSTE, ROTULO_STATUS_AJUSTE, type Ajuste } from "@/lib/ajustes";
import { ORDEM_TIPOS, TIPOS } from "@/components/quiosque/tipos";
import { exigirPainel } from "@/lib/auth/dal";
import { buscarBatidas, diaNoFuso, formatarDia, horaNoFuso, MES_REGEX, porTipo, somarDias, type Batida } from "@/lib/batidas";
import { apurarDia, type ApuracaoDia } from "@/lib/jornada/apuracao";
import { textoAlerta } from "@/lib/jornada/alertas";
import { alertasFuncionamento, feriadosDaFilial, tratamentoDoDia, type HorarioFuncionamento } from "@/lib/jornada/calendario";
import { resumirExtrato, ROTULO_LANCAMENTO } from "@/lib/jornada/banco";
import { jornadaVigente } from "@/lib/jornada/jornada";
import { formatarMinutos, formatarReais } from "@/lib/jornada/regras";
import { calendarioDsr, custoPeriodo } from "@/lib/jornada/custos";
import { COLUNAS_DIA_APURADO, comSinal, fraseDaConta, resumirHoras, type DiaApurado } from "@/lib/jornada/horas-mes";
import { carregarExtrato, carregarFeriados, carregarJornadas, carregarRegras, carregarRemuneracoes, carregarSaldos, carregarTratamentos } from "@/lib/jornada/servidor";

export const metadata: Metadata = { title: "Pasta do funcionário" };

const CURTO = { entrada: "Ent.", saida_almoco: "S. alm.", volta_almoco: "V. alm.", saida: "Saída" } as const;

/** Minutos desde 00:00 no fuso da filial. */
function minutosLocais(dataHora: string, fuso: string) {
  const p = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: fuso }).formatToParts(new Date(dataHora));
  return Number(p.find((x) => x.type === "hour")!.value) * 60 + Number(p.find((x) => x.type === "minute")!.value);
}

function CelulaSaldo({ a, feriado, tratamento, fora }: { a: ApuracaoDia | null; feriado?: string; tratamento?: string; fora?: string }) {
  if (fora) return <span className="text-xs text-muted-foreground">{fora}</span>;
  if (!a) return <span className="text-muted-foreground">—</span>;
  if (feriado && a.trabalhadoMin === 0 && a.situacao !== "em_andamento") return <span className="rounded bg-violet-50 px-1.5 py-0.5 font-semibold text-violet-800">feriado</span>;
  if (a.situacao === "em_andamento") return <span className="text-muted-foreground">em curso</span>;
  if (a.situacao === "incompleto") return <span className="font-semibold text-orange-800">incompleto</span>;
  if (a.falta === "injustificada") return <span className="rounded bg-red-50 px-1.5 py-0.5 font-semibold text-red-800">Falta</span>;
  if (a.falta === "justificada")
    return <span className="rounded bg-blue-50 px-1.5 py-0.5 font-semibold text-blue-800">{tratamento?.startsWith("Atestado") ? "Atestado" : tratamento?.startsWith("Folga") ? "Folga (banco)" : "Abonada"}</span>;
  if (a.situacao === "repouso" && a.trabalhadoMin === 0) return <span className="text-muted-foreground">folga</span>;
  if (a.saldoMin === 0) return <span className="text-muted-foreground">{a.abonadoMin ? "0 · abono" : "0"}</span>;
  return (
    <span className={`font-semibold tabular-nums ${a.saldoMin > 0 ? "text-green-800" : "text-red-800"}`}>
      {a.saldoMin > 0 ? "+" : ""}
      {formatarMinutos(a.saldoMin)}
    </span>
  );
}


function mesVizinho(mes: string, n: number) {
  const [a, m] = mes.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

/** "Pasta" do funcionário: o mês inteiro, dia por dia, com os 4 horários. */
export default async function PastaFuncionario({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ mes?: string }>;
}) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, empresa } = await exigirPainel();
  const hoje = diaNoFuso(new Date());
  const mesAtual = hoje.slice(0, 7);
  const { mes: mesParam } = await searchParams;
  const mes = mesParam && MES_REGEX.test(mesParam) && mesParam <= mesAtual ? mesParam : mesAtual;

  const { data: f } = await supabase
    .from("funcionarios")
    .select("id, nome, cargo, departamento, filial_id, ativo, data_admissao, filiais(nome, horario_funcionamento)")
    .eq("id", id)
    .eq("empresa_id", empresa.empresa_id)
    .maybeSingle<{ id: string; nome: string; cargo: string | null; departamento: string | null; filial_id: string; ativo: boolean; data_admissao: string | null; filiais: { nome: string; horario_funcionamento: HorarioFuncionamento } | null }>();
  if (!f) notFound();

  const primeiro = `${mes}-01`;
  const ultimoDoMes = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const ultimo = ultimoDoMes > hoje ? hoje : ultimoDoMes;
  const gere = ["dono", "admin", "rh"].includes(empresa.perfil);
  const veValores = gere || empresa.perfil === "contador";
  const [batidas, jornadas, regras, listaFeriados, tratamentos, saldos, extrato, salarios, { data: fechamento }, { data: oficiais }] = await Promise.all([
    buscarBatidas(supabase, empresa.empresa_id, { de: primeiro, ate: ultimo, funcionarioId: f.id }),
    carregarJornadas(supabase, empresa.empresa_id, f.id),
    carregarRegras(supabase, empresa.empresa_id),
    carregarFeriados(supabase, primeiro, ultimoDoMes),
    carregarTratamentos(supabase, empresa.empresa_id, { funcionarioId: f.id, de: primeiro, ate: ultimoDoMes }),
    carregarSaldos(supabase, empresa.empresa_id, f.id),
    carregarExtrato(supabase, f.id, primeiro, ultimoDoMes),
    veValores ? carregarRemuneracoes(supabase, empresa.empresa_id, f.id) : Promise.resolve([]),
    supabase.from("fechamentos_mensais").select("status, fechado_em").eq("empresa_id", empresa.empresa_id).eq("competencia", primeiro).eq("status", "fechado").maybeSingle(),
    // Cálculo oficial dos dias encerrados: o mesmo do banco de horas, do Horas do mês, do fechamento e do Meu ponto.
    supabase
      .from("apuracao_diaria")
      .select(`${COLUNAS_DIA_APURADO}, noturno_min, intervalo_min, tolerancia_aplicada, alertas`)
      .eq("funcionario_id", f.id)
      .gte("data", primeiro)
      .lte("data", ultimoDoMes)
      .returns<(DiaApurado & { noturno_min: number; intervalo_min: number | null; tolerancia_aplicada: boolean; alertas: string[] | null })[]>(),
  ]);
  const oficialDoDia = new Map((oficiais ?? []).map((o) => [o.data, o]));
  // Correções de batida do mês (incluir esquecida / desconsiderar errada).
  const { data: ajustesMes } = await supabase.from("marcacoes_ajustes_situacao").select(COLUNAS_AJUSTE).eq("funcionario_id", f.id).gte("dia", primeiro).lte("dia", ultimoDoMes).order("criado_em", { ascending: false });
  const ajustes = (ajustesMes ?? []) as Ajuste[];
  const ajustesVivos = ajustes.filter((a) => a.status === "aprovado" || a.status === "pendente");
  const ajustesDoDia = (d: string) => ajustesVivos.filter((a) => a.dia === d);
  const podeCorrigir = ["dono", "admin", "rh", "gestor"].includes(empresa.perfil);
  const saldo = saldos[0] ?? { saldo_antigo_min: 0, saldo_novo_min: 0, saldo_total_min: 0, atualizado_em: null };
  const feriados = feriadosDaFilial(listaFeriados, f.filial_id);
  // Escala da semana inteira (a compensação pode cair no mês vizinho, na mesma semana).
  const { data: escalaMes } = await supabase
    .from("escala_folgas")
    .select("data, compensa_data")
    .eq("funcionario_id", f.id)
    .gte("data", somarDias(primeiro, -6))
    .lte("data", somarDias(ultimoDoMes, 6));
  const folgasEscala = new Set((escalaMes ?? []).map((x) => x.data as string));
  // repouso trabalhado → dia da folga que o compensa (mesma semana, sem dobra)
  const compensacoes = new Map((escalaMes ?? []).filter((x) => x.compensa_data).map((x) => [x.compensa_data as string, x.data as string]));

  const porDia = new Map<string, Batida[]>();
  for (const b of batidas) {
    const d = diaNoFuso(b.data_hora, b.fuso);
    porDia.set(d, [...(porDia.get(d) ?? []), b]);
  }
  const dias: string[] = [];
  for (let d = ultimo; d >= primeiro; d = new Date(new Date(`${d}T12:00:00Z`).getTime() - 86400000).toISOString().slice(0, 10)) dias.push(d);

  // Dias encerrados: o cálculo oficial (apuracao_diaria). Hoje (em andamento): a prévia com as batidas até agora.
  const apuracoes = new Map<string, ApuracaoDia | null>();
  const tratamentosDia = new Map<string, string>();
  // Dias fora do cálculo (as mesmas regras do banco de horas): antes do início da empresa, antes da admissão ou sem jornada.
  // Neles as horas trabalhadas aparecem, mas não geram falta, extra nem banco.
  const foraDoCalculo = new Map<string, string>();
  let trabalhadoForaMin = 0;
  for (const d of dias) {
    const tr = tratamentoDoDia(tratamentos, d);
    if (tr) tratamentosDia.set(d, tr.rotulo + (tr.diaInteiro ? "" : ` (${formatarMinutos(tr.minutos ?? 0)})`));
    const indice = (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7; // seg = 0
    const marcacoes = batidasEfetivas(porDia.get(d) ?? [], ajustesDoDia(d)).map((b) => ({ tipo: b.tipo, minutos: minutosLocais(b.data_hora, b.fuso) }));
    const funcionamento = alertasFuncionamento(f.filiais?.horario_funcionamento ?? null, indice, marcacoes.map((m) => m.minutos));
    const o = d < hoje ? oficialDoDia.get(d) : undefined;
    if (o) {
      apuracoes.set(d, {
        previstoMin: o.previsto_min, trabalhadoMin: o.trabalhado_min, saldoMin: o.saldo_min, extraMin: o.extra_min, extraRepousoMin: o.extra_repouso_min,
        atrasoMin: o.atraso_min, devidoMin: o.devido_min, abonadoMin: o.abonado_min, compensadoMin: o.compensado_min, noturnoMin: o.noturno_min,
        intervaloMin: o.intervalo_min, falta: o.falta, situacao: o.situacao, toleranciaAplicada: o.tolerancia_aplicada, alertas: [...(o.alertas ?? []), ...funcionamento],
      });
      continue;
    }
    const j = jornadaVigente(jornadas, d);
    const motivoFora = !regras.inicio_apuracao || d < regras.inicio_apuracao ? "antes do início" : f.data_admissao && d < f.data_admissao ? "antes da admissão" : !j ? "sem jornada" : null;
    if (motivoFora || !j) {
      apuracoes.set(d, null);
      if (marcacoes.length) {
        const t = apurarDia({ jornadaDia: null, marcacoes, ehFeriado: false, tratamento: null, momento: d === hoje ? "hoje" : "passado", toleranciaMarcacaoMin: 0, toleranciaDiaMin: 0 }).trabalhadoMin;
        trabalhadoForaMin += t;
        foraDoCalculo.set(d, `${formatarMinutos(t)} · ${motivoFora ?? "sem jornada"}`);
      }
      continue;
    }
    if (d < hoje) {
      // Dia encerrado ainda sem cálculo (o cálculo roda toda madrugada; "Recalcular" faz na hora).
      apuracoes.set(d, null);
      foraDoCalculo.set(d, "calculando");
      continue;
    }
    // Hoje: prévia (folga da escala = repouso; repouso/feriado compensado na semana vale como dia normal, sem dobra).
    let jornadaDia = folgasEscala.has(d) ? null : j.dias[indice];
    let ehFeriado = feriados.has(d);
    const compensadoPor = compensacoes.get(d);
    if ((!jornadaDia || ehFeriado) && compensadoPor) {
      jornadaDia = j.dias[(new Date(`${compensadoPor}T12:00:00Z`).getUTCDay() + 6) % 7];
      ehFeriado = false;
    }
    const a = apurarDia({ jornadaDia, marcacoes, ehFeriado, tratamento: tr, momento: "hoje", toleranciaMarcacaoMin: regras.tolerancia_marcacao_min, toleranciaDiaMin: regras.tolerancia_dia_min });
    a.alertas.push(...funcionamento);
    apuracoes.set(d, a);
  }
  // Totais do mês: a mesma conta da tela Horas do mês (só dias encerrados; batida faltando fica de fora).
  const h = resumirHoras(oficiais ?? [], hoje);
  // Custo estimado das extras do mês (só quem vê salário; dias encerrados).
  const custo =
    veValores && salarios.length
      ? custoPeriodo(
          (oficiais ?? []).filter((o) => o.data < hoje && o.situacao !== "incompleto").map((o) => ({ data: o.data, extraMin: o.extra_min, extraRepousoMin: o.extra_repouso_min, noturnoMin: o.noturno_min })),
          extrato,
          salarios,
          regras,
          calendarioDsr(mes, feriados.keys()),
        )
      : null;
  const alertasMes = dias.flatMap((d) => (apuracoes.get(d)?.alertas ?? []).map((texto) => ({ d, texto }))).reverse();
  // Dias da mesma semana (seg–dom) que podem virar folga compensatória: dia de trabalho na jornada, sem folga e sem batida.
  const podeEscalar = ["dono", "admin", "rh", "gestor"].includes(empresa.perfil);
  const opcoesCompensacao = (rep: string) => {
    const seg = somarDias(rep, -((new Date(`${rep}T12:00:00Z`).getUTCDay() + 6) % 7));
    return Array.from({ length: 7 }, (_, k) => somarDias(seg, k)).filter((d) => {
      const j = jornadaVigente(jornadas, d);
      return d !== rep && !!j?.dias[(new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7] && !folgasEscala.has(d) && !feriados.has(d) && !(porDia.get(d)?.length);
    }).map((d) => ({ data: d, rotulo: formatarDia(d, { weekday: "long", day: "2-digit", month: "2-digit" }) }));
  };
  const semJornada = jornadas.length === 0;
  // Feriados e atestados/abonos do mês, para a lista abaixo da tabela.
  const ocorrencias = [
    ...[...feriados].filter(([d]) => d >= primeiro && d <= ultimoDoMes).map(([d, texto]) => ({ d, texto: `Feriado: ${texto}` })),
    ...[...tratamentosDia].map(([d, texto]) => ({ d, texto })),
    ...[...compensacoes]
      .filter(([rep]) => rep >= primeiro && rep <= ultimoDoMes)
      .map(([rep, folga]) => ({ d: rep, texto: `Trabalho no repouso compensado pela folga de ${formatarDia(folga, { day: "2-digit", month: "2-digit" })} (sem dobra)` })),
  ].sort((x, y) => x.d.localeCompare(y.d));

  const nomeMes = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${primeiro}T12:00:00Z`));

  return (
    <div className="flex flex-col gap-5">
      <Link href="/painel/batidas" className="inline-flex min-h-11 w-fit items-center gap-2 rounded text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Voltar para as batidas do dia
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-12 items-center justify-center rounded-xl bg-muted text-primary">
            <FolderOpen className="size-6" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{f.nome}</h1>
            <p className="text-muted-foreground">
              {[f.cargo, f.departamento, f.filiais?.nome].filter(Boolean).join(" · ")}
              {!f.ativo && " · Desligado"}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {empresa.perfil !== "contador" && (
            <Link
              href={`/painel/atestados?funcionario=${f.id}`}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold hover:bg-muted"
            >
              <FilePlus2 className="size-4" aria-hidden="true" /> Atestado ou abono
            </Link>
          )}
          <Link href={`?mes=${mesVizinho(mes, -1)}`} aria-label="Mês anterior" className="flex size-11 items-center justify-center rounded-lg border border-border bg-card hover:bg-muted">
            <ChevronLeft className="size-5" aria-hidden="true" />
          </Link>
          <span className="min-w-32 text-center font-semibold first-letter:uppercase sm:min-w-40">{nomeMes}</span>
          {mes >= mesAtual ? (
            <span className="flex size-11 items-center justify-center rounded-lg border border-border opacity-40" aria-hidden="true">
              <ChevronRight className="size-5" />
            </span>
          ) : (
            <Link href={`?mes=${mesVizinho(mes, 1)}`} aria-label="Próximo mês" className="flex size-11 items-center justify-center rounded-lg border border-border bg-card hover:bg-muted">
              <ChevronRight className="size-5" aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>

      {fechamento && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-green-700/30 bg-green-50 px-4 py-3 text-green-900" role="status">
          <Lock className="size-5 shrink-0" aria-hidden="true" />
          <p className="flex-1">
            Mês fechado em {new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(fechamento.fechado_em))}. Os valores oficiais estão no PDF do fechamento; correções entram no mês seguinte.
          </p>
          <Link href="/painel/fechamento" className="inline-flex min-h-11 items-center rounded-lg border border-green-700/40 bg-white px-3 text-sm font-semibold hover:bg-green-100">
            Ver fechamento
          </Link>
        </div>
      )}

      {semJornada ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-orange-700/30 bg-orange-50 px-4 py-3 text-orange-900" role="status">
          <AlertTriangle className="size-5 shrink-0" aria-hidden="true" />
          <p className="flex-1">Cadastre a jornada deste funcionário para ver horas trabalhadas, extras, atrasos e faltas.</p>
          <Link href={`/painel/funcionarios/${f.id}?aba=jornada`} className="inline-flex min-h-11 items-center rounded-lg border border-orange-700/40 bg-white px-3 text-sm font-semibold hover:bg-orange-100">
            Cadastrar jornada
          </Link>
        </div>
      ) : (
        <section aria-label="Resumo do mês" className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
            <Cartao
              titulo="Horas trabalhadas"
              valor={formatarMinutos(h.trabalhadoMin + trabalhadoForaMin)}
              nota={`de ${formatarMinutos(h.previstoMin)} previstas${trabalhadoForaMin ? ` · ${formatarMinutos(trabalhadoForaMin)} fora do cálculo` : ""}`}
            />
            <Cartao
              titulo="Horas extras"
              valor={h.extraMin + h.extraRepousoMin ? `+${formatarMinutos(h.extraMin + h.extraRepousoMin)}` : "0h00"}
              nota={[
                h.extraRepousoMin ? `${formatarMinutos(h.extraRepousoMin)} em folga/feriado` : `${regras.perc_extra_util}% em dia normal`,
                custo && custo.valorExtras > 0 ? `≈ ${formatarReais(custo.valorExtras)}${regras.destino_saldo === "pagar" ? "" : " (no banco)"}` : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            />
            <Cartao
              titulo="Atrasos e faltas"
              valor={h.atrasoMin + h.faltaMin + h.folgaBancoMin ? `−${formatarMinutos(h.atrasoMin + h.faltaMin + h.folgaBancoMin)}` : "0h00"}
              cor={h.faltas ? "text-red-800" : ""}
              nota={`${h.faltas} falta(s) sem justificativa · ${h.diasComAtraso} dia(s) com atraso${h.faltasJustificadas ? ` · ${h.faltasJustificadas} justificada(s)` : ""}`}
            />
            <Cartao
              titulo={regras.destino_saldo === "pagar" ? "Saldo do mês" : "Saldo do mês (banco)"}
              valor={comSinal(h.saldoMin)}
              cor={h.saldoMin > 0 ? "text-green-800" : h.saldoMin < 0 ? "text-red-800" : ""}
              nota={regras.destino_saldo === "pagar" ? "extras a pagar menos descontos" : "entrou no banco de horas"}
            />
          </div>
          <p className="text-sm text-muted-foreground">
            <span className="tabular-nums">{fraseDaConta(h)}</span> · até ontem
            {h.diasIncompletos > 0 && <span className="text-orange-900"> · {h.diasIncompletos} dia(s) com batida faltando ficam de fora até a correção</span>} ·{" "}
            <Link href={`/painel/horas?mes=${mes}`} className="font-medium underline">
              Horas do mês da equipe
            </Link>
          </p>
        </section>
      )}

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-left text-xs sm:text-sm">
          <caption className="sr-only">Batidas de {f.nome} em {nomeMes}</caption>
          <thead className="border-b border-border bg-muted/50">
            <tr>
              <th scope="col" className="px-2 py-3 font-medium text-muted-foreground sm:px-4">Dia</th>
              {ORDEM_TIPOS.map((t) => {
                const { rotulo, cor, icone: Icone } = TIPOS[t];
                return (
                  <th key={t} scope="col" className="px-1 py-3 font-semibold sm:px-2">
                    <span className="inline-flex items-center gap-1 sm:gap-1.5" style={{ color: cor }}>
                      <Icone className="hidden size-4 sm:block" aria-hidden="true" />
                      <span className="sm:hidden" aria-hidden="true">{CURTO[t]}</span>
                      <span className="sr-only sm:not-sr-only">{rotulo}</span>
                    </span>
                  </th>
                );
              })}
              <th scope="col" className="px-1 py-3 text-right font-medium text-muted-foreground sm:px-3">Saldo</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {dias.map((d) => {
              const doDia = porDia.get(d) ?? [];
              const grupos = porTipo(doDia);
              const fimDeSemana = [0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay());
              const diaCurto = formatarDia(d, { dateStyle: "short" });
              return (
                <tr key={d} className={fimDeSemana && doDia.length === 0 ? "bg-muted/30" : ""}>
                  <th scope="row" className="px-2 py-2 text-left align-top font-normal whitespace-nowrap sm:px-4">
                    <span className="font-semibold tabular-nums">{formatarDia(d, { day: "2-digit", month: "2-digit" })}</span>{" "}
                    <span className="block text-muted-foreground sm:inline">{formatarDia(d, { weekday: "short" })}</span>
                    {podeCorrigir && !fechamento && (
                      <span className="block">
                        <CorrigirDia
                          funcionarioId={f.id}
                          nome={f.nome}
                          dia={d}
                          rotuloDia={formatarDia(d, { weekday: "long", day: "2-digit", month: "2-digit" })}
                          batidas={doDia
                            .filter((b) => !ajustesVivos.some((a) => a.marcacao_id === b.id))
                            .map((b) => ({ id: b.id, hora: horaNoFuso(b.data_hora, b.fuso), tipo: b.tipo }))}
                          sugestao={ORDEM_TIPOS.find((t) => !grupos[t].length && !ajustesDoDia(d).some((a) => a.tipo_marcacao === t))}
                          aprovaDireto={gere}
                        />
                      </span>
                    )}
                  </th>
                  {ORDEM_TIPOS.map((t) => (
                    <td key={t} className="px-0 py-1.5 align-top sm:px-2">
                      <CelulaBatidas batidas={grupos[t]} tipo={t} nome={f.nome} dia={diaCurto} ajustes={ajustesDoDia(d)} />
                    </td>
                  ))}
                  <td className="px-1 py-2 text-right align-top whitespace-nowrap sm:px-3">
                    <CelulaSaldo a={apuracoes.get(d) ?? null} feriado={feriados.get(d)} tratamento={tratamentosDia.get(d)} fora={foraDoCalculo.get(d)} />
                    {(apuracoes.get(d)?.alertas.length ?? 0) > 0 && (
                      <AlertTriangle className="ml-1 inline size-3.5 text-orange-700" aria-label="Há alertas neste dia (veja abaixo)" />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {ajustes.length > 0 && (
        <section aria-labelledby="t-ajustes" className="rounded-xl border border-border bg-card p-4">
          <h2 id="t-ajustes" className="mb-1 flex items-center gap-2 font-semibold">
            <FilePlus2 className="size-4 text-primary" aria-hidden="true" /> Correções de batida do mês
          </h2>
          <p className="mb-3 text-sm text-muted-foreground">A batida original nunca é apagada. As correções aprovadas entram no cálculo e aparecem no espelho como incluídas ou desconsideradas.</p>
          <ul className="divide-y divide-border">
            {ajustes.map((a) => (
              <li key={a.id} className="flex flex-wrap items-start justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0 flex-1">
                  <strong className="tabular-nums">{formatarDia(a.dia, { day: "2-digit", month: "2-digit" })}</strong>{" "}
                  {a.tipo === "incluir"
                    ? `Incluir ${TIPOS[a.tipo_marcacao!].rotulo.toLowerCase()} às ${horaNoFuso(a.data_hora!, a.fuso!)}`
                    : `Desconsiderar ${TIPOS[a.marcacao_tipo!].rotulo.toLowerCase()} das ${horaNoFuso(a.marcacao_data_hora!, a.marcacao_fuso!)}`}
                  <span className="block text-muted-foreground">
                    “{a.motivo}” · {a.origem === "funcionario" ? "pedido pelo funcionário no Meu ponto" : "lançado no painel"}
                    {a.comentario_decisao && ` · resposta: “${a.comentario_decisao}”`}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <span
                    className={`rounded px-1.5 py-0.5 text-xs font-semibold ${
                      a.status === "aprovado" ? "bg-green-50 text-green-800" : a.status === "pendente" ? "bg-orange-50 text-orange-800" : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {ROTULO_STATUS_AJUSTE[a.status]}
                  </span>
                  {gere && !fechamento && (a.status === "pendente" || a.status === "aprovado") && <DecidirAjuste ajuste={a.id} status={a.status} />}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {ocorrencias.length > 0 && (
        <section aria-labelledby="t-ocorrencias" className="rounded-xl border border-border bg-card p-4">
          <h2 id="t-ocorrencias" className="mb-2 flex items-center gap-2 font-semibold">
            <CalendarDays className="size-4 text-primary" aria-hidden="true" /> Feriados, atestados e abonos
          </h2>
          <ul className="space-y-1.5 text-sm">
            {ocorrencias.map(({ d, texto }, i) => (
              <li key={i} className="flex gap-2">
                <span className="w-12 shrink-0 font-semibold tabular-nums">{formatarDia(d, { day: "2-digit", month: "2-digit" })}</span>
                <span className="text-muted-foreground">{texto}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!semJornada && regras.destino_saldo !== "pagar" && (
        <section aria-labelledby="t-banco" className="rounded-xl border border-border bg-card p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="t-banco" className="flex items-center gap-2 font-semibold">
              <PiggyBank className="size-4 text-primary" aria-hidden="true" /> Banco de horas acumulado
            </h2>
            <span className="flex flex-wrap items-center gap-2">
              <Link href={`/painel/banco-horas/${f.id}?mes=${mes}`} className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold underline hover:bg-muted">
                Extrato completo
              </Link>
              {gere && !fechamento && <BotaoRecalcular funcionario={f.id} mes={mes} />}
            </span>
          </div>
          <dl className="grid grid-cols-3 gap-2 text-center">
            {(
              [
                ["Até 15/12/2026", saldo.saldo_antigo_min],
                ["A partir de 16/12/2026", saldo.saldo_novo_min],
                ["Total", saldo.saldo_total_min],
              ] as const
            ).map(([rotulo, v]) => (
              <div key={rotulo} className="rounded-lg bg-muted/50 px-2 py-2">
                <dt className="text-xs leading-tight text-muted-foreground">{rotulo}</dt>
                <dd className={`text-lg font-bold tabular-nums ${v > 0 ? "text-green-800" : v < 0 ? "text-red-800" : ""}`}>
                  {v > 0 ? "+" : ""}
                  {formatarMinutos(v)}
                </dd>
              </div>
            ))}
          </dl>
          <details className="mt-3">
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">Extrato do mês ({resumirExtrato(extrato).length} lançamento(s))</summary>
            {resumirExtrato(extrato).length ? (
              <ul className="divide-y divide-border text-sm">
                {resumirExtrato(extrato).map((l) => (
                  <li key={l.id} className="flex items-start gap-2 py-2">
                    <span className="w-12 shrink-0 font-semibold tabular-nums">{formatarDia(l.data, { day: "2-digit", month: "2-digit" })}</span>
                    <span className="min-w-0 flex-1 text-muted-foreground">
                      {ROTULO_LANCAMENTO[l.tipo] ?? l.tipo}
                      {l.motivo ? ` · ${l.motivo}` : ""}
                    </span>
                    <span className={`shrink-0 font-semibold tabular-nums ${l.minutos > 0 ? "text-green-800" : "text-red-800"}`}>
                      {l.minutos > 0 ? "+" : ""}
                      {formatarMinutos(l.minutos)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-2 text-sm text-muted-foreground">Nenhum lançamento neste mês ainda.</p>
            )}
          </details>
          <p className="mt-2 text-xs text-muted-foreground">
            Calculado automaticamente toda madrugada (dias encerrados). Atestado, feriado ou jornada alterados recalculam na hora. O saldo de antes de 16/12/2026 fica separado (Portaria MTE 2.041/2026).
          </p>
        </section>
      )}

      {alertasMes.length > 0 && (
        <section aria-labelledby="t-alertas" className="rounded-xl border border-border bg-card p-4">
          <h2 id="t-alertas" className="mb-2 flex items-center gap-2 font-semibold">
            <AlertTriangle className="size-4 text-orange-700" aria-hidden="true" /> Alertas do mês ({alertasMes.length})
          </h2>
          <ul className="space-y-1.5 text-sm">
            {alertasMes.map(({ d, texto }, i) => (
              <li key={i} className="flex gap-2">
                <span className="w-12 shrink-0 font-semibold tabular-nums">{formatarDia(d, { day: "2-digit", month: "2-digit" })}</span>
                <span className="flex min-w-0 flex-col gap-1.5 text-muted-foreground">
                  {textoAlerta(texto)}
                  {podeEscalar && !fechamento && texto.startsWith("Trabalho em") && !compensacoes.has(d) && (
                    <BotaoCompensar funcionario={f.id} dataRepouso={d} opcoes={opcoesCompensacao(d)} />
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="text-xs text-muted-foreground">
        Cálculo com tolerância de {regras.tolerancia_marcacao_min} min por batida e {regras.tolerancia_dia_min} min por dia (CLT art. 58 §1º). Contam só atestados e abonos aprovados.
      </p>
    </div>
  );
}

function Cartao({ titulo, valor, nota, cor = "" }: { titulo: string; valor: string; nota: string; cor?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-3 py-2.5 sm:px-4 sm:py-3">
      <p className="text-xs leading-tight text-muted-foreground sm:text-sm">{titulo}</p>
      <p className={`text-xl font-bold tabular-nums sm:text-2xl ${cor}`}>{valor}</p>
      <p className="text-xs leading-tight text-muted-foreground">{nota}</p>
    </div>
  );
}
