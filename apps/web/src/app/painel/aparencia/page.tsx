import type { Metadata } from "next";
import { FormAparencia } from "@/components/aparencia/form-aparencia";
import { Aviso } from "@/components/ui/aviso";
import { ForaDoPlano } from "@/components/painel/fora-do-plano";
import { exigirPerfil, PODE_GERENCIAR } from "@/lib/auth/dal";
import { meuPlano } from "@/lib/plano";
import { obterBranding } from "@/lib/branding";
import { obterOrigem } from "@/lib/origem";

export const metadata: Metadata = { title: "Aparência do login" };

export default async function PaginaAparencia() {
  const { empresa } = await exigirPerfil(PODE_GERENCIAR);
  const plano = await meuPlano(empresa.empresa_id);
  if (plano && !plano.aparencia) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-bold tracking-tight">Aparência do login</h1>
        <ForaDoPlano recurso="A aparência personalizada do login" plano={plano.nome_plano} />
      </div>
    );
  }
  const branding = empresa.slug ? await obterBranding(empresa.slug) : null;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Aparência do login</h1>
        <p className="mt-1 text-muted-foreground">
          Personalize a tela que sua equipe vê ao entrar no painel. As alterações valem na hora.
        </p>
      </div>
      {!branding ? (
        <Aviso tipo="alerta">A tela de login desta empresa ainda não foi configurada. Fale com o suporte do Ponto.IA.</Aviso>
      ) : (
        <FormAparencia
          nome={branding.nome}
          slug={branding.slug}
          corInicial={branding.corPrimaria}
          mensagemInicial={branding.mensagem ?? ""}
          logoUrl={branding.logoUrl}
          fundoUrl={branding.fundoUrl}
          linkLogin={`${await obterOrigem()}/${branding.slug}`}
        />
      )}
    </div>
  );
}
