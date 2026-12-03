import { Tablet, WifiOff } from "lucide-react";
import type { Metadata } from "next";
import { FormCodigoTablet } from "@/components/tablets/form-codigo";
import { exigirPerfil, OPERAM, PODE_GERENCIAR } from "@/lib/auth/dal";
import { obterOrigem } from "@/lib/origem";
import { revogarTablet } from "./actions";

export const metadata: Metadata = { title: "Tablets" };

const formato = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
const OFFLINE_MS = 10 * 60_000;

export default async function PaginaTablets() {
  const { supabase, empresa } = await exigirPerfil(OPERAM);
  const podeGerenciar = PODE_GERENCIAR.includes(empresa.perfil);

  const [{ data: tablets }, { data: filiais }] = await Promise.all([
    supabase
      .from("dispositivos")
      .select("id, nome, filial_id, ultimo_heartbeat, ativo, criado_em")
      .eq("empresa_id", empresa.empresa_id)
      .order("ativo", { ascending: false })
      .order("criado_em", { ascending: false }),
    supabase.from("filiais").select("id, nome").eq("empresa_id", empresa.empresa_id).eq("ativo", true).order("nome"),
  ]);
  const nomeFilial = new Map((filiais ?? []).map((f) => [f.id, f.nome]));
  // eslint-disable-next-line react-hooks/purity -- página dinâmica: "agora" é lido a cada requisição
  const agora = Date.now();

  return (
    <div className={`grid gap-8 [&>*]:min-w-0 ${podeGerenciar ? "lg:grid-cols-[minmax(0,1fr)_380px]" : ""}`}>
      <section aria-labelledby="titulo-tablets" className="flex flex-col gap-4">
        <div>
          <h1 id="titulo-tablets" className="text-2xl font-bold tracking-tight">
            Tablets
          </h1>
          <p className="mt-1 text-muted-foreground">Aparelhos conectados para registrar o ponto.</p>
        </div>
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {(tablets ?? []).map((t) => {
            const online = t.ativo && t.ultimo_heartbeat && agora - new Date(t.ultimo_heartbeat).getTime() < OFFLINE_MS;
            return (
              <li key={t.id} className={`flex flex-wrap items-center gap-4 px-5 py-4 ${t.ativo ? "" : "opacity-60"}`}>
                <Tablet className="size-6 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-semibold">
                    {t.nome}
                    {!t.ativo ? (
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold">Revogado</span>
                    ) : online ? (
                      <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs font-semibold text-green-800">● Online</span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2 py-0.5 text-xs font-semibold text-orange-900">
                        <WifiOff className="size-3" aria-hidden="true" /> Sem sinal
                      </span>
                    )}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {nomeFilial.get(t.filial_id) ?? "—"}
                    {t.ultimo_heartbeat && ` · último sinal ${formato.format(new Date(t.ultimo_heartbeat))}`}
                  </p>
                </div>
                {podeGerenciar && t.ativo && (
                  <form action={revogarTablet}>
                    <input type="hidden" name="dispositivo" value={t.id} />
                    <button
                      type="submit"
                      className="min-h-11 cursor-pointer rounded-lg border border-border px-4 text-sm font-semibold text-destructive hover:bg-red-50"
                    >
                      Revogar
                    </button>
                  </form>
                )}
              </li>
            );
          })}
          {(tablets ?? []).length === 0 && (
            <li className="px-5 py-10 text-center text-sm text-muted-foreground">Nenhum tablet conectado ainda.</li>
          )}
        </ul>
      </section>

      {podeGerenciar && (
        <aside aria-labelledby="titulo-conectar" className="h-fit rounded-xl border border-border bg-card p-5">
          <h2 id="titulo-conectar" className="mb-4 text-lg font-semibold">
            Conectar tablet
          </h2>
          <FormCodigoTablet filiais={filiais ?? []} enderecoQuiosque={`${await obterOrigem()}/quiosque`} />
        </aside>
      )}
    </div>
  );
}
