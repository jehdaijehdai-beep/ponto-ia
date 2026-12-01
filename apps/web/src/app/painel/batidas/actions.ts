"use server";

import { z } from "zod";
import { exigirPainel } from "@/lib/auth/dal";

export type FotoBatida = { url?: string; erro?: string };

/**
 * Gera o link da selfie de UMA batida, só quando alguém clica para ver.
 * O banco (RLS) confere se o usuário acessa a filial; cada visualização é registrada (LGPD).
 */
export async function verFotoBatida(marcacaoId: string): Promise<FotoBatida> {
  const { supabase, empresa, usuarioId } = await exigirPainel();
  const id = z.uuid().safeParse(marcacaoId);
  if (!id.success) return { erro: "Batida inválida." };

  const { data: m } = await supabase
    .from("marcacoes")
    .select("id, foto_path, empresa_id")
    .eq("id", id.data)
    .eq("empresa_id", empresa.empresa_id)
    .maybeSingle();
  if (!m) return { erro: "Batida não encontrada." };
  if (!m.foto_path) return { erro: "Esta batida não tem foto." };

  const { data, error } = await supabase.storage.from("selfies").createSignedUrl(m.foto_path, 120);
  if (error || !data) return { erro: "Não foi possível abrir a foto." };

  await supabase.from("log_acesso_dados").insert({
    empresa_id: empresa.empresa_id,
    usuario_id: usuarioId,
    entidade: "marcacoes.foto",
    entidade_id: m.id,
    motivo: "Conferência de batida no painel",
  });
  return { url: data.signedUrl };
}
