import type { Metadata } from "next";
import { AtivarNotificacoes } from "@/components/notificacoes/ativar";
import { PreferenciasNotificacao } from "@/components/notificacoes/preferencias";
import { Aviso } from "@/components/ui/aviso";
import { exigirPerfil, OPERAM } from "@/lib/auth/dal";
import { publicEnv } from "@/lib/env";
import { pushConfigurado } from "@/lib/push";

export const metadata: Metadata = { title: "Notificações" };

export default async function PaginaNotificacoes() {
  const { supabase, empresa } = await exigirPerfil(OPERAM);
  const [{ data: aparelhos }, { data: prefs }] = await Promise.all([
    supabase
      .from("inscricoes_push")
      .select("id, descricao, endpoint, criado_em, ultimo_envio_em")
      .eq("empresa_id", empresa.empresa_id)
      .order("criado_em", { ascending: false }),
    supabase
      .from("preferencias_notificacao")
      .select("batidas, alertas_extra, ocultar_nome, silencio_inicio, silencio_fim, whatsapp_numero, whatsapp_alertas, whatsapp_batidas")
      .eq("empresa_id", empresa.empresa_id)
      .maybeSingle(),
  ]);

  const hhmm = (t: string | null | undefined) => (t ? t.slice(0, 5) : null);

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Notificações</h1>
        <p className="mt-1 text-muted-foreground">
          Receba no celular um aviso a cada batida de ponto da sua equipe{empresa.perfil === "gestor" ? " (só das filiais que você acompanha)" : ""}.
        </p>
      </div>

      {!pushConfigurado() ? (
        <Aviso tipo="alerta">As notificações ainda não foram configuradas no servidor. Fale com o suporte do Ponto.IA.</Aviso>
      ) : (
        <>
          <section aria-labelledby="t-aparelhos" className="rounded-xl border border-border bg-card p-5">
            <h2 id="t-aparelhos" className="mb-1 text-lg font-semibold">
              Seus aparelhos
            </h2>
            <p className="mb-4 text-sm text-muted-foreground">Abra esta tela no celular (ou computador) onde quer receber os avisos e toque em ativar.</p>
            <AtivarNotificacoes chavePublica={publicEnv.NEXT_PUBLIC_VAPID_PUBLIC_KEY} aparelhos={aparelhos ?? []} />
          </section>
          <section aria-labelledby="t-prefs" className="rounded-xl border border-border bg-card p-5">
            <h2 id="t-prefs" className="mb-4 text-lg font-semibold">
              Preferências
            </h2>
            <PreferenciasNotificacao
              inicial={{
                batidas: prefs?.batidas ?? true,
                alertas_extra: prefs?.alertas_extra ?? true,
                whatsapp_numero: prefs?.whatsapp_numero ?? null,
                whatsapp_alertas: prefs?.whatsapp_alertas ?? true,
                whatsapp_batidas: prefs?.whatsapp_batidas ?? false,
                ocultar_nome: prefs?.ocultar_nome ?? false,
                silencio_inicio: hhmm(prefs?.silencio_inicio),
                silencio_fim: hhmm(prefs?.silencio_fim),
              }}
            />
          </section>
        </>
      )}
    </div>
  );
}
