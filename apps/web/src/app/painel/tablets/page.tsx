import { ShieldAlert, Tablet, WifiOff } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";
import { FormCodigoTablet } from "@/components/tablets/form-codigo";
import { exigirPerfil, OPERAM, PODE_GERENCIAR } from "@/lib/auth/dal";
import { obterOrigem } from "@/lib/origem";
import { revogarTablet } from "./actions";

export const metadata: Metadata = { title: "Tablets" };

const formato = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
const OFFLINE_MS = 10 * 60_000;
const MOTIVO_RECUSA: Record<string, string> = {
  pin_incorreto: "PIN errado",
  fora_do_prazo: "chegou depois de 7 dias (regra antiga)",
  hora_invalida: "hora inválida (relógio do tablet)",
  funcionario_invalido: "funcionário não encontrado",
};
const TIPO: Record<string, string> = { entrada: "Entrada", saida_almoco: "Saída almoço", volta_almoco: "Volta almoço", saida: "Saída" };

export default async function PaginaTablets() {
  const { supabase, empresa } = await exigirPerfil(OPERAM);
  const podeGerenciar = PODE_GERENCIAR.includes(empresa.perfil);

  // eslint-disable-next-line react-hooks/purity -- página dinâmica: "agora" é lido a cada requisição
  const agora = Date.now();
  const [{ data: tablets }, { data: filiais }, { data: recusas }] = await Promise.all([
    supabase
      .from("dispositivos")
      .select("id, nome, filial_id, ultimo_heartbeat, ativo, criado_em")
      .eq("empresa_id", empresa.empresa_id)
      .order("ativo", { ascending: false })
      .order("criado_em", { ascending: false }),
    supabase.from("filiais").select("id, nome").eq("empresa_id", empresa.empresa_id).eq("ativo", true).order("nome"),
    supabase
      .from("quiosque_offline_recusas")
      .select("id, dispositivo_id, funcionario_id, tipo, data_hora, motivo, criado_em")
      .eq("empresa_id", empresa.empresa_id)
      .gte("criado_em", new Date(agora - 30 * 86_400_000).toISOString())
      .order("criado_em", { ascending: false })
      .limit(50)
      .returns<{ id: string; dispositivo_id: string; funcionario_id: string | null; tipo: string; data_hora: string; motivo: string; criado_em: string }[]>(),
  ]);
  const nomeTablet = new Map((tablets ?? []).map((t) => [t.id, t.nome]));
  const idsRecusa = [...new Set((recusas ?? []).map((r) => r.funcionario_id).filter((x): x is string => !!x))];
  const { data: nomesRecusa } = idsRecusa.length
    ? await supabase.from("funcionarios").select("id, nome").eq("empresa_id", empresa.empresa_id).in("id", idsRecusa)
    : { data: [] as { id: string; nome: string }[] };
  const nomeFunc = new Map((nomesRecusa ?? []).map((f) => [f.id, f.nome]));
  const nomeFilial = new Map((filiais ?? []).map((f) => [f.id, f.nome]));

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
                        <WifiOff className="size-3" aria-hidden="true" />
                        {t.ultimo_heartbeat && agora - new Date(t.ultimo_heartbeat).getTime() >= 24 * 3_600_000 ? "Sem sinal há mais de 24 h" : "Sem sinal"}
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
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <WifiOff className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          Sem internet, o tablet continua registrando (nome + PIN + selfie), sem limite, e envia sozinho quando a conexão volta, com a hora certa. Com mais de 24 h sem internet, o tablet e o painel avisam: os comprovantes têm prazo de 48 h.
        </p>

        {(recusas ?? []).length > 0 && (
          <section id="recusadas" aria-labelledby="titulo-recusadas" className="scroll-mt-20 rounded-xl border border-orange-200 bg-card">
            <h2 id="titulo-recusadas" className="flex items-center gap-2 border-b border-border px-5 py-3 font-semibold">
              <ShieldAlert className="size-5 text-orange-800" aria-hidden="true" /> Batidas sem internet recusadas (últimos 30 dias)
            </h2>
            <p className="px-5 pt-3 text-sm text-muted-foreground">
              Não foram gravadas. Confira com o funcionário e, se ele bateu mesmo, inclua a batida pela pasta dele (Batidas → corrigir).
            </p>
            <ul className="divide-y divide-border">
              {(recusas ?? []).map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm">
                  <span className="min-w-0 flex-1">
                    {r.funcionario_id ? (
                      <Link href={`/painel/batidas/funcionario/${r.funcionario_id}`} className="font-medium hover:underline">
                        {nomeFunc.get(r.funcionario_id) ?? "Funcionário"}
                      </Link>
                    ) : (
                      <span className="font-medium">Funcionário não identificado</span>
                    )}
                    <span className="block text-xs text-muted-foreground">
                      {TIPO[r.tipo] ?? r.tipo} às {formato.format(new Date(r.data_hora))} · {nomeTablet.get(r.dispositivo_id) ?? "tablet"}
                    </span>
                  </span>
                  <span className="rounded-full bg-orange-50 px-2 py-0.5 text-xs font-semibold text-orange-900">{MOTIVO_RECUSA[r.motivo] ?? r.motivo}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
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
