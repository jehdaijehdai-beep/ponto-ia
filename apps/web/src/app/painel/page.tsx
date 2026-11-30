import { Building, MapPin, Tablet, Users } from "lucide-react";
import type { Metadata } from "next";
import { exigirPainel } from "@/lib/auth/dal";

export const metadata: Metadata = { title: "Visão geral" };

export default async function PaginaPainel() {
  const { supabase, empresa } = await exigirPainel();

  // Consulta passa pelo RLS: o banco só devolve filiais que este usuário pode ver.
  const { data: filiais } = await supabase
    .from("filiais")
    .select("id, nome, fuso, ativo")
    .eq("empresa_id", empresa.empresa_id)
    .order("nome");

  const cartoes = [
    { titulo: "Filiais", valor: String(filiais?.length ?? 0), icone: Building, nota: "visíveis para o seu perfil" },
    { titulo: "Funcionários", valor: "—", icone: Users, nota: "disponível na Etapa 1" },
    { titulo: "Tablets", valor: "—", icone: Tablet, nota: "disponível na Etapa 1" },
  ];

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Visão geral</h1>
        <p className="mt-1 text-muted-foreground">{empresa.nome_exibicao}</p>
      </div>

      <section aria-label="Indicadores" className="grid gap-4 sm:grid-cols-3">
        {cartoes.map(({ titulo, valor, icone: Icone, nota }) => (
          <div key={titulo} className="rounded-xl border border-border bg-card p-5">
            <div className="flex items-center justify-between text-sm font-medium text-muted-foreground">
              {titulo}
              <Icone className="size-5" aria-hidden="true" />
            </div>
            <p className="mt-3 text-3xl font-bold tabular-nums">{valor}</p>
            <p className="mt-1 text-xs text-muted-foreground">{nota}</p>
          </div>
        ))}
      </section>

      <section aria-labelledby="titulo-filiais" className="rounded-xl border border-border bg-card">
        <h2 id="titulo-filiais" className="border-b border-border px-5 py-4 font-semibold">
          Filiais
        </h2>
        {filiais && filiais.length > 0 ? (
          <ul className="divide-y divide-border">
            {filiais.map((f) => (
              <li key={f.id} className="flex items-center gap-3 px-5 py-3">
                <MapPin className="size-4 text-muted-foreground" aria-hidden="true" />
                <span className="flex-1 font-medium">{f.nome}</span>
                <span className="text-sm text-muted-foreground">{f.fuso}</span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    f.ativo ? "bg-green-50 text-green-800" : "bg-muted text-muted-foreground"
                  }`}
                >
                  {f.ativo ? "Ativa" : "Inativa"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-8 text-center text-sm text-muted-foreground">Nenhuma filial cadastrada.</p>
        )}
      </section>
    </div>
  );
}
