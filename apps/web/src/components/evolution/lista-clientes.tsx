"use client";

import { ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { EVO, formatarCnpj, SeloSituacao } from "@/components/evolution/ui";
import { nomeCliente, type ClienteLista } from "@/lib/evolution/tipos";

const FILTROS = [
  { id: "todos", rotulo: "Todos" },
  { id: "liberados", rotulo: "Liberados" },
  { id: "teste", rotulo: "Em teste" },
  { id: "suspensos", rotulo: "Suspensos" },
  { id: "cancelados", rotulo: "Cancelados" },
] as const;
type Filtro = (typeof FILTROS)[number]["id"];

const passa = (c: ClienteLista, f: Filtro) =>
  f === "todos" ||
  (f === "liberados" && c.status === "ativa" && !c.teste_ate) ||
  (f === "teste" && c.status === "ativa" && !!c.teste_ate) ||
  (f === "suspensos" && c.status === "suspensa") ||
  (f === "cancelados" && c.status === "cancelada");

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function ListaClientes({ clientes }: { clientes: ClienteLista[] }) {
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const visiveis = useMemo(() => {
    const termo = semAcento(busca.trim());
    const digitos = busca.replace(/\D/g, "");
    return clientes.filter(
      (c) =>
        passa(c, filtro) &&
        (!termo || semAcento(`${c.razao_social} ${c.nome_fantasia ?? ""} ${c.slug ?? ""}`).includes(termo) || (digitos.length >= 3 && c.cnpj.includes(digitos))),
    );
  }, [clientes, busca, filtro]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="relative flex-1">
          <span className="sr-only">Buscar cliente por nome ou CNPJ</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#9aa8a0]" aria-hidden="true" />
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nome ou CNPJ" className={`${EVO.campo} pl-9`} />
        </label>
        <div role="group" aria-label="Filtrar por situação" className="flex flex-wrap gap-1">
          {FILTROS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filtro === f.id}
              onClick={() => setFiltro(f.id)}
              className={`min-h-11 cursor-pointer rounded-lg px-3 text-sm font-medium ${
                filtro === f.id ? "bg-[#afc326]/15 text-[#d4e36b]" : "text-[#c9d6cd] hover:bg-white/5"
              }`}
            >
              {f.rotulo}
            </button>
          ))}
        </div>
      </div>

      {visiveis.length === 0 ? (
        <p className={`${EVO.cartao} px-4 py-8 text-center ${EVO.suave}`}>{clientes.length ? "Nenhum cliente encontrado com esse filtro." : "Nenhum cliente cadastrado ainda."}</p>
      ) : (
        <ul className={`${EVO.cartao} divide-y divide-white/10`}>
          {visiveis.map((c) => (
            <li key={c.id}>
              <Link href={`/evolution/clientes/${c.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-white/5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{nomeCliente(c)}</span>
                    <SeloSituacao status={c.status} testeAte={c.teste_ate} />
                    <span className="rounded bg-white/5 px-2 py-0.5 text-xs">{c.nome_plano ?? c.plano}</span>
                  </div>
                  <p className={`mt-0.5 truncate text-sm ${EVO.suave}`}>
                    CNPJ {formatarCnpj(c.cnpj)} · {c.uso.funcionarios} funcionário(s) · {c.uso.tablets} tablet(s) · {c.uso.batidas_30d} batida(s) em 30 dias
                    {c.dono ? ` · dono: ${c.dono}` : " · sem dono"}
                  </p>
                </div>
                <ChevronRight className="size-5 shrink-0 text-[#9aa8a0]" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
