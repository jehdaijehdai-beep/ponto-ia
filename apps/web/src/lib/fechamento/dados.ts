import "server-only";
import type { Sessao } from "@/lib/auth/dal";
import { diaNoFuso, horaNoFuso } from "@/lib/batidas";
import { ROTULO_TRATAMENTO, type TipoTratamento } from "@/lib/jornada/calendario";
import { calendarioDsr, custoPeriodo } from "@/lib/jornada/custos";
import { carregarRegras, carregarRemuneracoes, type RegrasEmpresa } from "@/lib/jornada/servidor";

/**
 * Dados do fechamento de uma competência, lidos do que foi APURADO e travado no banco
 * (apuracao_diaria + banco de horas), com as batidas originais para o espelho.
 */

export type LinhaDia = {
  data: string;
  entrada: string;
  saidaAlmoco: string;
  voltaAlmoco: string;
  saida: string;
  trabalhadoMin: number;
  extraMin: number;
  extraRepousoMin: number;
  devidoMin: number;
  ocorrencia: string;
};

export type FuncionarioFechamento = {
  id: string;
  nome: string;
  cpf: string;
  cargo: string;
  filial: string;
  previstoMin: number;
  trabalhadoMin: number;
  extraMin: number;
  extraRepousoMin: number;
  noturnoMin: number;
  devidoMin: number;
  faltasJustificadas: number;
  faltasInjustificadas: number;
  atrasos: number;
  atrasoMin: number;
  incompletos: string[];
  bancoAnteriorMin: number;
  bancoMovimentoMin: number;
  bancoAtualMin: number;
  bancoPagoMin: number;
  valorFolha: number | null;
  dias: LinhaDia[];
  /** Assinatura eletrônica do espelho pelo funcionário (Meu ponto), válida para o fechamento atual. */
  assinatura?: { decisao: "concordo" | "discordo"; comentario: string | null; em: string; hash: string } | null;
};

export type DadosFechamento = {
  empresa: { razaoSocial: string; cnpj: string };
  competencia: string; // AAAA-MM
  regras: RegrasEmpresa;
  funcionarios: FuncionarioFechamento[];
  tratamentosPendentes: number;
  ajustesPendentes: number;
  semJornadaComBatidas: string[];
};

type Supa = Sessao["supabase"];

/** Lê todas as páginas de uma consulta (o PostgREST devolve no máximo 1.000 linhas por vez). */
async function todas<T>(consulta: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const saida: T[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await consulta(de, de + 999);
    if (error) throw new Error("Falha ao ler os dados do fechamento.");
    saida.push(...(data ?? []));
    if (!data || data.length < 1000) return saida;
  }
}

const OCORRENCIA_SITUACAO: Record<string, string> = { repouso: "Folga", falta: "Falta", incompleto: "Batida faltando" };

