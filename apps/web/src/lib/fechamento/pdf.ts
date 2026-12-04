/**
 * PDF mensal para a contabilidade (layout de docs/DIFERENCIAIS-ANALISE.md, seção 4):
 * capa com código de verificação + QR, resumo geral, tabela por funcionário e espelho individual.
 * Só fontes padrão do PDF (Helvetica, WinAnsi): abre em qualquer leitor, sem arquivos de fonte.
 */
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import QRCode from "qrcode";
import type { DadosFechamento, FuncionarioFechamento } from "./dados";

export const A4: [number, number] = [595.28, 841.89];
export const A4_DEITADO: [number, number] = [841.89, 595.28];
export const MARGEM = 40;
export const COR = { texto: rgb(0.06, 0.09, 0.16), suave: rgb(0.39, 0.45, 0.55), linha: rgb(0.85, 0.87, 0.9), fundo: rgb(0.95, 0.96, 0.97), destaque: rgb(0.13, 0.33, 0.62), alerta: rgb(0.6, 0.25, 0.05) };

export type OpcoesPdf = { codigo: string; urlValidacao: string; geradoEm: Date; versao: number };

export function formatarHoras(min: number): string {
  const m = Math.abs(Math.round(min));
  return `${min < 0 ? "-" : ""}${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`;
}
const comSinal = (min: number) => (min > 0 ? "+" : "") + formatarHoras(min);
const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\s/g, " ");
export function formatarCnpj(c: string) {
  return c.length === 14 ? `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}` : c;
}
export function nomeCompetencia(comp: string) {
  const t = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${comp}-15T12:00:00Z`));
  return t.charAt(0).toUpperCase() + t.slice(1);
}
const diaCurto = (d: string) =>
  `${d.slice(8, 10)}/${d.slice(5, 7)} ${new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`)).replace(".", "")}`;

export type Coluna = { titulo: string; largura: number; alinhar?: "esq" | "dir"; semTraco?: boolean };

export class Escritor {
  doc: PDFDocument;
  normal!: PDFFont;
  negrito!: PDFFont;
  pagina!: PDFPage;
  y = 0;
  private cache = new Map<string, boolean>();
  constructor(doc: PDFDocument) {
    this.doc = doc;
  }
  async iniciar() {
    this.normal = await this.doc.embedFont(StandardFonts.Helvetica);
    this.negrito = await this.doc.embedFont(StandardFonts.HelveticaBold);
  }
  /** Troca o que a fonte padrão não tem (ex.: "−", "≈") para não quebrar o PDF. */
  limpar(t: string): string {
    const trocado = t.replace(/[−–]/g, "-").replace(/≈/g, "~").replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
    let saida = "";
    for (const ch of trocado) {
      let ok = this.cache.get(ch);
      if (ok === undefined) {
        try {
          this.normal.encodeText(ch);
          ok = true;
        } catch {
          ok = false;
        }
        this.cache.set(ch, ok);
      }
      saida += ok ? ch : "?";
    }
    return saida;
  }
  novaPagina(tamanho = A4) {
    this.pagina = this.doc.addPage(tamanho);
    this.y = this.pagina.getHeight() - MARGEM;
  }
  get largura() {
    return this.pagina.getWidth() - MARGEM * 2;
  }
  texto(t: string, opcoes: { x?: number; tamanho?: number; negrito?: boolean; cor?: ReturnType<typeof rgb>; maxLargura?: number; alinhar?: "esq" | "dir" | "centro" } = {}) {
    const fonte = opcoes.negrito ? this.negrito : this.normal;
    const tamanho = opcoes.tamanho ?? 10;
    let s = this.limpar(t);
    if (opcoes.maxLargura) s = this.cortar(s, fonte, tamanho, opcoes.maxLargura);
    const w = fonte.widthOfTextAtSize(s, tamanho);
    let x = opcoes.x ?? MARGEM;
    if (opcoes.alinhar === "dir" && opcoes.maxLargura) x = x + opcoes.maxLargura - w;
    if (opcoes.alinhar === "centro" && opcoes.maxLargura) x = x + (opcoes.maxLargura - w) / 2;
    this.pagina.drawText(s, { x, y: this.y, size: tamanho, font: fonte, color: opcoes.cor ?? COR.texto });
    return w;
  }
  cortar(s: string, fonte: PDFFont, tamanho: number, max: number) {
    if (fonte.widthOfTextAtSize(s, tamanho) <= max) return s;
    while (s.length > 1 && fonte.widthOfTextAtSize(`${s}…`, tamanho) > max) s = s.slice(0, -1);
    return `${s}…`;
  }
  /** Texto corrido com quebra de linha automática. */
  paragrafo(t: string, opcoes: { tamanho?: number; cor?: ReturnType<typeof rgb>; negrito?: boolean; recuo?: number; entrelinha?: number } = {}) {
    const tamanho = opcoes.tamanho ?? 9;
    const fonte = opcoes.negrito ? this.negrito : this.normal;
    const max = this.largura - (opcoes.recuo ?? 0);
    let atual = "";
    const linhas: string[] = [];
    for (const palavra of this.limpar(t).split(" ")) {
      const teste = atual ? `${atual} ${palavra}` : palavra;
      if (fonte.widthOfTextAtSize(teste, tamanho) > max && atual) {
        linhas.push(atual);
        atual = palavra;
      } else atual = teste;
    }
    if (atual) linhas.push(atual);
    for (const l of linhas) {
      if (this.y < MARGEM + 20) this.novaPagina(this.pagina.getWidth() > this.pagina.getHeight() ? A4_DEITADO : A4);
      this.pagina.drawText(l, { x: MARGEM + (opcoes.recuo ?? 0), y: this.y, size: tamanho, font: fonte, color: opcoes.cor ?? COR.texto });
      this.y -= opcoes.entrelinha ?? tamanho + 4;
    }
  }
  linha(espaco = 1) {
    this.pagina.drawLine({ start: { x: MARGEM, y: this.y }, end: { x: MARGEM + this.largura, y: this.y }, thickness: espaco, color: COR.linha });
  }
  pular(n: number) {
    this.y -= n;
  }
  /** Tabela com cabeçalho repetido a cada página nova. */
  tabela(colunas: Coluna[], linhas: { celulas: string[]; negrito?: boolean; fundo?: boolean }[], opcoes: { tamanho?: number; alturaLinha?: number; aoQuebrar?: () => void; tamanhoPagina?: [number, number] } = {}) {
    const tamanho = opcoes.tamanho ?? 8;
    const altura = opcoes.alturaLinha ?? 14;
    const cabecalho = () => {
      this.pagina.drawRectangle({ x: MARGEM, y: this.y - 4, width: this.largura, height: altura, color: COR.fundo });
      let x = MARGEM + 3;
      for (const c of colunas) {
        this.texto(c.titulo, { x, tamanho, negrito: true, cor: COR.suave, maxLargura: c.largura - 6, alinhar: c.alinhar });
        x += c.largura;
      }
      this.y -= altura;
    };
    cabecalho();
    for (const l of linhas) {
      if (this.y < MARGEM + 30) {
        this.novaPagina(opcoes.tamanhoPagina ?? A4);
        opcoes.aoQuebrar?.();
        cabecalho();
      }
      if (l.fundo) this.pagina.drawRectangle({ x: MARGEM, y: this.y - 4, width: this.largura, height: altura, color: COR.fundo });
      let x = MARGEM + 3;
      l.celulas.forEach((t, i) => {
        if (t || !colunas[i].semTraco) this.texto(t || "—", { x, tamanho, negrito: l.negrito, maxLargura: colunas[i].largura - 6, alinhar: colunas[i].alinhar, cor: t ? COR.texto : COR.linha });
        x += colunas[i].largura;
      });
      this.pagina.drawLine({ start: { x: MARGEM, y: this.y - 4 }, end: { x: MARGEM + this.largura, y: this.y - 4 }, thickness: 0.4, color: COR.linha });
      this.y -= altura;
    }
  }
}

async function desenharQr(e: Escritor, texto: string, x: number, yTopo: number, tamanho: number) {
  const qr = QRCode.create(texto, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  const modulo = tamanho / (n + 8);
  e.pagina.drawRectangle({ x, y: yTopo - tamanho, width: tamanho, height: tamanho, color: rgb(1, 1, 1) });
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (qr.modules.get(r, c)) e.pagina.drawRectangle({ x: x + (c + 4) * modulo, y: yTopo - (r + 5) * modulo, width: modulo, height: modulo, color: rgb(0, 0, 0) });
}

function totais(fs: FuncionarioFechamento[]) {
  const s = (k: keyof FuncionarioFechamento) => fs.reduce((t, f) => t + (f[k] as number), 0);
  const comValor = fs.filter((f) => f.valorFolha !== null);
  return {
    previsto: s("previstoMin"), trabalhado: s("trabalhadoMin"), extra: s("extraMin"), extraRepouso: s("extraRepousoMin"), noturno: s("noturnoMin"),
    devido: s("devidoMin"), faltasJ: s("faltasJustificadas"), faltasI: s("faltasInjustificadas"), atrasos: s("atrasos"), atrasoMin: s("atrasoMin"),
    bancoAnterior: s("bancoAnteriorMin"), bancoMov: s("bancoMovimentoMin"), bancoAtual: s("bancoAtualMin"), bancoPago: s("bancoPagoMin"),
    valorFolha: comValor.reduce((t, f) => t + (f.valorFolha ?? 0), 0), comValor: comValor.length,
  };
}

export async function gerarPdfFechamento(d: DadosFechamento, o: OpcoesPdf): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const competencia = nomeCompetencia(d.competencia);
  doc.setTitle(`Fechamento de ponto — ${competencia} — ${d.empresa.razaoSocial}`);
  doc.setAuthor("Ponto.IA");
  doc.setCreator("Ponto.IA");
  doc.setProducer("Ponto.IA");
  doc.setCreationDate(o.geradoEm);
  doc.setModificationDate(o.geradoEm);
  const e = new Escritor(doc);
  await e.iniciar();
  const t = totais(d.funcionarios);
  const geradoEm = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(o.geradoEm);
  const codigoLegivel = o.codigo.match(/.{4}/g)!.join(" ");

  // ---------- Capa
  e.novaPagina();
  e.texto("Ponto.IA · Fechamento mensal de ponto", { tamanho: 10, cor: COR.suave });
  e.pular(70);
  e.texto(competencia, { tamanho: 30, negrito: true });
  e.pular(30);
  e.texto(d.empresa.razaoSocial, { tamanho: 16, negrito: true, maxLargura: e.largura });
  e.pular(20);
  e.texto(`CNPJ ${formatarCnpj(d.empresa.cnpj)}`, { tamanho: 12, cor: COR.suave });
  e.pular(40);
  for (const [r, v] of [
    ["Funcionários no fechamento", String(d.funcionarios.length)],
    ["Gerado em", `${geradoEm} (horário de Brasília)`],
    ["Versão do documento", String(o.versao)],
  ]) {
    e.texto(r, { tamanho: 11, cor: COR.suave });
    e.texto(v, { x: MARGEM + 190, tamanho: 11, negrito: true });
    e.pular(20);
  }
  e.pular(40);
  const topoQuadro = e.y;
  e.pagina.drawRectangle({ x: MARGEM, y: topoQuadro - 170, width: e.largura, height: 180, borderColor: COR.linha, borderWidth: 1, color: COR.fundo });
  await desenharQr(e, o.urlValidacao, MARGEM + e.largura - 160, topoQuadro - 5, 150);
  e.pular(14);
  e.texto("Código de verificação", { x: MARGEM + 16, tamanho: 11, negrito: true });
  e.pular(22);
  e.texto(codigoLegivel, { x: MARGEM + 16, tamanho: 14, negrito: true, cor: COR.destaque });
  e.pular(26);
  e.texto("Para conferir se este PDF é autêntico e se ainda é a", { x: MARGEM + 16, tamanho: 9, cor: COR.suave });
  e.pular(12);
  e.texto("versão em vigor, leia o QR Code ou acesse:", { x: MARGEM + 16, tamanho: 9, cor: COR.suave });
  e.pular(16);
  e.texto(o.urlValidacao, { x: MARGEM + 16, tamanho: 7.5, cor: COR.destaque, maxLargura: e.largura - 200 });
  e.y = topoQuadro - 200;
  e.paragrafo(
    "Gerado a partir das marcações originais do REP-P (Portaria MTP 671/2021). As marcações nunca são alteradas: atestados, abonos, feriados e ajustes ficam registrados à parte, com autor e data. Valores em R$ são estimativas para conferência da contabilidade; confirme com a convenção coletiva antes de lançar na folha.",
    { tamanho: 8.5, cor: COR.suave, entrelinha: 12 },
  );

  // ---------- Resumo geral
  e.novaPagina();
  e.texto("Resumo geral", { tamanho: 18, negrito: true });
  e.pular(16);
  e.texto(`${competencia} · ${d.empresa.razaoSocial}`, { tamanho: 9, cor: COR.suave, maxLargura: e.largura });
  e.pular(22);
  const cartoes: [string, string][] = [
    ["Funcionários", String(d.funcionarios.length)],
    ["Horas previstas", formatarHoras(t.previsto)],
    ["Horas trabalhadas", formatarHoras(t.trabalhado)],
    [`Extras ${d.regras.perc_extra_util}% (dia normal)`, formatarHoras(t.extra)],
    [`Extras ${d.regras.perc_extra_repouso}% (folga/feriado)`, formatarHoras(t.extraRepouso)],
    ["Horas noturnas (reduzidas)", formatarHoras(t.noturno)],
    ["Horas devidas", formatarHoras(t.devido)],
    ["Faltas justificadas / sem justificativa", `${t.faltasJ} / ${t.faltasI}`],
    ["Atrasos", `${t.atrasos} (${formatarHoras(t.atrasoMin)})`],
    ["Banco de horas da empresa (saldo final)", comSinal(t.bancoAtual)],
    ["Horas do banco pagas no mês (vencidas/pagas)", formatarHoras(t.bancoPago)],
    ["Estimativa na folha (extras + noturno + DSR)", t.comValor ? `${reais(t.valorFolha)}${t.comValor < d.funcionarios.length ? " *" : ""}` : "sem salários cadastrados"],
  ];
  const larguraCartao = (e.largura - 10) / 2;
  cartoes.forEach(([rotulo, valor], i) => {
    const col = i % 2;
    if (col === 0 && i > 0) e.pular(46);
    const x = MARGEM + col * (larguraCartao + 10);
    e.pagina.drawRectangle({ x, y: e.y - 30, width: larguraCartao, height: 40, color: COR.fundo });
    e.texto(rotulo, { x: x + 10, tamanho: 8, cor: COR.suave, maxLargura: larguraCartao - 20 });
    e.pular(16);
    e.texto(valor, { x: x + 10, tamanho: 13, negrito: true, maxLargura: larguraCartao - 20 });
    e.pular(-16);
  });
  e.pular(62);
  if (t.comValor && t.comValor < d.funcionarios.length) {
    e.texto(`* ${d.funcionarios.length - t.comValor} funcionário(s) sem salário cadastrado não entram no valor.`, { tamanho: 8, cor: COR.alerta });
    e.pular(16);
  }
  e.texto("Regras usadas", { tamanho: 11, negrito: true });
  e.pular(15);
  for (const r of [
    `Tolerância de ${d.regras.tolerancia_marcacao_min} min por marcação e ${d.regras.tolerancia_dia_min} min por dia (CLT art. 58 §1º; Súmula 366 TST).`,
    `Saldo positivo: ${d.regras.destino_saldo === "pagar" ? "pago como hora extra na folha" : "banco de horas"}${d.regras.destino_saldo === "pagar" ? "" : `, prazo ${d.regras.prazo_banco === "mes" ? "no mês" : d.regras.prazo_banco === "12m" ? "de 12 meses" : "de 6 meses"}`}. Saldo de antes de 16/12/2026 separado (Portaria MTE 2.041/2026).`,
    "Salário-hora pelo divisor da data: 220 até 15/12/2026, 210 até 15/12/2027, 200 depois (EC 141/2026). Adicional noturno 20% (22h-5h, hora de 52min30s).",
  ]) {
    e.paragrafo(`• ${r}`, { tamanho: 8.5, entrelinha: 12 });
    e.pular(2);
  }
  e.pular(12);
  {
    const assinados = d.funcionarios.filter((f) => f.assinatura?.decisao === "concordo").length;
    const contestados = d.funcionarios.filter((f) => f.assinatura?.decisao === "discordo").length;
    const semResposta = d.funcionarios.length - assinados - contestados;
    e.texto("Assinatura dos espelhos (Meu ponto)", { tamanho: 11, negrito: true });
    e.pular(15);
    e.paragrafo(`• ${assinados} assinado(s) eletronicamente · ${contestados} contestado(s) · ${semResposta} sem assinatura eletrônica (assinar no papel).`, { tamanho: 8.5, entrelinha: 12 });
    e.pular(12);
  }
  e.texto("Pendências do mês", { tamanho: 11, negrito: true });
  e.pular(15);
  const pend = [
    ...d.funcionarios.filter((f) => f.incompletos.length).map((f) => `${f.nome}: batida faltando em ${f.incompletos.map((x) => `${x.slice(8, 10)}/${x.slice(5, 7)}`).join(", ")}`),
    ...(d.tratamentosPendentes ? [`${d.tratamentosPendentes} atestado(s)/abono(s) aguardando aprovação (não entraram no cálculo)`] : []),
    ...(d.ajustesPendentes ? [`${d.ajustesPendentes} correção(ões) de batida aguardando aprovação (não entraram no cálculo)`] : []),
    ...(d.semJornadaComBatidas.length ? [`Com batidas, mas sem jornada cadastrada (fora do cálculo): ${d.semJornadaComBatidas.join(", ")}`] : []),
    ...(() => {
      const contestados = d.funcionarios.filter((f) => f.assinatura?.decisao === "discordo");
      return contestados.length ? [`Espelho contestado pelo funcionário: ${contestados.map((f) => f.nome).join(", ")}`] : [];
    })(),
  ];
  for (const p of pend.length ? pend : ["Nenhuma pendência."]) {
    e.paragrafo(`• ${p}`, { tamanho: 8.5, cor: pend.length ? COR.alerta : COR.suave, entrelinha: 12 });
    e.pular(2);
  }

  // ---------- Tabela por funcionário (paisagem)
  e.novaPagina(A4_DEITADO);
  const tituloTabela = () => {
    e.texto(`Resumo por funcionário · ${competencia}`, { tamanho: 14, negrito: true });
    e.pular(22);
  };
  tituloTabela();
  const colunas: Coluna[] = [
    { titulo: "Funcionário", largura: 150 },
    { titulo: "CPF", largura: 72 },
    { titulo: "Previstas", largura: 46, alinhar: "dir" },
    { titulo: "Trabalh.", largura: 46, alinhar: "dir" },
    { titulo: `Ext ${d.regras.perc_extra_util}%`, largura: 44, alinhar: "dir" },
    { titulo: `Ext ${d.regras.perc_extra_repouso}%`, largura: 46, alinhar: "dir" },
    { titulo: "Noturno", largura: 42, alinhar: "dir" },
    { titulo: "Devidas", largura: 44, alinhar: "dir" },
    { titulo: "Faltas J/I", largura: 44, alinhar: "dir" },
    { titulo: "Atrasos", largura: 38, alinhar: "dir" },
    { titulo: "Banco ant.", largura: 48, alinhar: "dir" },
    { titulo: "Mov.", largura: 46, alinhar: "dir" },
    { titulo: "Atual", largura: 50, alinhar: "dir" },
    { titulo: "Folha R$", largura: 45.89, alinhar: "dir" },
  ];
  e.tabela(
    colunas,
    [
      ...d.funcionarios.map((f) => ({
        celulas: [
          f.cargo ? `${f.nome} (${f.cargo})` : f.nome, f.cpf, formatarHoras(f.previstoMin), formatarHoras(f.trabalhadoMin), formatarHoras(f.extraMin),
          formatarHoras(f.extraRepousoMin), formatarHoras(f.noturnoMin), formatarHoras(f.devidoMin), `${f.faltasJustificadas}/${f.faltasInjustificadas}`,
          String(f.atrasos), comSinal(f.bancoAnteriorMin), comSinal(f.bancoMovimentoMin), comSinal(f.bancoAtualMin),
          f.valorFolha === null ? "" : reais(f.valorFolha).replace("R$ ", ""),
        ],
      })),
      {
        negrito: true,
        fundo: true,
        celulas: [
          "Total", "", formatarHoras(t.previsto), formatarHoras(t.trabalhado), formatarHoras(t.extra), formatarHoras(t.extraRepouso), formatarHoras(t.noturno),
          formatarHoras(t.devido), `${t.faltasJ}/${t.faltasI}`, String(t.atrasos), comSinal(t.bancoAnterior), comSinal(t.bancoMov), comSinal(t.bancoAtual),
          t.comValor ? reais(t.valorFolha).replace("R$ ", "") : "",
        ],
      },
    ],
    { tamanhoPagina: A4_DEITADO, aoQuebrar: tituloTabela },
  );

  // ---------- Espelho individual
  for (const f of d.funcionarios) {
    e.novaPagina();
    const cabecalho = () => {
      e.texto(f.nome, { tamanho: 14, negrito: true, maxLargura: e.largura - 120 });
      e.texto(competencia, { x: MARGEM, tamanho: 10, cor: COR.suave, maxLargura: e.largura, alinhar: "dir" });
      e.pular(15);
      e.texto([`CPF ${f.cpf}`, f.cargo, f.filial].filter(Boolean).join(" · "), { tamanho: 9, cor: COR.suave, maxLargura: e.largura });
      e.pular(18);
    };
    cabecalho();
    e.tabela(
      [
        { titulo: "Dia", largura: 52 },
        { titulo: "Entrada", largura: 44, alinhar: "dir" },
        { titulo: "S. almoço", largura: 46, alinhar: "dir" },
        { titulo: "V. almoço", largura: 46, alinhar: "dir" },
        { titulo: "Saída", largura: 44, alinhar: "dir" },
        { titulo: "Trab.", largura: 40, alinhar: "dir" },
        { titulo: "Extra", largura: 38, alinhar: "dir" },
        { titulo: "Devido", largura: 40, alinhar: "dir" },
        { titulo: "  Ocorrência", largura: e.largura - 350, semTraco: true },
      ],
      f.dias.map((l) => ({
        fundo: [0, 6].includes(new Date(`${l.data}T12:00:00Z`).getUTCDay()),
        celulas: [
          diaCurto(l.data), l.entrada, l.saidaAlmoco, l.voltaAlmoco, l.saida,
          l.trabalhadoMin ? formatarHoras(l.trabalhadoMin) : "",
          l.extraMin + l.extraRepousoMin ? formatarHoras(l.extraMin + l.extraRepousoMin) : "",
          l.devidoMin ? formatarHoras(l.devidoMin) : "",
          l.ocorrencia ? `  ${l.ocorrencia}` : "",
        ],
      })),
      { tamanho: 7.5, alturaLinha: 13.5, aoQuebrar: cabecalho },
    );
    if (e.y < MARGEM + 140) e.novaPagina();
    e.pular(8);
    e.paragrafo(
      `Totais: previstas ${formatarHoras(f.previstoMin)} · trabalhadas ${formatarHoras(f.trabalhadoMin)} · extras ${formatarHoras(f.extraMin)} + ${formatarHoras(f.extraRepousoMin)} em folga/feriado · devidas ${formatarHoras(f.devidoMin)} · faltas ${f.faltasJustificadas} just. / ${f.faltasInjustificadas} sem just.`,
      { tamanho: 8.5, negrito: true, entrelinha: 12 },
    );
    e.pular(2);
    if (f.dias.some((l) => /\((I|D)\)/.test(`${l.entrada}${l.saidaAlmoco}${l.voltaAlmoco}${l.saida}`))) {
      e.texto("(I) batida incluída pelo empregador · (D) batida desconsiderada pelo empregador (a marcação original continua no registro).", { tamanho: 7.5, cor: COR.suave, maxLargura: e.largura });
      e.pular(12);
    }
    e.texto(`Banco de horas: anterior ${comSinal(f.bancoAnteriorMin)} · movimento ${comSinal(f.bancoMovimentoMin)} · atual ${comSinal(f.bancoAtualMin)}`, { tamanho: 8.5, maxLargura: e.largura });
    e.pular(18);
    const meio = MARGEM + e.largura / 2;
    const a = f.assinatura;
    if (a) {
      // Assinatura eletrônica feita pelo funcionário no Meu ponto.
      const em = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(a.em));
      e.pagina.drawRectangle({ x: MARGEM, y: e.y - 38, width: e.largura, height: 46, color: COR.fundo });
      e.texto(
        a.decisao === "concordo" ? `Assinado eletronicamente pelo funcionário em ${em} (horário de Brasília).` : `Contestado pelo funcionário em ${em}: "${a.comentario ?? ""}"`,
        { x: MARGEM + 8, tamanho: 8.5, negrito: true, cor: a.decisao === "concordo" ? COR.texto : COR.alerta, maxLargura: e.largura - 16 },
      );
      e.pular(13);
      e.texto(a.decisao === "concordo" ? "Declarou que conferiu as marcações e os totais deste espelho (portal Meu ponto)." : "O RH deve analisar antes de lançar na folha.", { x: MARGEM + 8, tamanho: 7.5, cor: COR.suave, maxLargura: e.largura - 16 });
      e.pular(12);
      e.texto(`Impressão digital do conteúdo assinado (SHA-256): ${a.hash}`, { x: MARGEM + 8, tamanho: 6.5, cor: COR.suave, maxLargura: e.largura - 16 });
      e.pular(36);
    } else {
      e.texto("Declaro que conferi as marcações e os totais deste espelho.", { tamanho: 8, cor: COR.suave });
      e.pular(40);
      e.pagina.drawLine({ start: { x: MARGEM, y: e.y }, end: { x: meio - 20, y: e.y }, thickness: 0.6, color: COR.suave });
    }
    e.pagina.drawLine({ start: { x: meio + 20, y: e.y }, end: { x: MARGEM + e.largura, y: e.y }, thickness: 0.6, color: COR.suave });
    e.pular(11);
    if (!a) e.texto(`${f.nome} (funcionário)`, { tamanho: 8, cor: COR.suave, maxLargura: e.largura / 2 - 20 });
    e.texto(`${d.empresa.razaoSocial} (empregador)`, { x: meio + 20, tamanho: 8, cor: COR.suave, maxLargura: e.largura / 2 - 20 });
  }

  // ---------- Rodapé em todas as páginas
  const paginas = doc.getPages();
  const direita = "Ponto.IA · REP-P · Portaria MTP 671/2021";
  const larguraDireita = e.normal.widthOfTextAtSize(direita, 7);
  paginas.forEach((p, i) => {
    // A página e o código vêm primeiro; o nome da empresa é cortado se não couber.
    const fixo = e.limpar(` · ${competencia} · v${o.versao} · código ${codigoLegivel} · pág. ${i + 1}/${paginas.length}`);
    const espaco = p.getWidth() - MARGEM * 2 - larguraDireita - 16 - e.normal.widthOfTextAtSize(fixo, 7);
    const empresa = e.cortar(e.limpar(d.empresa.razaoSocial), e.normal, 7, Math.max(40, espaco));
    p.drawText(empresa + fixo, { x: MARGEM, y: 20, size: 7, font: e.normal, color: COR.suave });
    p.drawText(direita, { x: p.getWidth() - MARGEM - larguraDireita, y: 20, size: 7, font: e.normal, color: COR.suave });
  });

  return doc.save();
}
