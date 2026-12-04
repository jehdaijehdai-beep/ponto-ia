import { Monitor, ShieldCheck, Smartphone } from "lucide-react";
import type { Metadata } from "next";
import { Aviso } from "@/components/ui/aviso";
import { exigirPainel } from "@/lib/auth/dal";
import { encerrarOutrasSessoes, encerrarSessao } from "./actions";

export const metadata: Metadata = { title: "Minhas sessões" };

type SessaoLinha = {
  id: string;
  criado_em: string;
  ultimo_uso_em: string;
  user_agent: string | null;
  ip: string | null;
  aal: string | null;
  atual: boolean;
};

const formatoData = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});

function descreverDispositivo(ua: string | null): { nome: string; movel: boolean } {
  if (!ua) return { nome: "Dispositivo desconhecido", movel: false };
  const movel = /Android|iPhone|iPad|Mobile/i.test(ua);
  const navegador = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Navegador";
  const sistema = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return { nome: [navegador, sistema].filter(Boolean).join(" · "), movel };
}

export default async function PaginaSessoes() {
  const { supabase } = await exigirPainel({ permitirSuspensa: true });
  const { data, error } = await supabase.rpc("minhas_sessoes");
  const sessoes = (data ?? []) as SessaoLinha[];

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Minhas sessões</h1>
        <p className="mt-1 text-muted-foreground">
          Aparelhos com acesso à sua conta. Encerre qualquer sessão que você não reconheça.
        </p>
      </div>

      {error && <Aviso tipo="erro">Não foi possível carregar as sessões.</Aviso>}

      <ul className="divide-y divide-border rounded-xl border border-border bg-card">
        {sessoes.map((s) => {
          const { nome, movel } = descreverDispositivo(s.user_agent);
          const Icone = movel ? Smartphone : Monitor;
          return (
            <li key={s.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
              <Icone className="size-6 text-muted-foreground" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 font-semibold">
                  {nome}
                  {s.atual && (
                    <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs font-semibold text-green-800">
                      Esta sessão
                    </span>
                  )}
                </p>
                <p className="text-sm text-muted-foreground">
                  IP {s.ip ?? "—"} · último uso {formatoData.format(new Date(s.ultimo_uso_em))}
                  {s.aal === "aal2" && (
                    <span className="ml-2 inline-flex items-center gap-1">
                      <ShieldCheck className="size-3.5" aria-hidden="true" /> 2FA
                    </span>
                  )}
                </p>
              </div>
              <form action={encerrarSessao}>
                <input type="hidden" name="sessao_id" value={s.id} />
                <button
                  type="submit"
                  className="min-h-11 cursor-pointer rounded-lg border border-border px-4 text-sm font-semibold text-destructive hover:bg-red-50"
                >
                  Encerrar
                </button>
              </form>
            </li>
          );
        })}
      </ul>

      {sessoes.length > 1 && (
        <form action={encerrarOutrasSessoes}>
          <button
            type="submit"
            className="min-h-11 cursor-pointer rounded-lg bg-destructive px-4 text-sm font-semibold text-white hover:brightness-110"
          >
            Encerrar todas as outras sessões
          </button>
        </form>
      )}
    </div>
  );
}
