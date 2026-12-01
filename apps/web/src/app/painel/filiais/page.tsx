import { Building2, MapPin, Pencil, Tablet, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FormFilial } from "@/components/filiais/form-filial";
import { exigirPainel, PODE_GERENCIAR } from "@/lib/auth/dal";
import { enderecoResumido, rotuloFuso, type Endereco } from "@/lib/filiais";

export const metadata: Metadata = { title: "Filiais" };

function formatarCnpj(c: string) {
  return c.length === 14 ? `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}` : c;
}

export default async function PaginaFiliais() {
  const { supabase, empresa } = await exigirPainel();
  const podeGerenciar = PODE_GERENCIAR.includes(empresa.perfil);

  const [{ data: filiais }, { data: funcionarios }, { data: tablets }] = await Promise.all([
    supabase
      .from("filiais")
      .select("id, nome, cnpj, fuso, endereco, ativo")
      .eq("empresa_id", empresa.empresa_id)
      .order("ativo", { ascending: false })
      .order("nome"),
    supabase.from("funcionarios").select("filial_id").eq("empresa_id", empresa.empresa_id).eq("ativo", true),
    supabase.from("dispositivos").select("filial_id").eq("empresa_id", empresa.empresa_id).eq("ativo", true),
  ]);
  const contar = (lista: { filial_id: string }[] | null, id: string) => (lista ?? []).filter((x) => x.filial_id === id).length;

  return (
    <div className={`grid gap-8 [&>*]:min-w-0 ${podeGerenciar ? "lg:grid-cols-[minmax(0,1fr)_440px]" : ""}`}>
      <section aria-labelledby="titulo-filiais" className="flex flex-col gap-4">
        <div>
          <h1 id="titulo-filiais" className="text-2xl font-bold tracking-tight">
            Filiais
          </h1>
          <p className="mt-1 text-muted-foreground">Locais onde os funcionários trabalham e os tablets ficam instalados.</p>
        </div>
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {(filiais ?? []).map((f) => (
            <li key={f.id} className={`flex flex-wrap items-center gap-4 px-5 py-4 ${f.ativo ? "" : "opacity-60"}`}>
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-primary">
                <Building2 className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  {f.nome}
                  {!f.ativo && <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold">Desativada</span>}
                </p>
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                  {enderecoResumido(f.endereco as Endereco) && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="size-3.5" aria-hidden="true" /> {enderecoResumido(f.endereco as Endereco)}
                    </span>
                  )}
                  <span>{rotuloFuso(f.fuso)}</span>
                  {f.cnpj && <span className="font-mono text-xs">CNPJ {formatarCnpj(f.cnpj)}</span>}
                </p>
                <p className="mt-1 flex gap-4 text-sm">
                  <span className="inline-flex items-center gap-1">
                    <Users className="size-3.5" aria-hidden="true" /> {contar(funcionarios, f.id)} funcionário(s)
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Tablet className="size-3.5" aria-hidden="true" /> {contar(tablets, f.id)} tablet(s)
                  </span>
                </p>
              </div>
              {podeGerenciar && (
                <Link
                  href={`/painel/filiais/${f.id}`}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted"
                >
                  <Pencil className="size-4" aria-hidden="true" /> Editar
                </Link>
              )}
            </li>
          ))}
          {(filiais ?? []).length === 0 && <li className="px-5 py-10 text-center text-sm text-muted-foreground">Nenhuma filial cadastrada.</li>}
        </ul>
      </section>

      {podeGerenciar && (
        <aside aria-labelledby="titulo-nova-filial" className="h-fit rounded-xl border border-border bg-card p-5">
          <h2 id="titulo-nova-filial" className="mb-4 text-lg font-semibold">
            Nova filial
          </h2>
          <FormFilial />
        </aside>
      )}
    </div>
  );
}
