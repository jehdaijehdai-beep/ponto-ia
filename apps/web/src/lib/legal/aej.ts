/**
 * AEJ — Arquivo Eletrônico de Jornada (Portaria MTP 671/2021, anexo, leiaute "002").
 * Campos separados por "|" (sem "|" depois do último). Registros: 01 cabeçalho, 02 REP, 03 vínculos,
 * 04 horários contratuais, 05 marcações, 07 ausências e banco de horas, 08 programa (PTRP), 99 trailer
 * e a linha da assinatura digital (.p7s destacado).
 */
import { ASSINATURA_P7S, FIM_DE_LINHA, textoLatin1 } from "./comum";

type TipoMarcacao = "entrada" | "saida_almoco" | "volta_almoco" | "saida";
type DiaJornada = { entrada: string; saida_intervalo?: string | null; volta_intervalo?: string | null; saida: string } | null;

export type DadosAej = {
  empresa: { razaoSocial: string; cnpj: string };
  inicio: string;
  fim: string;
  geradoEm: string;
  inpi: string;
  programa: { nome: string; versao: string; documentoDesenvolvedor: string; razaoDesenvolvedor: string; emailDesenvolvedor: string };
  funcionarios: { id: string; nome: string; cpf: string }[];
  jornadas: { funcionario_id: string; vigente_desde: string; criado_em: string; dias: DiaJornada[] }[];
  /** Batidas originais do REP (com o motivo, se foram desconsideradas por um ajuste aprovado). */
  marcacoes: { funcionario_id: string; dia: string; dh: string; tipo: TipoMarcacao; desconsiderada: string | null }[];
  /** Batidas incluídas manualmente (ajuste aprovado). */
  incluidas: { funcionario_id: string; dia: string; dh: string; tipo: TipoMarcacao; motivo: string }[];
  ausencias: { funcionario_id: string; data: string; tipo: 1 | 2 }[];
  banco: { funcionario_id: string; data: string; minutos: number }[];
};

const linha = (...campos: (string | number)[]) => campos.map((c) => textoLatin1(String(c))).join("|");
const soDigitos = (s: string) => s.replace(/\D/g, "");
const tipoDocumento = (doc: string) => (soDigitos(doc).length === 11 ? "2" : "1");
const hhmm = (h: string) => h.replace(":", "");
const paraMin = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));

/** Dia da semana no padrão da jornada (0 = segunda … 6 = domingo). */
export function indiceSemana(data: string): number {
  const [a, m, d] = data.split("-").map(Number);
  return (new Date(Date.UTC(a, m - 1, d)).getUTCDay() + 6) % 7;
}

/** Pares entrada/saída do dia, em "HH:MM". */
function pares(d: NonNullable<DiaJornada>): [string, string][] {
  return d.saida_intervalo && d.volta_intervalo
    ? [
        [d.entrada, d.saida_intervalo],
        [d.volta_intervalo, d.saida],
      ]
    : [[d.entrada, d.saida]];
}

/** Minutos noturnos (22h às 5h) de um intervalo em minutos do dia (pode passar da meia-noite). */
function minutosNoturnos(ini: number, fim: number): number {
  let total = 0;
  for (let t = ini; t < fim; t++) {
    const m = t % 1440;
    if (m >= 1320 || m < 300) total++;
  }
  return total;
}

/** Duração da jornada em minutos, com a hora noturna reduzida (52min30s = 1 hora). */
export function duracaoJornada(d: NonNullable<DiaJornada>): number {
  let total = 0;
  let base = paraMin(d.entrada);
  for (const [e, s] of pares(d)) {
    let ini = paraMin(e);
    let fim = paraMin(s);
    while (ini < base) ini += 1440;
    while (fim <= ini) fim += 1440;
    base = fim;
    const noturno = minutosNoturnos(ini, fim);
    total += fim - ini - noturno + Math.round((noturno * 60) / 52.5);
  }
  return total;
}

/** Código do horário contratual: os horários do dia, ex.: "0800-1200-1300-1700". */
export const codigoHorario = (d: NonNullable<DiaJornada>) => pares(d).flat().map(hhmm).join("-");

const HORARIO_LIVRE = "LIVRE";

function jornadaNoDia(jornadas: DadosAej["jornadas"], funcionario: string, dia: string) {
  return (
    jornadas
      .filter((j) => j.funcionario_id === funcionario && j.vigente_desde <= dia)
      .sort((a, b) => (a.vigente_desde === b.vigente_desde ? b.criado_em.localeCompare(a.criado_em) : b.vigente_desde.localeCompare(a.vigente_desde)))[0] ?? null
  );
}

/** Horário do dia; em dia de folga (ou sem jornada) usa o primeiro horário da jornada, ou "LIVRE". */
function horarioDoDia(jornadas: DadosAej["jornadas"], funcionario: string, dia: string): NonNullable<DiaJornada> | null {
  const j = jornadaNoDia(jornadas, funcionario, dia);
  if (!j) return null;
  return j.dias[indiceSemana(dia)] ?? j.dias.find((x) => x) ?? null;
}

const ORDEM_TIPO: Record<TipoMarcacao, number> = { entrada: 0, saida_almoco: 1, volta_almoco: 2, saida: 3 };

