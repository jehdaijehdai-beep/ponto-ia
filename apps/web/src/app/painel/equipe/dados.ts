import "server-only";
import type { PerfilUsuario, Sessao } from "@/lib/auth/dal";

export type Membro = {
  usuario_id: string;
  nome: string;
  email: string;
  perfil: PerfilUsuario;
  filiais_permitidas: string[] | null;
  ativo: boolean;
  convite_pendente: boolean;
  ultimo_acesso_em: string | null;
  criado_em: string;
};

export async function carregarEquipe(supabase: Sessao["supabase"], empresaId: string) {
  const [{ data: membros, error }, { data: filiais }] = await Promise.all([
    supabase.rpc("membros_empresa", { p_empresa: empresaId }),
    supabase.from("filiais").select("id, nome").eq("empresa_id", empresaId).eq("ativo", true).order("nome"),
  ]);
  return {
    membros: (membros ?? []) as Membro[],
    filiais: (filiais ?? []) as { id: string; nome: string }[],
    erro: !!error,
  };
}
