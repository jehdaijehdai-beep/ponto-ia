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

export type EspelhoMes = { competencia: string; fechado_em: string; decisao: "concordo" | "discordo" | null; comentario: string | null; assinado_em: string | null };

/** Meses fechados (últimos 12) com espelho do funcionário e a assinatura válida. */
export async function carregarEspelhos(): Promise<EspelhoMes[]> {
  const sessao = await obterSessao();
  if (!sessao) return [];
  const { data } = await sessao.supabase.rpc("meus_espelhos");
  return (data ?? []) as EspelhoMes[];
}

export type MeuAtestado = {
  id: string; tipo: "atestado" | "declaracao" | "abono" | "licenca"; data_inicio: string; data_fim: string; dia_inteiro: boolean; minutos: number | null;
  status: "pendente" | "aprovado" | "recusado" | "cancelado"; comentario_decisao: string | null; criado_em: string;
};

export async function carregarAtestados(): Promise<MeuAtestado[]> {
  const sessao = await obterSessao();
  if (!sessao) return [];
  const { data } = await sessao.supabase.rpc("meus_atestados");
  return (data ?? []) as MeuAtestado[];
}

export type MeuAjuste = {
  id: string; tipo: "incluir" | "desconsiderar"; dia: string; data_hora: string | null; fuso: string | null;
  tipo_marcacao: "entrada" | "saida_almoco" | "volta_almoco" | "saida" | null; marcacao_nsr: number | null; marcacao_data_hora: string | null;
  motivo: string; origem: "painel" | "funcionario"; status: "pendente" | "aprovado" | "recusado" | "cancelado"; comentario_decisao: string | null; criado_em: string;
};

/** Correções de batida do próprio funcionário no período (pedidas por ele ou lançadas pelo RH). */
export async function carregarAjustes(de: string, ate: string): Promise<MeuAjuste[]> {
  const sessao = await obterSessao();
  if (!sessao) return [];
  const { data } = await sessao.supabase.rpc("meus_ajustes", { p_de: de, p_ate: ate });
  return (data ?? []) as MeuAjuste[];
}

/** A batida pelo celular está liberada para o funcionário logado (o RH liga no cadastro). */
export async function batidaCelularLiberada(): Promise<boolean> {
  const sessao = await obterSessao();
  if (!sessao?.portal) return false;
  const { data } = await sessao.supabase.rpc("portal_batida_contexto");
  return (data as { liberada?: boolean } | null)?.liberada === true;
}