export function gerarAej(d: DadosAej): string {
  const linhas: string[] = [];
  const cont = { "01": 0, "02": 0, "03": 0, "04": 0, "05": 0, "06": 0, "07": 0, "08": 0 };
  const add = (tipo: keyof typeof cont, ...campos: (string | number)[]) => {
    cont[tipo]++;
    linhas.push(linha(tipo, ...campos));
  };

  add("01", tipoDocumento(d.empresa.cnpj), soDigitos(d.empresa.cnpj), "", "", d.empresa.razaoSocial.slice(0, 150), d.inicio, d.fim, d.geradoEm, "002");
  add("02", 1, 3, soDigitos(d.inpi).padStart(17, "0"));

  const vinculo = new Map<string, number>();
  const funcionarios = [...d.funcionarios].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  funcionarios.forEach((f, i) => {
    vinculo.set(f.id, i + 1);
    add("03", i + 1, soDigitos(f.cpf).padStart(11, "0"), f.nome.slice(0, 150));
  });

  // Marcações de cada funcionário por dia: originais e incluídas, na ordem do horário.
  type Item = { funcionario: string; dia: string; dh: string; tipo: TipoMarcacao; fonte: "O" | "I"; motivo: string; desconsiderada: boolean };
  const itens: Item[] = [
    ...d.marcacoes.map((m) => ({ funcionario: m.funcionario_id, dia: m.dia, dh: m.dh, tipo: m.tipo, fonte: "O" as const, motivo: m.desconsiderada ?? "", desconsiderada: !!m.desconsiderada })),
    ...d.incluidas.map((m) => ({ funcionario: m.funcionario_id, dia: m.dia, dh: m.dh, tipo: m.tipo, fonte: "I" as const, motivo: m.motivo, desconsiderada: false })),
  ].filter((m) => vinculo.has(m.funcionario));
  itens.sort(
    (a, b) =>
      vinculo.get(a.funcionario)! - vinculo.get(b.funcionario)! || a.dia.localeCompare(b.dia) || a.dh.localeCompare(b.dh) || ORDEM_TIPO[a.tipo] - ORDEM_TIPO[b.tipo],
  );

  // Horários contratuais usados nas primeiras entradas.
  const horarios = new Map<string, NonNullable<DiaJornada> | null>();
  const codigoDoDia = (funcionario: string, dia: string) => {
    const h = horarioDoDia(d.jornadas, funcionario, dia);
    const codigo = h ? codigoHorario(h) : HORARIO_LIVRE;
    horarios.set(codigo, h);
    return codigo;
  };

  const registros05: string[] = [];
  let chaveDia = "";
  let validas = 0;
  for (const m of itens) {
    const chave = `${m.funcionario}|${m.dia}`;
    if (chave !== chaveDia) {
      chaveDia = chave;
      validas = 0;
    }
    const idRep = m.fonte === "O" ? "1" : "";
    if (m.desconsiderada) {
      registros05.push(linha("05", vinculo.get(m.funcionario)!, m.dh, idRep, "D", Math.floor(validas / 2) + 1, m.fonte, "", m.motivo.slice(0, 150)));
      continue;
    }
    const entrada = validas % 2 === 0;
    const seq = Math.floor(validas / 2) + 1;
    const codigo = entrada && seq === 1 ? codigoDoDia(m.funcionario, m.dia) : "";
    registros05.push(linha("05", vinculo.get(m.funcionario)!, m.dh, idRep, entrada ? "E" : "S", seq, m.fonte, codigo, m.fonte === "I" ? m.motivo.slice(0, 150) : ""));
    validas++;
  }

  for (const [codigo, h] of horarios) {
    if (!h) add("04", codigo, 0, "0000", "0000");
    else add("04", codigo, duracaoJornada(h), ...pares(h).flat().map(hhmm));
  }
  for (const r of registros05) {
    cont["05"]++;
    linhas.push(r);
  }

  const ausencias = [...d.ausencias]
    .filter((a) => vinculo.has(a.funcionario_id))
    .map((a) => ({ v: vinculo.get(a.funcionario_id)!, data: a.data, campos: [a.tipo, a.data, "", ""] as (string | number)[] }));
  const banco = d.banco
    .filter((b) => vinculo.has(b.funcionario_id) && b.minutos !== 0)
    .map((b) => ({ v: vinculo.get(b.funcionario_id)!, data: b.data, campos: [3, b.data, Math.abs(b.minutos), b.minutos > 0 ? 1 : 2] as (string | number)[] }));
  for (const a of [...ausencias, ...banco].sort((x, y) => x.v - y.v || x.data.localeCompare(y.data))) add("07", a.v, ...a.campos);

  const p = d.programa;
  add("08", p.nome, p.versao, tipoDocumento(p.documentoDesenvolvedor), soDigitos(p.documentoDesenvolvedor), p.razaoDesenvolvedor, p.emailDesenvolvedor);

  linhas.push(linha("99", cont["01"], cont["02"], cont["03"], cont["04"], cont["05"], cont["06"], cont["07"], cont["08"]));
  linhas.push(ASSINATURA_P7S);
  return linhas.join(FIM_DE_LINHA) + FIM_DE_LINHA;
}

export const nomeArquivoAej = (cnpj: string, inicio: string, fim: string) => `AEJ_${soDigitos(cnpj)}_${inicio}_${fim}.txt`;
