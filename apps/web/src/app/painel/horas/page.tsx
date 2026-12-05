import { AlertTriangle, Calculator, ChevronLeft, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { TabelaDados } from "@/components/ui/tabela-dados";
import { exigirPainel, VEEM_RELATORIOS } from "@/lib/auth/dal";
import { diaNoFuso, formatarDia, MES_REGEX } from "@/lib/batidas";
import { feriadosDaFilial } from "@/lib/jornada/calendario";
import { calendarioDsr, custoPeriodo, type CustoPeriodo } from "@/lib/jornada/custos";
import { COLUNAS_DIA_APURADO, comSinal, fraseDaConta, resumirHoras, type DiaApurado, type HorasMes } from "@/lib/jornada/horas-mes";
import { formatarMinutos, formatarReais } from "@/lib/jornada/regras";
import { carregarFeriados, carregarRegras, carregarRemuneracoes, carregarSaldos } from "@/lib/jornada/servidor";

export const metadata: Metadata = { title: "Horas do mês" };

function mesVizinho(mes: string, n: number) {
  const [a, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7);
}

const corSaldo = (v: number) => (v > 0 ? "text-green-800" : v < 0 ? "text-red-800" : "text-muted-foreground");

/**
 * Horas do mês: a conta aberta de cada funcionário (extras − atrasos − faltas = saldo), lida do cálculo oficial.
 * Os mesmos números aparecem na pasta do funcionário, no banco de horas, no fechamento e no Meu ponto.
 * Valores em R$ só para quem vê salário (dono, admin, RH e contador).
 */
export default async function PaginaHorasDoMes({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { supabase, empresa } = await exigirPainel();
  const veValores = VEEM_RELATORIOS.includes(empresa.perfil);
  const hoje = diaNoFuso(new Date());
  const mesAtual = hoje.slice(0, 7);
  const { mes: mesParam } = await searchParams;
  const mes = mesParam && MES_REGEX.test(mesParam) && mesParam <= mesAtual ? mesParam : mesAtual;
  const primeiro = `${mes}-01`;
  const ultimo = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);

  const [{ data: funcs }, { data: dias }, saldos, regras, feriados, salarios, { data: lancs }, { data: comJornada }] = await Promise.all([
    supabase.from("funcionarios").select("id, nome, cargo, filial_id, filiais(nome)").eq("empresa_id", empresa.empresa_id).eq("ativo", true).order("nome"),
    supabase
      .from("apuracao_diaria")
      .select(`funcionario_id, noturno_min, ${COLUNAS_DIA_APURADO}`)
      .eq("empresa_id", empresa.empresa_id)
      .gte("data", primeiro)
      .lte("data", ultimo)
      .returns<(DiaApurado & { funcionario_id: string; noturno_min: number })[]>(),
    carregarSaldos(supabase, empresa.empresa_id),
    carregarRegras(supabase, empresa.empresa_id),
    veValores ? carregarFeriados(supabase, primeiro, ultimo) : Promise.resolve([]),
    veValores ? carregarRemuneracoes(supabase, empresa.empresa_id) : Promise.resolve([]),
    veValores
      ? supabase.from("banco_horas_lancamentos").select("funcionario_id, data, minutos, tipo").eq("empresa_id", empresa.empresa_id).in("tipo", ["vencimento", "pagamento"]).gte("data", primeiro).lte("data", ultimo)
      : Promise.resolve({ data: [] as { funcionario_id: string; data: string; minutos: number; tipo: string }[] }),
    supabase.from("jornadas_funcionario").select("funcionario_id, vigente_desde").eq("empresa_id", empresa.empresa_id).lte("vigente_desde", ultimo),
  ]);
  const temJornada = new Set((comJornada ?? []).map((j) => j.funcionario_id as string));
  /** Primeira data com jornada de cada funcionário (antes dela, os dias ficam fora do cálculo). */
  const inicioJornada = new Map<string, string>();
  for (const j of (comJornada ?? []) as { funcionario_id: string; vigente_desde: string }[]) {
    const atual = inicioJornada.get(j.funcionario_id);
    if (!atual || j.vigente_desde < atual) inicioJornada.set(j.funcionario_id, j.vigente_desde);
  }
  // Jornada que só começa depois de hoje: nada do mês até agora entra na conta (caso comum: salvou com data futura).
  const jornadaFutura = (id: string) => {
    const d = inicioJornada.get(id);
    return d && d >= hoje ? d : null;
  };
  const brData = (iso: string) => iso.split("-").reverse().join("/");
  const podeCadastrar = ["dono", "admin", "rh"].includes(empresa.perfil);

  const banco = regras.destino_saldo === "banco";
  const linhas = ((funcs ?? []) as unknown as { id: string; nome: string; cargo: string | null; filial_id: string; filiais: { nome: string } | null }[]).map((f) => {
    const doFunc = (dias ?? []).filter((d) => d.funcionario_id === f.id);
    const h = resumirHoras(doFunc, hoje);
    const sal = salarios.filter((s) => s.funcionario_id === f.id);
    const c: CustoPeriodo | null = sal.length
      ? custoPeriodo(
          doFunc.filter((d) => d.data < hoje && d.situacao !== "incompleto").map((d) => ({ data: d.data, extraMin: d.extra_min, extraRepousoMin: d.extra_repouso_min, noturnoMin: d.noturno_min })),
          (lancs ?? []).filter((l) => l.funcionario_id === f.id),
          sal,
          regras,
          calendarioDsr(mes, feriadosDaFilial(feriados, f.filial_id).keys()),
        )
      : null;
    return { ...f, h, c, temDados: doFunc.length > 0, bancoTotal: saldos.find((s) => s.funcionario_id === f.id)?.saldo_total_min ?? 0 };
  });
  const total = linhas.reduce<HorasMes>((t, l) => {
    for (const k of Object.keys(t) as (keyof HorasMes)[]) t[k] += l.h[k];
    return t;
  }, resumirHoras([]));
  const somaR = (k: keyof CustoPeriodo) => linhas.reduce((t, l) => t + ((l.c?.[k] as number | undefined) ?? 0), 0);
  const semSalario = veValores ? linhas.filter((l) => !l.c && (l.h.extraMin || l.h.extraRepousoMin)) : [];
  const nomeMes = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${primeiro}T12:00:00Z`));
  const ateQuando = mes === mesAtual ? `até ontem (${formatarDia(new Date(Date.parse(`${hoje}T12:00:00Z`) - 86400000).toISOString().slice(0, 10), { day: "2-digit", month: "2-digit" })})` : "mês inteiro";

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-muted text-primary">
            <Calculator className="size-6" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Horas do mês</h1>
            <p className="text-muted-foreground">
              Extras, atrasos e faltas numa conta só · {ateQuando} ·{" "}
              {banco ? "o saldo vai para o banco de horas" : "o saldo vai para a folha (sem banco de horas)"} ·{" "}
              <Link href="/painel/adequacao#regras" className="font-medium underline">
                regras
              </Link>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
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

      <section aria-label="Resumo do mês" className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <Cartao titulo="Horas extras" valor={`+${formatarMinutos(total.extraMin + total.extraRepousoMin)}`} cor="text-green-800" nota={`${formatarMinutos(total.extraRepousoMin)} em folga ou feriado`} />
        <Cartao
          titulo="Atrasos e faltas"
          valor={total.atrasoMin + total.faltaMin + total.folgaBancoMin ? `−${formatarMinutos(total.atrasoMin + total.faltaMin + total.folgaBancoMin)}` : "0h00"}
          cor={total.atrasoMin + total.faltaMin ? "text-red-800" : ""}
          nota={`${total.faltas} falta(s) sem justificativa${total.folgaBancoMin ? ` · ${formatarMinutos(total.folgaBancoMin)} de folga do banco` : ""}`}
        />
        <Cartao titulo="Saldo do mês" valor={comSinal(total.saldoMin)} cor={corSaldo(total.saldoMin)} nota={banco ? "foi para o banco de horas" : "extras a pagar menos descontos"} destaque />
        {veValores ? (
          <Cartao titulo="Estimativa na folha" valor={formatarReais(somaR("valorFolha"))} nota="extras pagas, noturno e reflexo no DSR" />
        ) : (
          <Cartao titulo="Dias com batida faltando" valor={String(total.diasIncompletos)} cor={total.diasIncompletos ? "text-orange-800" : ""} nota="ficam fora da conta até corrigir" />
        )}
      </section>

      {linhas.length > 0 && !linhas.some((l) => temJornada.has(l.id)) && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-border bg-card px-4 py-5" role="status">
          <Calculator className="size-6 shrink-0 text-primary" aria-hidden="true" />
          <p className="min-w-0 flex-1">
            <strong>Nenhum funcionário tem jornada cadastrada.</strong> Sem a jornada não dá para saber o que é hora extra, atraso ou falta: cadastre os horários de cada um.
          </p>
          {podeCadastrar && (
            <Link href="/painel/funcionarios" className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-on-primary hover:brightness-110">
              Ir para Funcionários
            </Link>
          )}
        </div>
      )}

      {(() => {
        const futuras = linhas.filter((l) => !l.temDados && jornadaFutura(l.id));
        if (!futuras.length) return null;
        return (
          <div className="rounded-xl border border-orange-700/30 bg-orange-50 px-4 py-3 text-sm text-orange-900" role="status">
            <strong>Fora do cálculo até a jornada começar:</strong>{" "}
            {futuras.map((l) => `${l.nome} (a partir de ${brData(jornadaFutura(l.id)!)})`).join(", ")}. Extras, atrasos e faltas dos dias anteriores não são
            calculados. Para calcular, salve a jornada com “Vale a partir de” no início do cálculo.
          </div>
        );
      })()}

      <p className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm">
        <span className="font-semibold">A conta da empresa:</span> <span className="tabular-nums">{fraseDaConta(total)}</span>
        {banco && " — que entrou no banco de horas."}
        {total.diasIncompletos > 0 && <span className="text-orange-900"> {total.diasIncompletos} dia(s) com batida faltando ficam de fora até a correção.</span>}
      </p>

      {semSalario.length > 0 && (
        <div className="flex flex-wrap items-start gap-3 rounded-xl border border-orange-700/30 bg-orange-50 px-4 py-3 text-orange-900" role="status">
          <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <p className="min-w-0 flex-1">
            {semSalario.length} funcionário(s) com horas extras sem salário cadastrado — o valor deles não entra na estimativa:{" "}
            {semSalario.map((l, i) => (
              <span key={l.id}>
                {i > 0 && ", "}
                <Link href={`/painel/funcionarios/${l.id}?aba=salario`} className="font-semibold underline">
                  {l.nome}
                </Link>
              </span>
            ))}
            .
          </p>
        </div>
      )}

      <TabelaDados
        legenda={`Horas de cada funcionário em ${nomeMes}`}
        arquivo={`horas-do-mes-${mes}`}
        formatos={{ trabalhadas: "minutos", previstas: "minutos", extras: "minutos", atrasos: "minutos", faltas: "minutos", saldo: "minutos", banco: "minutos" }}
        colunas={[
          { id: "funcionario", titulo: "Funcionário" },
          { id: "trabalhadas", titulo: "Trabalhadas", numero: true, classe: "hidden md:table-cell" },
          { id: "extras", titulo: "Extras", numero: true },
          { id: "atrasos", titulo: "Atrasos", numero: true, classe: "hidden sm:table-cell" },
          { id: "faltas", titulo: "Faltas", numero: true, classe: "hidden sm:table-cell" },
          { id: "saldo", titulo: "Saldo do mês", numero: true },
          ...(banco ? [{ id: "banco", titulo: "Banco acumulado", numero: true, classe: "hidden lg:table-cell" }] : []),
          ...(veValores ? [{ id: "folha", titulo: "Na folha (R$)", numero: true, classe: "hidden sm:table-cell" }] : []),
        ]}
        linhas={linhas.map((l) => {
          const pasta = `/painel/batidas/funcionario/${l.id}?mes=${mes}`;
          const extras = l.h.extraMin + l.h.extraRepousoMin;
          return {
            chave: l.id,
            busca: [l.nome, l.cargo, l.filiais?.nome].filter(Boolean).join(" "),
            valores: {
              funcionario: l.nome,
              trabalhadas: l.h.trabalhadoMin,
              previstas: l.h.previstoMin,
              extras,
              atrasos: -l.h.atrasoMin,
              faltas: -(l.h.faltaMin + l.h.folgaBancoMin),
              saldo: l.h.saldoMin,
              banco: l.bancoTotal,
              folha: l.c ? l.c.valorFolha : "",
            },
            celulas: [
              <>
                <Link href={pasta} className="font-semibold hover:underline">
                  {l.nome}
                </Link>
                <span className="block text-xs text-muted-foreground">{[l.cargo, l.filiais?.nome].filter(Boolean).join(" · ")}</span>
                {l.temDados ? (
                  <span className="block text-xs text-muted-foreground tabular-nums">{fraseDaConta(l.h)}</span>
                ) : jornadaFutura(l.id) ? (
                  podeCadastrar ? (
                    <Link href={`/painel/funcionarios/${l.id}?aba=jornada`} className="block text-xs font-medium text-orange-800 underline">
                      Jornada só começa em {brData(jornadaFutura(l.id)!)}: os dias até lá ficam fora do cálculo. Ajustar a data
                    </Link>
                  ) : (
                    <span className="block text-xs text-orange-800">Jornada só começa em {brData(jornadaFutura(l.id)!)}: os dias até lá ficam fora do cálculo.</span>
                  )
                ) : !temJornada.has(l.id) ? (
                  podeCadastrar ? (
                    <Link href={`/painel/funcionarios/${l.id}?aba=jornada`} className="block text-xs font-medium text-orange-800 underline">
                      Sem jornada: cadastre para entrar no cálculo
                    </Link>
                  ) : (
                    <span className="block text-xs text-orange-800">Sem jornada cadastrada (fora do cálculo)</span>
                  )
                ) : (
                  <span className="block text-xs text-muted-foreground">Sem cálculo neste mês (antes do início do cálculo ou da admissão).</span>
                )}
                {l.h.diasIncompletos > 0 && (
                  <Link href={pasta} className="block text-xs font-medium text-orange-800 underline">
                    {l.h.diasIncompletos} dia(s) com batida faltando
                  </Link>
                )}
              </>,
              <>
                {formatarMinutos(l.h.trabalhadoMin)}
                <span className="block text-xs text-muted-foreground">de {formatarMinutos(l.h.previstoMin)}</span>
              </>,
              <>
                <Link href={pasta} className="hover:underline" aria-label={`Extras de ${l.nome}: ver os dias`}>
                  {extras ? `+${formatarMinutos(extras)}` : "0h00"}
                </Link>
                {l.h.extraRepousoMin > 0 && <span className="block text-xs text-muted-foreground">{formatarMinutos(l.h.extraRepousoMin)} folga/feriado</span>}
              </>,
              <>
                {l.h.atrasoMin ? `−${formatarMinutos(l.h.atrasoMin)}` : "0h00"}
                {l.h.diasComAtraso > 0 && <span className="block text-xs text-muted-foreground">{l.h.diasComAtraso} dia(s)</span>}
              </>,
              <>
                {l.h.faltaMin + l.h.folgaBancoMin ? `−${formatarMinutos(l.h.faltaMin + l.h.folgaBancoMin)}` : "0h00"}
                {(l.h.faltas > 0 || l.h.folgaBancoMin > 0) && (
                  <span className="block text-xs text-muted-foreground">
                    {[l.h.faltas ? `${l.h.faltas} falta(s)` : "", l.h.folgaBancoMin ? `${formatarMinutos(l.h.folgaBancoMin)} folga do banco` : ""].filter(Boolean).join(" · ")}
                  </span>
                )}
              </>,
              banco ? (
                <Link href={`/painel/banco-horas/${l.id}?mes=${mes}`} className={`font-semibold hover:underline ${corSaldo(l.h.saldoMin)}`} aria-label={`Saldo do mês de ${l.nome}: abrir o extrato do banco`}>
                  {comSinal(l.h.saldoMin)}
                </Link>
              ) : (
                <span className={`font-semibold ${corSaldo(l.h.saldoMin)}`}>{comSinal(l.h.saldoMin)}</span>
              ),
              ...(banco
                ? [
                    <Link key="b" href={`/painel/banco-horas/${l.id}`} className={`hover:underline ${corSaldo(l.bancoTotal)}`}>
                      {comSinal(l.bancoTotal)}
                    </Link>,
                  ]
                : []),
              ...(veValores ? [<span key="r" className="font-semibold">{l.c ? formatarReais(l.c.valorFolha) : "—"}</span>] : []),
            ],
          };
        })}
        vazio="Nenhum funcionário ativo."
      />

      {veValores && (
        <section aria-labelledby="t-valores" className="rounded-xl border border-border bg-card p-4">
          <h2 id="t-valores" className="mb-3 font-semibold">
            Valores estimados
          </h2>
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <Valor rotulo={`Extras ${regras.perc_extra_util}% e ${regras.perc_extra_repouso}%`} valor={formatarReais(somaR("valorExtras"))} nota={banco ? "se fossem pagas (estão no banco)" : "a pagar na folha"} />
            <Valor rotulo="Do banco para a folha" valor={formatarReais(somaR("valorBancoPago"))} nota={`${formatarMinutos(somaR("bancoPagoMin"))} vencidas ou pagas`} />
            <Valor rotulo="Adicional noturno (20%)" valor={formatarReais(somaR("valorNoturno"))} nota={`${formatarMinutos(somaR("noturnoMin"))} noturnas`} />
            <Valor rotulo="Reflexo no DSR" valor={formatarReais(somaR("reflexoDsr"))} nota={regras.calculo_dsr === "dias_uteis" ? "÷ dias úteis × domingos e feriados" : "1/6 (Portaria 2.041)"} />
          </dl>
          <p className="mt-3 text-xs text-muted-foreground">
            Estimativa para conferência: salário-hora pelo divisor da data (220 até 15/12/2026, 210 até 15/12/2027, depois 200). Dias com batida faltando não entram. Confira com o contador antes de lançar na folha.
          </p>
        </section>
      )}
    </div>
  );
}

function Cartao({ titulo, valor, nota, cor = "", destaque = false }: { titulo: string; valor: string; nota: string; cor?: string; destaque?: boolean }) {
  return (
    <div className={`rounded-xl border bg-card px-3 py-2.5 sm:px-4 sm:py-3 ${destaque ? "border-primary/40" : "border-border"}`}>
      <p className="text-xs text-muted-foreground sm:text-sm">{titulo}</p>
      <p className={`text-xl font-bold tabular-nums sm:text-2xl ${cor}`}>{valor}</p>
      <p className="text-xs text-muted-foreground">{nota}</p>
    </div>
  );
}

function Valor({ rotulo, valor, nota }: { rotulo: string; valor: string; nota: string }) {
  return (
    <div className="rounded-lg bg-muted/50 px-3 py-2">
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
      <dd className="text-lg font-bold tabular-nums">{valor}</dd>
      <dd className="text-xs text-muted-foreground">{nota}</dd>
    </div>
  );
}
