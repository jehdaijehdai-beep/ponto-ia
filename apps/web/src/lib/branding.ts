import "server-only";
import { cookies, headers } from "next/headers";
import { publicEnv } from "@/lib/env";
import { criarClienteServidor } from "@/lib/supabase/server";
import { slugValido } from "@/lib/tenant";

export type Branding = {
  slug: string;
  nome: string;
  logoUrl: string | null;
  fundoUrl: string | null;
  corPrimaria: string;
  corTextoPrimaria: string;
  mensagem: string | null;
};

const HEX = /^#[0-9A-F]{6}$/i;

function urlPublica(caminho: string | null): string | null {
  if (!caminho || caminho.includes("..") || caminho.startsWith("/")) return null;
  const partes = caminho.split("/").map(encodeURIComponent).join("/");
  return `${publicEnv.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/branding/${partes}`;
}

/** Cookie (não sensível) que mantém a marca da empresa durante 2FA/escolha de empresa. */
export const COOKIE_MARCA = "pia_marca";

/** Slug da empresa: subdomínio (definido pelo proxy) > parâmetro > cookie de marca. */
export async function resolverSlug(slugParam?: string | null): Promise<string | null> {
  const h = await headers();
  const doHost = h.get("x-empresa-slug");
  const doCookie = (await cookies()).get(COOKIE_MARCA)?.value;
  const candidato = (doHost || slugParam || doCookie || "").toLowerCase();
  return slugValido(candidato) ? candidato : null;
}

/**
 * Aparência do login da empresa. Retorna null para slug inexistente/inativo —
 * a tela mostra o login neutro, sem revelar se a empresa existe.
 */
export async function obterBranding(slug: string | null): Promise<Branding | null> {
  if (!slug) return null;
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("branding_publico", { p_slug: slug }).maybeSingle<{
    slug: string;
    nome_exibicao: string;
    logo_path: string | null;
    imagem_fundo_path: string | null;
    cor_primaria: string;
    cor_texto_primaria: string;
    mensagem_login: string | null;
  }>();
  if (error || !data) return null;

  return {
    slug: data.slug,
    nome: data.nome_exibicao,
    logoUrl: urlPublica(data.logo_path),
    fundoUrl: urlPublica(data.imagem_fundo_path),
    corPrimaria: HEX.test(data.cor_primaria) ? data.cor_primaria : "#2563EB",
    corTextoPrimaria: HEX.test(data.cor_texto_primaria) ? data.cor_texto_primaria : "#FFFFFF",
    mensagem: data.mensagem_login,
  };
}