export async function carregarDadosFechamento(supabase: Supa, empresaId: string, competencia: string): Promise<DadosFechamento> {
  const primeiro = `${competencia}-01`;
  const ultimo = new Date(Date.UTC(Number(competencia.slice(0, 4)), Number(competencia.slice(5, 7)), 0)).toISOString().slice(0, 10);

  const [{ data: empresa }, regras, salarios, apuracoes, lancamentos, tratamentos, feriados, { data: funcs }] = await Promise.all([
    supabase.from("empresas").select("razao_social, cnpj").eq("id", empresaId).single(),
    carregarRegras(supabase, empresaId),
    carregarRemuneracoes(supabase, empresaId),
    todas<{
      funcionario_id: string; data: string; previsto_min: number; trabalhado_min: number; extra_min: number; extra_repouso_min: number;
      noturno_min: number; devido_min: number; atraso_min: number; falta: string; situacao: string; feriado: boolean; alertas: string[];
    }>((de, ate) =>
      supabase
        .from("apuracao_diaria")
        .select("funcionario_id, data, previsto_min, trabalhado_min, extra_min, extra_repouso_min, noturno_min, devido_min, atraso_min, falta, situacao, feriado, alertas")
        .eq("empresa_id", empresaId)
        .gte("data", primeiro)
        .lte("data", ultimo)
        .order("funcionario_id")
        .order("data")
        .range(de, ate),
    ),
    todas<{ funcionario_id: string; data: string; minutos: number; tipo: string }>((de, ate) =>
      supabase.from("banco_horas_lancamentos").select("funcionario_id, data, minutos, tipo").eq("empresa_id", empresaId).lte("data", ultimo).order("id").range(de, ate),
    ),
    todas<{ funcionario_id: string; tipo: TipoTratamento; data_inicio: string; data_fim: string; dia_inteiro: boolean; minutos: number | null; status: string }>((de, ate) =>
      supabase
        .from("tratamentos_situacao")
        .select("funcionario_id, tipo, data_inicio, data_fim, dia_inteiro, minutos, status")
        .eq("empresa_id", empresaId)
        .lte("data_inicio", ultimo)
        .gte("data_fim", primeiro)
        .order("id")
        .range(de, ate),
    ),
    todas<{ data: string; descricao: string; tipo: string; empresa_id: string | null; filial_id: string | null }>((de, ate) =>
      supabase.from("feriados").select("data, descricao, tipo, empresa_id, filial_id").gte("data", primeiro).lte("data", ultimo).order("data").range(de, ate),
    ),
    supabase.from("funcionarios").select("id, nome, cpf_mascarado, cargo, filial_id, filiais(nome)").eq("empresa_id", empresaId).order("nome"),
  ]);
  // Escala do mês (folgas da escala e compensações de repouso trabalhado), com a semana vizinha.
  const escala = await todas<{ funcionario_id: string; data: string; compensa_data: string | null }>((de, ate) =>
    supabase
      .from("escala_folgas")
      .select("funcionario_id, data, compensa_data")
      .eq("empresa_id", empresaId)
      .gte("data", new Date(Date.parse(`${primeiro}T12:00:00Z`) - 6 * 86400000).toISOString().slice(0, 10))
      .lte("data", new Date(Date.parse(`${ultimo}T12:00:00Z`) + 6 * 86400000).toISOString().slice(0, 10))
      .order("data")
      .range(de, ate),
  );
  if (!empresa) throw new Error("Empresa não encontrada.");
  // Correções de batida do mês (Portaria 671: a original fica; a incluída e a desconsiderada aparecem marcadas).
  const ajustes = await todas<{ funcionario_id: string; tipo: "incluir" | "desconsiderar"; dia: string; data_hora: string | null; fuso: string | null; tipo_marcacao: string | null; marcacao_id: string | null; status: string }>((de, ate) =>
    supabase
      .from("marcacoes_ajustes_situacao")
      .select("funcionario_id, tipo, dia, data_hora, fuso, tipo_marcacao, marcacao_id, status")
      .eq("empresa_id", empresaId)
      .gte("dia", primeiro)
      .lte("dia", ultimo)
      .in("status", ["aprovado", "pendente"])
      .order("id")
      .range(de, ate),
  );
  const aprovados = ajustes.filter((a) => a.status === "aprovado");

  const lista = (funcs ?? []) as unknown as { id: string; nome: string; cpf_mascarado: string; cargo: string | null; filial_id: string; filiais: { nome: string } | null }[];
  const comApuracao = new Set(apuracoes.map((a) => a.funcionario_id));
  const funcionarios: FuncionarioFechamento[] = [];
  const semJornadaComBatidas: string[] = [];

  for (const f of lista) {
    // Batidas originais do mês (uma consulta por funcionário, paginada).
    const batidas = await todas<{ id: string; tipo: string; data_hora: string; fuso: string }>((de, ate) =>
      supabase
        .from("marcacoes")
        .select("id, tipo, data_hora, fuso")
        .eq("funcionario_id", f.id)
        .gte("data_hora", new Date(`${primeiro}T00:00:00-02:00`).toISOString())
        .lte("data_hora", new Date(`${ultimo}T23:59:59-05:00`).toISOString())
        .order("data_hora")
        .range(de, ate),
    );
    const ajFunc = aprovados.filter((a) => a.funcionario_id === f.id);
    const desconsideradas = new Set(ajFunc.filter((a) => a.tipo === "desconsiderar").map((a) => a.marcacao_id));
    const porDia = new Map<string, { tipo: string; hora: string; instante: string }[]>();
    const poe = (d: string, x: { tipo: string; hora: string; instante: string }) => porDia.set(d, [...(porDia.get(d) ?? []), x]);
    for (const b of batidas) {
      const d = diaNoFuso(b.data_hora, b.fuso);
      if (d < primeiro || d > ultimo) continue;
      poe(d, { tipo: b.tipo, hora: horaNoFuso(b.data_hora, b.fuso) + (desconsideradas.has(b.id) ? " (D)" : ""), instante: b.data_hora });
    }
    for (const a of ajFunc) {
      if (a.tipo === "incluir" && a.data_hora && a.fuso && a.tipo_marcacao) poe(a.dia, { tipo: a.tipo_marcacao, hora: `${horaNoFuso(a.data_hora, a.fuso)} (I)`, instante: a.data_hora });
    }
    for (const l of porDia.values()) l.sort((x, y) => x.instante.localeCompare(y.instante));
    if (!comApuracao.has(f.id)) {
      if (porDia.size) semJornadaComBatidas.push(f.nome);
      continue;
    }

    const dias = apuracoes.filter((a) => a.funcionario_id === f.id);
    const doFunc = tratamentos.filter((t) => t.funcionario_id === f.id && t.status === "aprovado");
    const feriadoDe = (d: string) =>
      feriados.find((x) => x.data === d && x.tipo === "feriado" && (!x.filial_id || x.filial_id === f.filial_id))?.descricao;
    const horas = (lista: { tipo: string; hora: string; instante: string }[] | undefined, tipo: string) =>
      (lista ?? []).filter((b) => b.tipo === tipo).map((b) => b.hora).join(" / ");

    const escalaFunc = escala.filter((x) => x.funcionario_id === f.id);
    const br = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
    const linhas: LinhaDia[] = dias.map((a) => {
      const b = porDia.get(a.data);
      const compensadoPor = escalaFunc.find((x) => x.compensa_data === a.data)?.data;
      const folgaEscala = escalaFunc.find((x) => x.data === a.data);
      const tr = doFunc.find((t) => t.data_inicio <= a.data && a.data <= t.data_fim);
      const fer = a.feriado ? feriadoDe(a.data) : undefined;
      const partes = [
        fer ? `Feriado: ${fer}` : a.situacao === "repouso" && a.trabalhado_min === 0 ? (folgaEscala?.compensa_data ? `Folga compensatória (trabalho em ${br(folgaEscala.compensa_data)})` : folgaEscala ? "Folga (escala)" : "Folga") : "",
        compensadoPor ? `Trabalho em folga compensado pela folga de ${br(compensadoPor)}` : "",
        tr ? ROTULO_TRATAMENTO[tr.tipo] + (tr.dia_inteiro ? "" : ` (${Math.floor((tr.minutos ?? 0) / 60)}h${String((tr.minutos ?? 0) % 60).padStart(2, "0")})`) : "",
        !tr && a.falta === "injustificada" ? "Falta" : "",
        a.situacao === "incompleto" ? OCORRENCIA_SITUACAO.incompleto : "",
        a.situacao === "repouso" && a.trabalhado_min > 0 ? "Trabalho em folga/feriado" : "",
        a.atraso_min > 0 ? `Atraso ${a.atraso_min} min` : "",
        ajFunc.some((x) => x.dia === a.data) ? "Batida corrigida pelo empregador" : "",
      ].filter(Boolean);
      return {
        data: a.data,
        entrada: horas(b, "entrada"),
        saidaAlmoco: horas(b, "saida_almoco"),
        voltaAlmoco: horas(b, "volta_almoco"),
        saida: horas(b, "saida"),
        trabalhadoMin: a.trabalhado_min,
        extraMin: a.extra_min,
        extraRepousoMin: a.extra_repouso_min,
        devidoMin: a.devido_min,
        ocorrencia: partes.join(" · "),
      };
    });

    const lancs = lancamentos.filter((l) => l.funcionario_id === f.id);
    const bancoAnteriorMin = lancs.filter((l) => l.data < primeiro).reduce((t, l) => t + l.minutos, 0);
    const doMes = lancs.filter((l) => l.data >= primeiro);
    const bancoMovimentoMin = doMes.reduce((t, l) => t + l.minutos, 0);
    const sal = salarios.filter((s) => s.funcionario_id === f.id);
    const custo = sal.length
      ? custoPeriodo(
          dias.filter((a) => a.situacao !== "incompleto").map((a) => ({ data: a.data, extraMin: a.extra_min, extraRepousoMin: a.extra_repouso_min, noturnoMin: a.noturno_min })),
          doMes,
          sal,
          regras,
          calendarioDsr(competencia, feriados.filter((x) => x.tipo === "feriado" && (!x.filial_id || x.filial_id === f.filial_id)).map((x) => x.data)),
        )
      : null;
    const soma = (k: "previsto_min" | "trabalhado_min" | "extra_min" | "extra_repouso_min" | "noturno_min" | "devido_min" | "atraso_min") =>
      dias.reduce((t, a) => t + a[k], 0);

    funcionarios.push({
      id: f.id,
      nome: f.nome,
      cpf: f.cpf_mascarado,
      cargo: f.cargo ?? "",
      filial: f.filiais?.nome ?? "",
      previstoMin: soma("previsto_min"),
      trabalhadoMin: soma("trabalhado_min"),
      extraMin: soma("extra_min"),
      extraRepousoMin: soma("extra_repouso_min"),
      noturnoMin: soma("noturno_min"),
      devidoMin: soma("devido_min"),
      faltasJustificadas: dias.filter((a) => a.falta === "justificada").length,
      faltasInjustificadas: dias.filter((a) => a.falta === "injustificada").length,
      atrasos: dias.filter((a) => a.atraso_min > 0).length,
      atrasoMin: soma("atraso_min"),
      incompletos: dias.filter((a) => a.situacao === "incompleto").map((a) => a.data),
      bancoAnteriorMin,
      bancoMovimentoMin,
      bancoAtualMin: bancoAnteriorMin + bancoMovimentoMin,
      bancoPagoMin: -doMes.filter((l) => l.tipo === "vencimento" || l.tipo === "pagamento").reduce((t, l) => t + l.minutos, 0),
      valorFolha: custo ? custo.valorFolha : null,
      dias: linhas,
    });
  }

  // Assinaturas do espelho (só valem as feitas sobre o fechamento atual).
  const { data: fech } = await supabase.from("fechamentos_mensais").select("id").eq("empresa_id", empresaId).eq("competencia", primeiro).maybeSingle();
  if (fech) {
    const { data: assin } = await supabase.rpc("assinaturas_fechamento", { p_fechamento: fech.id });
    for (const a of (assin ?? []) as { funcionario_id: string; decisao: "concordo" | "discordo" | null; comentario: string | null; assinado_em: string | null; hash_conteudo: string | null }[]) {
      const f = funcionarios.find((x) => x.id === a.funcionario_id);
      if (f) f.assinatura = a.decisao && a.assinado_em ? { decisao: a.decisao, comentario: a.comentario, em: a.assinado_em, hash: a.hash_conteudo ?? "" } : null;
    }
  }

  return {
    empresa: { razaoSocial: empresa.razao_social, cnpj: empresa.cnpj },
    competencia,
    regras,
    funcionarios,
    tratamentosPendentes: tratamentos.filter((t) => t.status === "pendente").length,
    ajustesPendentes: ajustes.filter((a) => a.status === "pendente").length,
    semJornadaComBatidas,
  };
}
