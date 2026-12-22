import {
  AlarmClock,
  BriefcaseMedical,
  CalendarClock,
  ChevronRight,
  CircleCheck,
  FileWarning,
  Hourglass,
  MapPin,
  PiggyBank,
  RefreshCw,
  ShieldAlert,
  Tablet,
  TrendingUp,
  UserCheck,
  UserX,
  type LucideIcon,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { GraficoPresenca, ListaDestaque, SeloSituacao } from "@/components/painel/central-dia";
import { PrimeirosPassos, type PassoInicio } from "@/components/painel/primeiros-passos";
import { exigirPainel, OPERAM, PODE_GERENCIAR } from "@/lib/auth/dal";
import { buscarBatidas, diaNoFuso, horaNoFuso, somarDias } from "@/lib/batidas";
import { rotuloFuso } from "@/lib/filiais";
import { batidasAMenos } from "@/lib/jornada/alertas";
import { feriadosDaFilial, tratamentoDoDia } from "@/lib/jornada/calendario";
import { estadoDoDia } from "@/lib/jornada/escala";
import { COLUNAS_DIA_APURADO, type DiaApurado } from "@/lib/jornada/horas-mes";
import { jornadaVigente } from "@/lib/jornada/jornada";
import { formatarMinutos } from "@/lib/jornada/regras";
import { carregarFeriados, carregarJornadas, carregarRegras, carregarSaldos, carregarTratamentos } from "@/lib/jornada/servidor";
import { destaquesDoMes, LIMITE_EXTRA_DIA_MIN, ORDEM_SITUACAO, presencaPorDia, situacaoAgora, type Situacao, type SituacaoAgora } from "@/lib/painel/central";

export const metadata: Metadata = { title: "Visão geral" };

const OFFLINE_MS = 10 * 60_000;
const FUSO_PADRAO = "America/Sao_Paulo";
const pl = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const minutosDe = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

type Func = { id: string; nome: string; cargo: string | null; filial_id: string; data_admissao: string | null };
type Linha = Func & SituacaoAgora & { chegada: string | null; filial: string };

/**
 * Central do dia: quem está trabalhando, atrasado ou não veio agora; o que precisa de atenção;
 * presença da semana e destaques do mês. Tudo pelo RLS: cada perfil só vê o que pode.
 */
export default async function PaginaPainel() {
  const { supabase, empresa } = await exigirPainel();
  const eid = empresa.empresa_id;
  const agora = new Date();
  const hoje = diaNoFuso(agora);
  const ontem = somarDias(hoje, -1);
  const seteDias = Array.from({ length: 7 }, (_, i) => somarDias(hoje, i - 7));
  const primeiroMes = `${hoje.slice(0, 7)}-01`;
  const desdeApuracao = primeiroMes < seteDias[0] ? primeiroMes : seteDias[0];
  const opera = OPERAM.includes(empresa.perfil);

  const [
    { data: filiais },
    { data: funcionarios },
    { data: tablets },
    batidas,
    jornadas,
    { data: folgas },
    tratamentos,
    feriados,
    regras,
    { data: apuracao },
    saldos,
    { count: atestadosPendentes },
    { count: correcoesPendentes },
    { count: offlineRecusadas },
    { data: regrasSalvas },
    { count: feriadosProprios },
  ] = await Promise.all([
    supabase.from("filiais").select("id, nome, fuso, ativo").eq("empresa_id", eid).order("nome"),
    supabase.from("funcionarios").select("id, nome, cargo, filial_id, data_admissao").eq("empresa_id", eid).eq("ativo", true).order("nome").returns<Func[]>(),
    supabase.from("dispositivos").select("id, filial_id, ultimo_heartbeat").eq("empresa_id", eid).eq("ativo", true),
    buscarBatidas(supabase, eid, { de: ontem, ate: hoje }),
    carregarJornadas(supabase, eid),
    supabase.from("escala_folgas").select("funcionario_id, data").eq("empresa_id", eid).gte("data", ontem).lte("data", hoje),
    carregarTratamentos(supabase, eid, { de: ontem, ate: hoje }),
    carregarFeriados(supabase, ontem, hoje),
    carregarRegras(supabase, eid),
    supabase
      .from("apuracao_diaria")
      .select(`funcionario_id, alertas, ${COLUNAS_DIA_APURADO}`)
      .eq("empresa_id", eid)
      .gte("data", desdeApuracao)
      .lt("data", hoje)
      .returns<(DiaApurado & { funcionario_id: string; alertas: string[] | null })[]>(),
    carregarSaldos(supabase, eid),
    opera
      ? supabase.from("tratamentos_situacao").select("id", { count: "exact", head: true }).eq("empresa_id", eid).eq("status", "pendente")
      : Promise.resolve({ count: 0 }),
    opera
      ? supabase.from("marcacoes_ajustes_situacao").select("id", { count: "exact", head: true }).eq("empresa_id", eid).eq("status", "pendente")
      : Promise.resolve({ count: 0 }),
    opera
      ? supabase.from("quiosque_offline_recusas").select("id", { count: "exact", head: true }).eq("empresa_id", eid).gte("criado_em", new Date(agora.getTime() - 7 * 86_400_000).toISOString())
      : Promise.resolve({ count: 0 }),
    supabase.from("regras_empresa").select("empresa_id").eq("empresa_id", eid).maybeSingle(),
    supabase.from("feriados").select("id", { count: "exact", head: true }).eq("empresa_id", eid),
  ]);

  const fusoDe = new Map((filiais ?? []).map((f) => [f.id, f.fuso || FUSO_PADRAO]));
  const nomeFilial = new Map((filiais ?? []).map((f) => [f.id, f.nome]));
  const nomeFunc = new Map((funcionarios ?? []).map((f) => [f.id, f.nome]));
  const folgasDe = new Map<string, Set<string>>();
  for (const f of folgas ?? []) folgasDe.set(f.funcionario_id, (folgasDe.get(f.funcionario_id) ?? new Set()).add(f.data));

  // Situação de cada funcionário agora, no fuso da filial dele.
  const linhas: Linha[] = [];
  for (const f of funcionarios ?? []) {
    const fuso = fusoDe.get(f.filial_id) ?? FUSO_PADRAO;
    const hojeF = diaNoFuso(agora, fuso);
    if (f.data_admissao && f.data_admissao > hojeF) continue;
    const jornadasF = jornadas.filter((j) => j.funcionario_id === f.id);
    const j = jornadaVigente(jornadasF, hojeF);
    const indice = (new Date(`${hojeF}T12:00:00Z`).getUTCDay() + 6) % 7;
    const doDia = batidas
      .filter((b) => b.funcionario_id === f.id && diaNoFuso(b.data_hora, b.fuso) === hojeF)
      .map((b) => ({ tipo: b.tipo, minutos: minutosDe(horaNoFuso(b.data_hora, b.fuso)), hora: horaNoFuso(b.data_hora, b.fuso) }));
    const trat = tratamentoDoDia(tratamentos.filter((t) => t.funcionario_id === f.id), hojeF);
    const s = situacaoAgora({
      estado: estadoDoDia(jornadasF, folgasDe.get(f.id) ?? new Set(), hojeF),
      horario: j?.dias[indice] ?? null,
      feriado: feriadosDaFilial(feriados, f.filial_id).has(hojeF),
      afastadoDiaInteiro: !!trat?.diaInteiro,
      batidas: doDia,
      agoraMin: minutosDe(horaNoFuso(agora, fuso)),
      toleranciaMin: regras.tolerancia_marcacao_min,
    });
    linhas.push({ ...f, ...s, chegada: doDia.find((b) => b.tipo === "entrada")?.hora ?? doDia[0]?.hora ?? null, filial: nomeFilial.get(f.filial_id) ?? "" });
  }
  const por = (s: Situacao) => linhas.filter((l) => l.situacao === s);
  const trabalhando = por("trabalhando").length + por("intervalo").length;
  const chegaramAtrasados = linhas.filter((l) => l.atrasoMin > 0 && l.situacao !== "atrasado").length;
  const naoVieram = por("nao_veio").length;
  const ausentes = por("folga").length + por("afastado").length + por("feriado").length;

  // Pendências: o que alguém precisa resolver.
  const diasMes = (apuracao ?? []).filter((d) => d.data >= primeiroMes);
  const incompletos = diasMes.filter((d) => d.situacao === "incompleto");
  const pessoasIncompletas = new Set(incompletos.map((d) => d.funcionario_id));
  // Batidas a menos que a jornada (ex.: bateu entrada e saída do almoço e não voltou): conta como se
  // tivesse ido embora. Pode ser esquecimento: o dono confere nos últimos 7 dias.
  const aMenos = (apuracao ?? []).filter((d) => d.data >= seteDias[0] && d.situacao !== "incompleto" && batidasAMenos(d.alertas));
  const pessoasAMenos = new Set(aMenos.map((d) => d.funcionario_id));
  const acimaLimite = (apuracao ?? []).filter((d) => d.data >= seteDias[0] && d.extra_min + d.extra_repouso_min > LIMITE_EXTRA_DIA_MIN);
  const bancoVencendo = regras.destino_saldo === "banco" ? saldos.filter((s) => s.a_vencer_30d_min > 0 && nomeFunc.has(s.funcionario_id)) : [];
  // eslint-disable-next-line react-hooks/purity -- página dinâmica: "agora" é lido a cada requisição
  const instante = Date.now();
  const tabletsSemSinal = (tablets ?? []).filter((t) => !t.ultimo_heartbeat || instante - new Date(t.ultimo_heartbeat).getTime() >= OFFLINE_MS).length;
  const semJornada = por("sem_jornada").length;
  const mes = hoje.slice(0, 7);

  // Empresa começando: o que falta configurar (só para quem gerencia).
  const passos: PassoInicio[] = PODE_GERENCIAR.includes(empresa.perfil)
    ? [
        {
          feito: !!regrasSalvas,
          titulo: "Conferir as regras da empresa",
          detalhe: "Atividade (comércio ou outras), banco de horas ou pagamento, tolerâncias e convenção coletiva.",
          href: "/painel/adequacao",
        },
        {
          feito: (funcionarios ?? []).length > 0,
          titulo: "Cadastrar os funcionários",
          detalhe: "Nome, CPF e data de admissão. Cada um recebe um PIN para o tablet.",
          href: "/painel/funcionarios",
        },
        {
          feito: (funcionarios ?? []).length > 0 && semJornada === 0,
          titulo: "Definir a jornada de cada funcionário",
          detalhe: semJornada ? `${pl(semJornada, "funcionário está", "funcionários estão")} sem jornada: sem ela não há cálculo de horas.` : "Em Funcionários, abra cada um e use a aba Jornada.",
          href: "/painel/funcionarios",
        },
        {
          feito: (tablets ?? []).length > 0,
          titulo: "Conectar o tablet",
          detalhe: "Gere o código em Tablets e digite no tablet, na página do quiosque.",
          href: "/painel/tablets",
        },
        {
          feito: (feriadosProprios ?? 0) > 0,
          titulo: "Cadastrar os feriados da cidade e do estado",
          detalhe: "Os feriados nacionais já vêm prontos; os municipais e estaduais, não.",
          href: "/painel/feriados",
          opcional: true,
        },
      ]
    : [];

  const pendencias: { icone: LucideIcon; texto: string; href: string | null; grave?: boolean }[] = [];
  if (atestadosPendentes) pendencias.push({ icone: BriefcaseMedical, texto: `${pl(atestadosPendentes, "atestado ou pedido", "atestados ou pedidos")} para aprovar`, href: "/painel/atestados", grave: true });
  if (correcoesPendentes) pendencias.push({ icone: FileWarning, texto: `${pl(correcoesPendentes, "correção", "correções")} de batida para aprovar`, href: "/painel/atestados", grave: true });
  if (incompletos.length)
    pendencias.push({
      icone: Hourglass,
      texto: `${pl(incompletos.length, "dia", "dias")} com batida faltando neste mês${pessoasIncompletas.size > 1 ? ` (${pessoasIncompletas.size} pessoas)` : ""}: fica fora do cálculo até alguém corrigir`,
      href: pessoasIncompletas.size === 1 ? `/painel/batidas/funcionario/${[...pessoasIncompletas][0]}?mes=${mes}` : `/painel/horas?mes=${mes}`,
      grave: true,
    });
  if (aMenos.length)
    pendencias.push({
      icone: Hourglass,
      texto: `${pl(aMenos.length, "dia", "dias")} nos últimos 7 dias com menos batidas que a jornada${pessoasAMenos.size > 1 ? ` (${pessoasAMenos.size} pessoas)` : ""}: confira se alguém esqueceu de bater (já entrou como débito)`,
      href: pessoasAMenos.size === 1 ? `/painel/batidas/funcionario/${[...pessoasAMenos][0]}?mes=${aMenos[0].data.slice(0, 7)}` : `/painel/horas?mes=${mes}`,
      grave: true,
    });
  if (acimaLimite.length)
    pendencias.push({
      icone: TrendingUp,
      texto: `${pl(acimaLimite.length, "dia", "dias")} com mais de 2h de extra nos últimos 7 dias (limite da CLT, art. 59)`,
      href: `/painel/horas?mes=${mes}`,
    });
  if (bancoVencendo.length)
    pendencias.push({ icone: PiggyBank, texto: `${pl(bancoVencendo.length, "pessoa", "pessoas")} com horas do banco vencendo em 30 dias: combine a folga`, href: "/painel/banco-horas" });
  if (offlineRecusadas)
    pendencias.push({ icone: ShieldAlert, texto: `${pl(offlineRecusadas, "batida feita sem internet foi recusada", "batidas feitas sem internet foram recusadas")} nos últimos 7 dias`, href: "/painel/tablets#recusadas", grave: true });
  // Mais de 24 h sem sinal: as batidas guardadas no tablet e os comprovantes (prazo de 48 h) estão atrasados.
  const tablets24h = (tablets ?? []).filter((t) => t.ultimo_heartbeat && instante - new Date(t.ultimo_heartbeat).getTime() >= 24 * 3_600_000).length;
  if (tablets24h)
    pendencias.push({
      icone: Tablet,
      texto: `${pl(tablets24h, "tablet", "tablets")} sem internet há mais de 24 h: as batidas estão guardadas nele e os comprovantes atrasam (prazo de 48 h). Ligue a internet do tablet.`,
      href: opera ? "/painel/tablets" : null,
      grave: true,
    });
  if (tabletsSemSinal - tablets24h > 0)
    pendencias.push({ icone: Tablet, texto: `${pl(tabletsSemSinal - tablets24h, "tablet", "tablets")} sem sinal há mais de 10 minutos`, href: opera ? "/painel/tablets" : null, grave: true });
  if (semJornada && opera) pendencias.push({ icone: CalendarClock, texto: `${pl(semJornada, "funcionário sem jornada: não entra", "funcionários sem jornada: não entram")} no cálculo`, href: "/painel/funcionarios" });

  const presenca = presencaPorDia(apuracao ?? [], seteDias);
  const destaques = destaquesDoMes(diasMes, hoje);
  const comNome = (l: { funcionarioId: string; minutos: number; dias: number }[]) => l.map((d) => ({ id: d.funcionarioId, nome: nomeFunc.get(d.funcionarioId) ?? "—", minutos: d.minutos, dias: d.dias }));
  const pasta = (id: string) => `/painel/batidas/funcionario/${id}?mes=${mes}`;
  const filiaisAtivas = (filiais ?? []).filter((f) => f.ativo);
  const hora = horaNoFuso(agora, FUSO_PADRAO);

  const cartoes: { titulo: string; valor: number; nota: string; icone: LucideIcon; href: string; destaque: string }[] = [
    { titulo: "Trabalhando agora", valor: trabalhando, nota: `${por("intervalo").length} no intervalo · ${pl(por("saiu").length, "já saiu", "já saíram")}`, icone: UserCheck, href: "#agora", destaque: trabalhando ? "text-green-800" : "" },
    {
      titulo: "Atrasados",
      valor: por("atrasado").length,
      nota: chegaramAtrasados ? `+ ${pl(chegaramAtrasados, "chegou atrasado", "chegaram atrasados")}` : "ainda sem bater o ponto",
      icone: AlarmClock,
      href: "#agora",
      destaque: por("atrasado").length ? "text-orange-900" : "",
    },
    { titulo: "Não vieram", valor: naoVieram, nota: "expediente acabou sem batida", icone: UserX, href: "#agora", destaque: naoVieram ? "text-red-800" : "" },
    { titulo: "De folga ou afastados", valor: ausentes, nota: `${pl(por("a_chegar").length, "ainda vai chegar", "ainda vão chegar")}`, icone: CalendarClock, href: "#agora", destaque: "" },
  ];

  const grupos = ORDEM_SITUACAO.map((s) => ({ s, itens: por(s) })).filter((g) => g.itens.length);

  return (
    <div className="flex flex-col gap-6 sm:gap-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Visão geral</h1>
          <p className="mt-1 text-muted-foreground">
            {empresa.nome_exibicao} · situação às {hora}
          </p>
        </div>
        <Link href="/painel" prefetch={false} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold hover:bg-muted">
          <RefreshCw className="size-4" aria-hidden="true" /> Atualizar
        </Link>
      </div>

      <PrimeirosPassos passos={passos} />

      <section aria-label="Agora" className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-4">
        {cartoes.map(({ titulo, valor, nota, icone: Icone, href, destaque }) => (
          <a key={titulo} href={href} className="block rounded-xl border border-border bg-card p-3 transition-colors hover:border-primary hover:bg-muted/40 sm:p-5">
            <div className="flex items-center justify-between gap-1 text-xs font-medium text-muted-foreground sm:text-sm">
              <span className="truncate">{titulo}</span>
              <Icone className="size-4 shrink-0 sm:size-5" aria-hidden="true" />
            </div>
            <p className={`mt-2 text-2xl font-bold tabular-nums sm:mt-3 sm:text-3xl ${destaque}`}>{valor}</p>
            <p className="mt-1 text-xs text-muted-foreground">{nota}</p>
          </a>
        ))}
      </section>

      <div className="grid gap-6 lg:grid-cols-5">
        {/* Quem está onde */}
        <section id="agora" aria-labelledby="titulo-agora" className="min-w-0 scroll-mt-20 rounded-xl border border-border bg-card lg:col-span-3">
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-5">
            <h2 id="titulo-agora" className="font-semibold">
              Equipe agora
            </h2>
            <Link href="/painel/batidas" className="inline-flex min-h-9 items-center gap-1 text-sm font-medium text-primary hover:underline">
              Batidas de hoje <ChevronRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
          {grupos.length ? (
            <ul className="divide-y divide-border">
              {grupos.flatMap(({ itens }) =>
                itens.map((l) => (
                  <li key={l.id}>
                    <Link href={pasta(l.id)} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/40 sm:px-5">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{l.nome}</span>
                        <span className="block text-xs text-muted-foreground">{detalhe(l, filiaisAtivas.length > 1)}</span>
                      </span>
                      <SeloSituacao situacao={l.situacao} />
                    </Link>
                  </li>
                )),
              )}
            </ul>
          ) : (
            <p className="px-5 py-8 text-center text-sm text-muted-foreground">Nenhum funcionário ativo.</p>
          )}
        </section>

        {/* O que precisa de atenção */}
        <section aria-labelledby="titulo-pendencias" className="min-w-0 rounded-xl border border-border bg-card lg:col-span-2 lg:self-start">
          <h2 id="titulo-pendencias" className="border-b border-border px-4 py-3 font-semibold sm:px-5">
            Precisa de atenção
          </h2>
          {pendencias.length ? (
            <ul className="divide-y divide-border">
              {pendencias.map(({ icone: Icone, texto, href, grave }) => {
                const conteudo = (
                  <>
                    <Icone className={`mt-0.5 size-4 shrink-0 ${grave ? "text-orange-800" : "text-muted-foreground"}`} aria-hidden="true" />
                    <span className="flex-1 text-sm">{texto}</span>
                    {href && <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
                  </>
                );
                return (
                  <li key={texto}>
                    {href ? (
                      <Link href={href} className="flex items-start gap-3 px-4 py-3 hover:bg-muted/40 sm:px-5">
                        {conteudo}
                      </Link>
                    ) : (
                      <div className="flex items-start gap-3 px-4 py-3 sm:px-5">{conteudo}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="flex items-center justify-center gap-2 px-5 py-8 text-sm text-muted-foreground">
              <CircleCheck className="size-4 text-green-800" aria-hidden="true" /> Nada pendente. Tudo em dia.
            </p>
          )}
        </section>
      </div>

      <section aria-labelledby="titulo-semana" className="rounded-xl border border-border bg-card p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="titulo-semana" className="font-semibold">
            Presença nos últimos 7 dias
          </h2>
          <p className="text-xs text-muted-foreground">% dos escalados que vieram trabalhar · passe o mouse para ver o dia</p>
        </div>
        <GraficoPresenca dias={presenca} />
      </section>

      <section aria-labelledby="titulo-destaques" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="titulo-destaques" className="font-semibold">
            Destaques do mês
          </h2>
          <Link href={`/painel/horas?mes=${mes}`} className="inline-flex min-h-9 items-center gap-1 text-sm font-medium text-primary hover:underline">
            Horas do mês <ChevronRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          <ListaDestaque titulo="Mais horas extras" icone={TrendingUp} itens={comNome(destaques.extras)} valor="horas" vazio="Ninguém fez extra neste mês." hrefDe={pasta} />
          <ListaDestaque titulo="Mais atrasos" icone={AlarmClock} itens={comNome(destaques.atrasos)} valor="horas" vazio="Nenhum atraso neste mês." hrefDe={pasta} />
          <ListaDestaque titulo="Mais faltas" icone={UserX} itens={comNome(destaques.faltas)} valor="dias" vazio="Nenhuma falta sem justificativa." hrefDe={pasta} />
        </div>
        <p className="text-xs text-muted-foreground">Conta até ontem, pelo cálculo oficial. Dias com batida faltando ficam de fora até alguém corrigir.</p>
      </section>

      {filiaisAtivas.length > 1 && (
        <section aria-labelledby="titulo-filiais" className="rounded-xl border border-border bg-card">
          <h2 id="titulo-filiais" className="border-b border-border px-4 py-3 font-semibold sm:px-5">
            Filiais
          </h2>
          <ul className="divide-y divide-border">
            {filiaisAtivas.map((f) => {
              const daFilial = linhas.filter((l) => l.filial_id === f.id);
              const ativos = daFilial.filter((l) => l.situacao === "trabalhando" || l.situacao === "intervalo").length;
              return (
                <li key={f.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                  <MapPin className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{f.nome}</span>
                    <span className="block text-xs text-muted-foreground">
                      {rotuloFuso(f.fuso)} · {pl(daFilial.length, "funcionário", "funcionários")} · {pl((tablets ?? []).filter((t) => t.filial_id === f.id).length, "tablet", "tablets")}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm tabular-nums">
                    <span className="font-semibold">{ativos}</span> <span className="text-muted-foreground">trabalhando</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Linha de detalhe de cada pessoa: horário, atraso e filial. */
function detalhe(l: Linha, mostrarFilial: boolean): string {
  const partes: string[] = [];
  if (l.chegada) partes.push(`entrou ${l.chegada}`);
  else if (l.entradaPrevista && (l.situacao === "a_chegar" || l.situacao === "atrasado" || l.situacao === "nao_veio")) partes.push(`entrada prevista ${l.entradaPrevista}`);
  if (l.atrasoMin > 0) partes.push(l.situacao === "atrasado" ? `${formatarMinutos(l.atrasoMin)} sem bater` : `${formatarMinutos(l.atrasoMin)} de atraso`);
  if (!partes.length && l.cargo) partes.push(l.cargo);
  if (mostrarFilial && l.filial) partes.push(l.filial);
  return partes.join(" · ") || " ";
}
