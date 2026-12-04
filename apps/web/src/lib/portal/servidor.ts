import "server-only";
import { redirect } from "next/navigation";
import { obterSessao } from "@/lib/auth/dal";
import type { MeuPonto } from "./resumo";

/** E-mail interno da conta (o mesmo de private.portal_email no banco; nunca recebe mensagem). */
export const emailDoPortal = (funcionarioId: string) => `f-${funcionarioId}@funcionario.ponto-ia.invalid`;

export type ResultadoPortal = { ok: true; dados: MeuPonto } | { ok: false; motivo: "sem_acesso" };

/**
 * Exige um funcionário logado e devolve os dados dele no período.
 * A função meu_ponto() do banco só entrega os dados do próprio funcionário e recusa
 * conta bloqueada, funcionário inativo ou empresa suspensa.
 */
export async function carregarMeuPonto(de: string, ate: string): Promise<ResultadoPortal> {
  const sessao = await obterSessao();
  if (!sessao) redirect("/meu-ponto/entrar");
  const { data, error } = await sessao.supabase.rpc("meu_ponto", { p_de: de, p_ate: ate });
  if (error || !data) {
    if (!sessao.portal) redirect("/painel");
    return { ok: false, motivo: "sem_acesso" };
  }
  return { ok: true, dados: data as MeuPonto };
}
