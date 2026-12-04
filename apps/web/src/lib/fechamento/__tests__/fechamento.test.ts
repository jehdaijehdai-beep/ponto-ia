import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { celula, gerarCsvFechamento } from "../csv";
import type { DadosFechamento, FuncionarioFechamento } from "../dados";
import { formatarHoras, gerarPdfFechamento, nomeCompetencia } from "../pdf";

const func = (nome: string, extra = 92): FuncionarioFechamento => ({
  id: nome, nome, cpf: "***.982.247-**", cargo: "Padeiro", filial: "Matriz Centro",
  previstoMin: 9600, trabalhadoMin: 9692, extraMin: extra, extraRepousoMin: 360, noturnoMin: 0, devidoMin: 25,
  faltasJustificadas: 1, faltasInjustificadas: 0, atrasos: 1, atrasoMin: 25, incompletos: ["2026-11-18"],
  bancoAnteriorMin: 130, bancoMovimentoMin: 92, bancoAtualMin: 222, bancoPagoMin: 0, valorFolha: 150.5,
  dias: Array.from({ length: 30 }, (_, i) => {
    const d = `2026-11-${String(i + 1).padStart(2, "0")}`;
    return { data: d, entrada: "08:03", saidaAlmoco: "12:00", voltaAlmoco: "13:01", saida: "17:04", trabalhadoMin: 480, extraMin: 0, extraRepousoMin: 0, devidoMin: 0, ocorrencia: i === 19 ? "Feriado: Dia Nacional de Zumbi e da Consciência Negra" : "" };
  }),
});
const dados: DadosFechamento = {
  empresa: { razaoSocial: "Padaria Aurora Ltda", cnpj: "11222333000181" },
  competencia: "2026-11",
  regras: { atividade: "comercio", tolerancia_marcacao_min: 5, tolerancia_dia_min: 10, destino_saldo: "banco", prazo_banco: "6m", perc_extra_util: 50, perc_extra_repouso: 100, norma_coletiva_8h24: false, regime_compensatorio_cct: false, regra_8h24_stf: false, divisor_convencao: null, inicio_apuracao: "2026-01-01", calculo_dsr: "portaria" },
  funcionarios: [func("João Pereira da Silva"), func("=HYPERLINK(\"x\")")],
  tratamentosPendentes: 1,
  ajustesPendentes: 0,
  semJornadaComBatidas: ["Maria Aparecida Souza"],
};
const opcoes = { codigo: "0123456789abcdef0123456789abcdef", urlValidacao: "https://ponto-ia-eight.vercel.app/fechamento/0123456789abcdef0123456789abcdef", geradoEm: new Date("2026-12-01T09:00:00Z"), versao: 1 };

describe("PDF do fechamento", () => {
  it("gera capa, resumo, tabela e um espelho por funcionário", async () => {
    const bytes = await gerarPdfFechamento(dados, opcoes);
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
    const lido = await PDFDocument.load(bytes);
    expect(lido.getPageCount()).toBe(3 + 2);
    expect(lido.getTitle()).toBe("Fechamento de ponto — Novembro de 2026 — Padaria Aurora Ltda");
    expect(lido.getPage(2).getWidth()).toBeGreaterThan(lido.getPage(2).getHeight()); // tabela em paisagem
  });
  it("é reprodutível: mesmos dados e mesma data geram o mesmo arquivo", async () => {
    const a = Buffer.from(await gerarPdfFechamento(dados, opcoes)).toString("base64");
    const b = Buffer.from(await gerarPdfFechamento(dados, opcoes)).toString("base64");
    expect(a).toBe(b);
  });
  it("não quebra com caracteres fora da fonte padrão (ex.: −, ≈, emoji)", async () => {
    const estranho = { ...dados, funcionarios: [{ ...func("Zé − ≈ 😀 Ñandú"), cargo: "Caixa “chefe”" }] };
    await expect(gerarPdfFechamento(estranho, opcoes)).resolves.toBeInstanceOf(Uint8Array);
  });
  it("espelho assinado ou contestado pelo funcionário (Meu ponto) também gera o PDF", async () => {
    const assinado = {
      ...dados,
      funcionarios: [
        { ...func("Ana Assinou"), assinatura: { decisao: "concordo" as const, comentario: null, em: "2026-12-05T13:00:00Z", hash: "a".repeat(64) } },
        { ...func("Bruno Contestou"), assinatura: { decisao: "discordo" as const, comentario: "Faltou a hora extra do dia 20 “sábado”", em: "2026-12-05T14:00:00Z", hash: "b".repeat(64) } },
      ],
    };
    const bytes = await gerarPdfFechamento(assinado, opcoes);
    expect(bytes.length).toBeGreaterThan(5000);
  });
  it("formatos", () => {
    expect([formatarHoras(92), formatarHoras(-503), formatarHoras(0)]).toEqual(["1h32", "-8h23", "0h00"]);
    expect(nomeCompetencia("2026-12")).toBe("Dezembro de 2026");
  });
});

describe("planilha (CSV)", () => {
  it("Excel em português: BOM, ponto e vírgula e vírgula decimal", () => {
    const csv = gerarCsvFechamento(dados);
    expect(csv.startsWith("﻿Competência;Funcionário;CPF")).toBe(true);
    const joao = csv.split("\r\n")[1].split(";");
    expect(joao.slice(0, 2)).toEqual(["2026-11", "João Pereira da Silva"]);
    expect(joao[7]).toBe("1h32");
    expect(joao[11]).toBe("1,53");
    expect(joao.at(-1)).toBe("150,50");
  });
  it("protege contra fórmula maliciosa no nome (CSV injection)", () => {
    expect(celula('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(celula("-8h23")).toBe("-8h23");
    expect(celula("-cmd")).toBe("'-cmd");
    expect(gerarCsvFechamento(dados)).toContain(`"'=HYPERLINK(""x"")"`);
  });
});
