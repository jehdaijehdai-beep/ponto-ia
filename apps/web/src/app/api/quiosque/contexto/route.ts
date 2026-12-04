import type { NextRequest } from "next/server";
import { publicEnv } from "@/lib/env";
import { chavePublicaOffline } from "@/lib/quiosque/chave-offline";
import { contextoDoToken, erro, json, obterToken } from "@/lib/quiosque/servidor";

/** Dados do tablet (empresa, filial, marca) + hora do servidor. Também serve de heartbeat. */
export async function GET(req: NextRequest) {
  const contexto = await contextoDoToken(obterToken(req));
  if (!contexto) return erro("Tablet não conectado.", 401, "nao_pareado");

  const logo = contexto.marca.logo_path;
  const logoUrl =
    logo && !logo.includes("..")
      ? `${publicEnv.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/branding/${logo.split("/").map(encodeURIComponent).join("/")}`
      : null;

  // chaveOffline: tranca o PIN das batidas feitas sem internet (só o servidor abre).
  return json({ ...contexto, marca: { ...contexto.marca, logoUrl }, chaveOffline: await chavePublicaOffline(), agora: Date.now() });
}
