/**
 * Planilha (CSV) do fechamento: mesmos totais da tabela do PDF, uma linha por funcionário.
 * Formato do Excel em português: separador ";", vírgula decimal e BOM UTF-8 (acentos certos).
 */
import type { DadosFechamento } from "./dados";
import { formatarHoras } from "./pdf";

const decimal = (min: number) => (min / 60).toFixed(2).replace(".", ",");

/** Protege contra fórmulas maliciosas ao abrir no Excel (CSV injection) e escapa aspas. */
export function celula(v: string | number): string {
  let s = String(v);
  if (/^[=+@\t\r]/.test(s) || /^-[^0-9]/.test(s)) s = `'${s}`;
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function gerarCsvFechamento(d: DadosFechamento): string {
  const cab = [
    "Competência", "Funcionário", "CPF", "Cargo", "Filial",
    "Previstas (h:mm)", "Trabalhadas (h:mm)", `Extras ${d.regras.perc_extra_util}% (h:mm)`, `Extras ${d.regras.perc_extra_repouso}% (h:mm)`, "Noturnas (h:mm)", "Devidas (h:mm)",
    `Extras ${d.regras.perc_extra_util}% (decimal)`, `Extras ${d.regras.perc_extra_repouso}% (decimal)`, "Noturnas (decimal)", "Devidas (decimal)",
    "Faltas justificadas", "Faltas sem justificativa", "Atrasos (qtd)", "Atrasos (h:mm)",
    "Banco anterior (h:mm)", "Banco movimento (h:mm)", "Banco atual (h:mm)", "Banco pago no mês (h:mm)", "Estimativa folha (R$)",
  ];
  const linhas = d.funcionarios.map((f) => [
    d.competencia, f.nome, f.cpf, f.cargo, f.filial,
    formatarHoras(f.previstoMin), formatarHoras(f.trabalhadoMin), formatarHoras(f.extraMin), formatarHoras(f.extraRepousoMin), formatarHoras(f.noturnoMin), formatarHoras(f.devidoMin),
    decimal(f.extraMin), decimal(f.extraRepousoMin), decimal(f.noturnoMin), decimal(f.devidoMin),
    f.faltasJustificadas, f.faltasInjustificadas, f.atrasos, formatarHoras(f.atrasoMin),
    formatarHoras(f.bancoAnteriorMin), formatarHoras(f.bancoMovimentoMin), formatarHoras(f.bancoAtualMin), formatarHoras(f.bancoPagoMin),
    f.valorFolha === null ? "" : f.valorFolha.toFixed(2).replace(".", ","),
  ]);
  return "﻿" + [cab, ...linhas].map((l) => l.map(celula).join(";")).join("\r\n") + "\r\n";
}
