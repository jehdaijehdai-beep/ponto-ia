import { MessageCircle } from "lucide-react";
import type { Metadata } from "next";
import { FormUazapi } from "@/components/evolution/planos";
import { EVO } from "@/components/evolution/ui";
import { exigirEvolution } from "@/lib/auth/dal";

export const metadata: Metadata = { title: "Configurações" };

export default async function PaginaConfiguracoes() {
  const { supabase } = await exigirEvolution();
  const { data } = await supabase.rpc("evolution_uazapi_situacao");
  const s = (data ?? { servidor: null, tem_token: false }) as { servidor: string | null; tem_token: boolean };
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Configurações</h1>
        <p className={EVO.suave}>Ajustes da plataforma que valem para todos os clientes.</p>
      </div>
      <section aria-labelledby="t-uazapi" className={`${EVO.cartao} p-5`}>
        <h2 id="t-uazapi" className="mb-1 flex items-center gap-2 text-lg font-semibold">
          <MessageCircle className="size-5 text-[#9aa8a0]" aria-hidden="true" /> WhatsApp (UAZAPI)
        </h2>
        <p className={`mb-4 text-sm ${EVO.suave}`}>
          A Evolution cria o WhatsApp de cada cliente neste servidor; o cliente só lê o QR Code. O token fica guardado no cofre do banco e nunca aparece de
          novo na tela.
          {s.tem_token ? " Situação: configurado." : " Situação: ainda não configurado."}
        </p>
        <FormUazapi servidor={s.servidor} temToken={s.tem_token} />
      </section>
    </div>
  );
}
