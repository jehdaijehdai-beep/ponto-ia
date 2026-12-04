"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, Download, Search } from "lucide-react";
import { useMemo, useState } from "react";

export type ColunaTabela = {
  id: string;
  titulo: string;
  /** Alinhar à direita (números). */
  numero?: boolean;
  /** Classes extras do cabeçalho/célula (ex.: esconder no celular). */
  classe?: string;
  ordenavel?: boolean;
};

export type LinhaTabela = {
  chave: string;
  /** Texto usado na busca (nome, cargo, filial…). */
  busca: string;
  /** Valor de cada coluna para ordenar e exportar (minutos, reais, texto). */
  valores: Record<string, string | number>;
  /** Conteúdo de cada coluna já pronto (links, cores), na ordem das colunas. */
  celulas: React.ReactNode[];
};

const semAcento = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** "2h30" na planilha vira "2:30" (o Excel entende como horas). */
function paraPlanilha(v: string | number, formato?: "minutos") {
  if (typeof v === "number" && formato === "minutos") {
    const m = Math.abs(Math.round(v));
    return `${v < 0 ? "-" : ""}${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
  }
  if (typeof v === "number") return String(v).replace(".", ",");
  return v;
}

/**
 * Tabela padrão do painel: busca, ordenação por coluna e "Baixar planilha" (CSV com ; e acentos, abre no Excel).
 * Os dados vêm prontos do servidor (o RLS já filtrou); aqui só ordena, filtra e exporta o que está na tela.
 */
export function TabelaDados({
  colunas,
  linhas,
  legenda,
  arquivo,
  formatos = {},
  rodape,
  vazio = "Nada para mostrar.",
}: {
  colunas: ColunaTabela[];
  linhas: LinhaTabela[];
  legenda: string;
  arquivo: string;
  /** Colunas em minutos (exportadas como h:mm). */
  formatos?: Record<string, "minutos">;
  rodape?: React.ReactNode;
  vazio?: string;
}) {
  const [busca, setBusca] = useState("");
  const [ordem, setOrdem] = useState<{ col: string; asc: boolean } | null>(null);

  const visiveis = useMemo(() => {
    const termo = semAcento(busca.trim());
    const filtradas = termo ? linhas.filter((l) => semAcento(l.busca).includes(termo)) : linhas;
    if (!ordem) return filtradas;
    return [...filtradas].sort((a, b) => {
      const x = a.valores[ordem.col];
      const y = b.valores[ordem.col];
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x ?? "").localeCompare(String(y ?? ""), "pt-BR");
      return ordem.asc ? c : -c;
    });
  }, [linhas, busca, ordem]);

  function baixar() {
    const esc = (s: string) => (/[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    const csv = [
      colunas.map((c) => esc(c.titulo)).join(";"),
      ...visiveis.map((l) => colunas.map((c) => esc(paraPlanilha(l.valores[c.id] ?? "", formatos[c.id]))).join(";")),
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${arquivo}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="relative w-full max-w-xs">
          <span className="sr-only">Buscar na tabela</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar funcionário, cargo, filial…"
            className="min-h-11 w-full rounded-lg border border-border bg-card pr-3 pl-9 text-sm"
          />
        </label>
        <button
          type="button"
          onClick={baixar}
          disabled={!visiveis.length}
          className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Download className="size-4" aria-hidden="true" /> Baixar planilha
        </button>
      </div>
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{legenda}</caption>
          <thead className="border-b border-border bg-muted/50">
            <tr>
              {colunas.map((c, i) => {
                const ativa = ordem?.col === c.id;
                const Seta = ativa ? (ordem!.asc ? ArrowUp : ArrowDown) : ArrowUpDown;
                return (
                  <th
                    key={c.id}
                    scope="col"
                    aria-sort={ativa ? (ordem!.asc ? "ascending" : "descending") : undefined}
                    className={`py-2 font-medium text-muted-foreground ${i === 0 ? "px-3 sm:px-4" : "px-2"} ${c.numero ? "text-right" : ""} ${c.classe ?? ""}`}
                  >
                    {c.ordenavel === false ? (
                      c.titulo
                    ) : (
                      <button
                        type="button"
                        onClick={() => setOrdem(ativa ? { col: c.id, asc: !ordem!.asc } : { col: c.id, asc: !c.numero })}
                        className={`inline-flex min-h-9 cursor-pointer items-center gap-1 rounded hover:text-foreground ${c.numero ? "flex-row-reverse" : ""}`}
                      >
                        {c.titulo}
                        <Seta className={`size-3.5 ${ativa ? "text-foreground" : "opacity-50"}`} aria-hidden="true" />
                      </button>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {visiveis.map((l) => (
              <tr key={l.chave} className="align-top">
                {l.celulas.map((cel, i) => {
                  const c = colunas[i];
                  const Tag = i === 0 ? "th" : "td";
                  return (
                    <Tag key={c.id} scope={i === 0 ? "row" : undefined} className={`py-2.5 ${i === 0 ? "px-3 text-left font-normal sm:px-4" : "px-2"} ${c.numero ? "text-right tabular-nums" : ""} ${c.classe ?? ""}`}>
                      {cel}
                    </Tag>
                  );
                })}
              </tr>
            ))}
            {!visiveis.length && (
              <tr>
                <td colSpan={colunas.length} className="px-4 py-8 text-center text-muted-foreground">
                  {busca ? "Ninguém encontrado com essa busca." : vazio}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {rodape}
    </div>
  );
}
