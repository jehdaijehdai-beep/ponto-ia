/**
 * AFD — Arquivo Fonte de Dados do REP-P (Portaria MTP 671/2021, anexo, leiaute "004").
 * Registros gerados: 1 (cabeçalho), 7 (marcação REP-P), 9 (trailer) e a linha da assinatura digital
 * (a assinatura em si vai num arquivo .p7s destacado, padrão CAdES, com certificado ICP-Brasil).
 * O hash de cada tipo 7 vem pronto do banco (calculado quando a batida foi gravada).
 */
import { createHash } from "node:crypto";
import { ASSINATURA_P7S, campoA, campoN, crc16Kermit, FIM_DE_LINHA } from "./comum";

export type MarcacaoAfd = {
  nsr: number;
  /** "AAAA-MM-ddThh:mm:00-0300" */
  dh: string;
  cpf: string;
  dhGravacao: string;
  coletor: string;
  offline: boolean;
  hash: string;
};

export type DadosAfd = {
  empresa: { razaoSocial: string; cnpj: string };
  /** Número de registro do programa no INPI (17 dígitos). */
  inpi: string;
  /** CNPJ (14) ou CPF (11) do desenvolvedor do REP-P. */
  documentoDesenvolvedor: string;
  inicio: string;
  fim: string;
  geradoEm: string;
  marcacoes: MarcacaoAfd[];
};

const comCrc = (registro: string) => registro + crc16Kermit(registro);
const tipoDocumento = (doc: string) => (doc.replace(/\D/g, "").length === 11 ? "2" : "1");

export function registroCabecalho(d: DadosAfd): string {
  return comCrc(
    "000000000" +
      "1" +
      tipoDocumento(d.empresa.cnpj) +
      campoA(d.empresa.cnpj.replace(/\D/g, ""), 14) +
      campoN("", 14) +
      campoA(d.empresa.razaoSocial, 150) +
      campoN(d.inpi || "0", 17) +
      d.inicio +
      d.fim +
      d.geradoEm +
      "004" +
      tipoDocumento(d.documentoDesenvolvedor) +
      campoA(d.documentoDesenvolvedor.replace(/\D/g, ""), 14) +
      campoA("", 30),
  );
}

export function registroMarcacao(m: MarcacaoAfd): string {
  return campoN(m.nsr, 9) + "7" + m.dh + campoN(m.cpf, 12) + m.dhGravacao + m.coletor + (m.offline ? "1" : "0") + m.hash;
}

/** Recalcula o hash do anexo (mesma conta do banco) — usado para conferir a cadeia antes de entregar. */
export function hashTipo7(m: Omit<MarcacaoAfd, "hash">, anterior: string | null): string {
  const base = campoN(m.nsr, 9) + "7" + m.dh + campoN(m.cpf, 12) + m.dhGravacao + m.coletor + (m.offline ? "1" : "0") + (anterior ?? "");
  return createHash("sha256").update(base, "latin1").digest("hex");
}

/**
 * Confere os hashes do arquivo: cada registro precisa bater com os próprios campos e, quando o NSR anterior
 * também está no arquivo, com o hash dele. Devolve o NSR do primeiro problema (ou null se está íntegro).
 */
export function conferirCadeia(marcacoes: MarcacaoAfd[]): number | null {
  let anterior: MarcacaoAfd | null = null;
  for (const m of marcacoes) {
    const temAnterior = anterior !== null && anterior.nsr === m.nsr - 1;
    const esperadoComAnterior = hashTipo7(m, temAnterior ? anterior!.hash : null);
    // Primeiro do arquivo (ou depois de um salto): o anterior não está aqui, então só confere o formato.
    const ok = temAnterior || m.nsr === 1 ? esperadoComAnterior === m.hash : /^[0-9a-f]{64}$/.test(m.hash);
    if (!ok) return m.nsr;
    anterior = m;
  }
  return null;
}

export function registroTrailer(qtdTipo7: number): string {
  // Quantidades dos tipos 2, 3, 4, 5, 6 e 7, nessa ordem.
  return "999999999" + campoN(0, 9) + campoN(0, 9) + campoN(0, 9) + campoN(0, 9) + campoN(0, 9) + campoN(qtdTipo7, 9) + "9";
}

export function gerarAfd(d: DadosAfd): string {
  const ordenadas = [...d.marcacoes].sort((a, b) => a.nsr - b.nsr);
  const linhas = [registroCabecalho(d), ...ordenadas.map(registroMarcacao), registroTrailer(ordenadas.length), ASSINATURA_P7S];
  return linhas.join(FIM_DE_LINHA) + FIM_DE_LINHA;
}

/** Nome do arquivo: "AFD" + nº INPI + CNPJ do empregador + "REP_P". */
export const nomeArquivoAfd = (inpi: string, cnpj: string) => `AFD${campoN(inpi || "0", 17)}${cnpj.replace(/\D/g, "")}REP_P.txt`;
