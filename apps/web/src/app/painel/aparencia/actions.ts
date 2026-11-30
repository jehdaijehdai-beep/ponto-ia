"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { exigirPerfil, PODE_GERENCIAR } from "@/lib/auth/dal";
import { HEX_COR } from "@/lib/cor";
import { validarImagem } from "@/lib/imagem";

export type EstadoAparencia = { erro?: string; sucesso?: string };

const esquema = z.object({
  cor: z.string().regex(HEX_COR, "Cor inválida."),
  mensagem: z.string().trim().max(160, "A mensagem pode ter até 160 caracteres."),
});

export async function salvarAparencia(_anterior: EstadoAparencia, formData: FormData): Promise<EstadoAparencia> {
  const { supabase, empresa } = await exigirPerfil(PODE_GERENCIAR);
  const empresaId = empresa.empresa_id;

  const dados = esquema.safeParse({ cor: formData.get("cor"), mensagem: formData.get("mensagem") ?? "" });
  if (!dados.success) return { erro: dados.error.issues[0]?.message ?? "Dados inválidos." };

  const [logo, fundo] = await Promise.all([validarImagem(formData.get("logo")), validarImagem(formData.get("fundo"))]);
  if (!logo.ok) return { erro: `Logo: ${logo.erro}` };
  if (!fundo.ok) return { erro: `Imagem de fundo: ${fundo.erro}` };

  const { data: atual } = await supabase
    .from("empresa_branding")
    .select("logo_path, imagem_fundo_path")
    .eq("empresa_id", empresaId)
    .single();
  if (!atual) return { erro: "Não foi possível carregar a aparência atual." };

  const alteracoes: Record<string, string | null> = {
    cor_primaria: dados.data.cor.toUpperCase(),
    mensagem_login: dados.data.mensagem || null,
  };
  const enviados: string[] = [];
  const paraApagar: string[] = [];

  // Upload com a sessão do usuário: a política do Storage confere empresa + perfil + 2FA.
  for (const [campo, imagem, prefixo, remover] of [
    ["logo_path", logo, "logo", formData.get("remover_logo") === "sim"],
    ["imagem_fundo_path", fundo, "fundo", formData.get("remover_fundo") === "sim"],
  ] as const) {
    const anterior = atual[campo];
    if ("bytes" in imagem) {
      const caminho = `${empresaId}/${prefixo}-${randomUUID()}.${imagem.tipo.ext}`;
      const { error } = await supabase.storage.from("branding").upload(caminho, imagem.bytes, {
        contentType: imagem.tipo.contentType,
        cacheControl: "31536000",
        upsert: false,
      });
      if (error) {
        if (enviados.length) await supabase.storage.from("branding").remove(enviados);
        return { erro: "Não foi possível enviar a imagem. Tente novamente." };
      }
      enviados.push(caminho);
      alteracoes[campo] = caminho;
      if (anterior) paraApagar.push(anterior);
    } else if (remover) {
      alteracoes[campo] = null;
      if (anterior) paraApagar.push(anterior);
    }
  }

  const { error } = await supabase.from("empresa_branding").update(alteracoes).eq("empresa_id", empresaId);
  if (error) {
    if (enviados.length) await supabase.storage.from("branding").remove(enviados);
    return { erro: "Não foi possível salvar. Tente novamente." };
  }

  // Só apaga os arquivos antigos depois de salvar com sucesso (e só os da própria empresa).
  const antigos = paraApagar.filter((p) => p.startsWith(`${empresaId}/`));
  if (antigos.length) await supabase.storage.from("branding").remove(antigos);

  revalidatePath("/painel/aparencia");
  return { sucesso: "Aparência salva. A tela de login já está atualizada." };
}
