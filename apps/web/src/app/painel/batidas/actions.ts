"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { exigirPainel } from "@/lib/auth/dal";

export type StatusConferencia = "conferida" | "suspeita";

export type FotoBatida = {
  url?: string | null;
  cadastroUrl?: string | null;
  conferencia?: { status: StatusConferencia; comentario: string | null } | null;
  erro?: string;
};

/**
 * Abre a selfie de UMA batida ao lado da foto de cadastro do funcionário (links de 2 min).
 * O banco (RLS) confere a filial; cada visualização é registrada (LGPD).
 */
export async function verFotoBatida(marcacaoId: string): Promise<FotoBatida> {
  const { supabase, empresa, usuarioId } = await exigirPainel();
  if (empresa.perfil === "contador") return { erro: "O perfil Contador não vê as fotos das batidas (LGPD)." };
  const id = z.uuid().safeParse(marcacaoId);
  if (!id.success) return { erro: "Batida inválida." };

  const { data: m } = await supabase
    .from("marcacoes")
    .select("id, foto_path, funcionario_id, funcionarios(foto_cadastro_path), conferencias_foto(status, comentario)")
    .eq("id", id.data)
    .eq("empresa_id", empresa.empresa_id)
    .maybeSingle<{
      id: string;
      foto_path: string | null;
      funcionario_id: string;
      funcionarios: { foto_cadastro_path: string | null } | null;
      conferencias_foto: { status: StatusConferencia; comentario: string | null } | null;
    }>();
  if (!m) return { erro: "Batida não encontrada." };

  const [selfie, cadastro] = await Promise.all([
    m.foto_path ? supabase.storage.from("selfies").createSignedUrl(m.foto_path, 120) : null,
    m.funcionarios?.foto_cadastro_path ? supabase.storage.from("fotos-cadastro").createSignedUrl(m.funcionarios.foto_cadastro_path, 120) : null,
  ]);

  const registros = [
    selfie?.data && { entidade: "marcacoes.foto", entidade_id: m.id },
    cadastro?.data && { entidade: "funcionarios.foto_cadastro", entidade_id: m.funcionario_id },
  ].filter(Boolean) as { entidade: string; entidade_id: string }[];
  if (registros.length) {
    await supabase.from("log_acesso_dados").insert(
      registros.map((r) => ({ ...r, empresa_id: empresa.empresa_id, usuario_id: usuarioId, motivo: "Conferência de batida no painel" })),
    );
  }

  return {
    url: selfie?.data?.signedUrl ?? null,
    cadastroUrl: cadastro?.data?.signedUrl ?? null,
    conferencia: m.conferencias_foto ?? null,
  };
}

const esquemaConferencia = z.object({
  marcacao: z.uuid(),
  status: z.enum(["conferida", "suspeita"]),
  comentario: z.string().trim().max(300).optional(),
});

/** Marca a batida como conferida ou suspeita (não altera a marcação original). */
export async function conferirBatida(marcacao: string, status: StatusConferencia, comentario?: string): Promise<{ erro?: string }> {
  const { supabase } = await exigirPainel();
  const dados = esquemaConferencia.safeParse({ marcacao, status, comentario });
  if (!dados.success) return { erro: "Dados inválidos." };
  const { error } = await supabase.rpc("conferir_batida", {
    p_marcacao: dados.data.marcacao,
    p_status: dados.data.status,
    p_comentario: dados.data.comentario ?? null,
  });
  if (error) return { erro: error.code === "42501" ? "Você não tem permissão para conferir esta batida." : "Não foi possível salvar." };
  revalidatePath("/painel/batidas", "layout");
  return {};
}
