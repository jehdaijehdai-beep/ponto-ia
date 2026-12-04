import { CalendarX2, Pencil, UserX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FormCadastroFuncionario } from "@/components/funcionarios/forms";
import { exigirPerfil, OPERAM } from "@/lib/auth/dal";

export const metadata: Metadata = { title: "Funcionários" };

export default async function PaginaFuncionarios() {
  const { supabase, empresa } = await exigirPerfil(OPERAM);
  const podeCadastrar = ["dono", "admin", "rh"].includes(empresa.perfil);

  const [{ data: funcionarios }, { data: filiais }, { data: jornadas }] = await Promise.all([
    supabase
      .from("funcionarios")
      .select("id, nome, cpf_mascarado, cargo, departamento, filial_id, ativo, pin_definido_em")
      .eq("empresa_id", empresa.empresa_id)
      .order("ativo", { ascending: false })
      .order("nome"),
    supabase.from("filiais").select("id, nome").eq("empresa_id", empresa.empresa_id).eq("ativo", true).order("nome"),
    supabase.from("jornadas_funcionario").select("funcionario_id").eq("empresa_id", empresa.empresa_id),
  ]);
  const comJornada = new Set((jornadas ?? []).map((j) => j.funcionario_id as string));
  const SemJornada = ({ id }: { id: string }) =>
    podeCadastrar ? (
      <Link href={`/painel/funcionarios/${id}?aba=jornada`} className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2 py-0.5 font-sans text-xs font-semibold text-orange-900 hover:underline">
        <CalendarX2 className="size-3" aria-hidden="true" /> Sem jornada
      </Link>
    ) : (
      <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2 py-0.5 font-sans text-xs font-semibold text-orange-900">
        <CalendarX2 className="size-3" aria-hidden="true" /> Sem jornada
      </span>
    );
  const nomeFilial = new Map((filiais ?? []).map((f) => [f.id, f.nome]));

  return (
    <div className={`grid gap-8 [&>*]:min-w-0 ${podeCadastrar ? "lg:grid-cols-[minmax(0,1fr)_400px]" : ""}`}>
      <section aria-labelledby="titulo-func" className="flex flex-col gap-4">
        <div>
          <h1 id="titulo-func" className="text-2xl font-bold tracking-tight">
            Funcionários
          </h1>
          <p className="mt-1 text-muted-foreground">
            {funcionarios?.length ?? 0} cadastrado(s) nas filiais que você acompanha.
            {(() => {
              const sem = (funcionarios ?? []).filter((f) => f.ativo && !comJornada.has(f.id)).length;
              return sem ? <span className="text-orange-900"> {sem} sem jornada: eles ficam fora do cálculo de horas até ter os horários cadastrados.</span> : null;
            })()}
          </p>
        </div>
        {/* Celular: cartões */}
        <ul className="flex flex-col gap-3 md:hidden">
          {(funcionarios ?? []).map((f) => (
            <li key={f.id} className={`flex items-center gap-3 rounded-xl border border-border bg-card p-4 ${f.ativo ? "" : "opacity-60"}`}>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{f.nome}</p>
                <p className="text-sm text-muted-foreground">
                  {[f.cargo, nomeFilial.get(f.filial_id)].filter(Boolean).join(" · ")}
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground">
                  {f.cpf_mascarado}
                  {f.ativo && !comJornada.has(f.id) && <SemJornada id={f.id} />}
                  {!f.ativo && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 font-sans font-semibold">
                      <UserX className="size-3" aria-hidden="true" /> Desligado
                    </span>
                  )}
                </p>
              </div>
              {podeCadastrar && (
                <Link
                  href={`/painel/funcionarios/${f.id}`}
                  className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted"
                  aria-label={`Editar ${f.nome}`}
                >
                  <Pencil className="size-4" aria-hidden="true" /> Editar
                </Link>
              )}
            </li>
          ))}
          {(funcionarios ?? []).length === 0 && (
            <li className="rounded-xl border border-border bg-card px-4 py-10 text-center text-muted-foreground">Nenhum funcionário cadastrado ainda.</li>
          )}
        </ul>
        {/* Computador: tabela */}
        <div className="hidden overflow-x-auto rounded-xl border border-border bg-card md:block">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-muted/50 text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">Nome</th>
                <th scope="col" className="px-4 py-3 font-medium">CPF</th>
                <th scope="col" className="px-4 py-3 font-medium">Cargo</th>
                <th scope="col" className="px-4 py-3 font-medium">Filial</th>
                {podeCadastrar && <th scope="col" className="px-4 py-3"><span className="sr-only">Ações</span></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(funcionarios ?? []).map((f) => (
                <tr key={f.id} className={f.ativo ? "" : "opacity-60"}>
                  <td className="px-4 py-3 font-semibold">
                    {f.nome}
                    {f.ativo && !comJornada.has(f.id) && (
                      <span className="ml-2">
                        <SemJornada id={f.id} />
                      </span>
                    )}
                    {!f.ativo && (
                      <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-semibold">
                        <UserX className="size-3" aria-hidden="true" /> Desligado
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{f.cpf_mascarado}</td>
                  <td className="px-4 py-3">{f.cargo ?? "—"}</td>
                  <td className="px-4 py-3">{nomeFilial.get(f.filial_id) ?? "—"}</td>
                  {podeCadastrar && (
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/painel/funcionarios/${f.id}`}
                        className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 font-medium hover:bg-muted"
                      >
                        <Pencil className="size-4" aria-hidden="true" /> Editar
                      </Link>
                    </td>
                  )}
                </tr>
              ))}
              {(funcionarios ?? []).length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-muted-foreground">
                    Nenhum funcionário cadastrado ainda.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {podeCadastrar && (
        <aside aria-labelledby="titulo-novo" className="h-fit rounded-xl border border-border bg-card p-5">
          <h2 id="titulo-novo" className="mb-4 text-lg font-semibold">
            Novo funcionário
          </h2>
          <FormCadastroFuncionario filiais={filiais ?? []} />
        </aside>
      )}
    </div>
  );
}
