import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { criarClienteServidor } from "@/lib/supabase/server";

/**
 * Data Access Layer de autenticação.
 * Toda página/ação protegida passa por aqui. O banco (RLS) é a segunda barreira:
 * mesmo que algo escape daqui, o Postgres não entrega dados sem vínculo + 2FA.
 */

export const COOKIE_EMPRESA = "pia_empresa";

import type { PerfilUsuario } from "@/lib/perfis";
export type { PerfilUsuario };

export type EmpresaDoUsuario = {
  empresa_id: string;
  nome_exibicao: string;
  slug: string | null;
  perfil: PerfilUsuario;
  exige_2fa: boolean;
  /**
   * "suspensa": a Evolution suspendeu a conta; "cancelada": contrato encerrado, só consulta até `consulta_ate`.
   * Nos dois casos ficam só o aviso, os fechamentos e os arquivos da fiscalização.
   */
  status: "ativa" | "suspensa" | "cancelada";
  consulta_ate: string | null;
};

export const obterSessao = cache(async () => {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) return null;
  return {
    supabase,
    usuarioId: claims.sub as string,
    email: (claims.email as string | undefined) ?? "",
    aal: (claims.aal as string | undefined) ?? "aal1",
    sessaoId: (claims.session_id as string | undefined) ?? null,
    /** Conta do portal do funcionário ("Meu ponto"): nunca entra no painel. */
    portal: (claims.app_metadata as { tipo?: unknown } | undefined)?.tipo === "funcionario",
  };
});

export type Sessao = NonNullable<Awaited<ReturnType<typeof obterSessao>>>;

export async function exigirUsuario(): Promise<Sessao> {
  const sessao = await obterSessao();
  if (!sessao) redirect("/login");
  return sessao;
}

export const minhasEmpresas = cache(async (): Promise<EmpresaDoUsuario[]> => {
  const sessao = await obterSessao();
  if (!sessao) return [];
  const { data, error } = await sessao.supabase.rpc("minhas_empresas");
  if (error || !data) return [];
  return data as EmpresaDoUsuario[];
});

/**
 * Decide o próximo passo depois do login (ou ao entrar numa rota protegida).
 *  1. Já tem fator 2FA e a sessão ainda é AAL1 -> verificar código.
 *  2. Algum vínculo exige 2FA e não há fator -> cadastrar 2FA.
 *  3. Mais de uma empresa e nenhuma escolhida -> escolher empresa.
 *  4. Painel.
 */
export async function destinoAposLogin(): Promise<string> {
  const sessao = await exigirUsuario();
  if (sessao.portal) return "/meu-ponto";
  // listFactors consulta o servidor de autenticação (não confia só no cookie).
  const { data: fatores } = await sessao.supabase.auth.mfa.listFactors();
  const temFator = (fatores?.totp?.length ?? 0) > 0;
  if (temFator && sessao.aal !== "aal2") return "/login/2fa";

  // Equipe Evolution: 2FA sempre obrigatório e entrada no painel da plataforma.
  if (await souEquipeEvolution()) return sessao.aal === "aal2" ? "/evolution" : "/login/2fa";

  const empresas = await minhasEmpresas();
  if (empresas.some((e) => e.exige_2fa) && sessao.aal !== "aal2") return "/login/2fa";
  if (empresas.length === 0) return "/sem-acesso";
  if (empresas.length > 1) return "/escolher-empresa";
  return "/painel";
}

type OpcoesPainel = {
  /**
   * Conta suspensa pela Evolution: por padrão manda para o aviso. Só as telas que continuam liberadas
   * (aviso, fechamentos, arquivos da fiscalização, sessões) passam `permitirSuspensa: true`.
   */
  permitirSuspensa?: boolean;
};

/** Garante usuário + empresa ativa + 2FA quando o perfil exige. */
export async function exigirPainel(opcoes: OpcoesPainel = {}) {
  const sessao = await exigirUsuario();
  if (sessao.portal) redirect("/meu-ponto");
  const empresas = await minhasEmpresas();
  if (empresas.length === 0) redirect("/sem-acesso");

  const escolhida = (await cookies()).get(COOKIE_EMPRESA)?.value;
  const empresa =
    empresas.find((e) => e.empresa_id === escolhida) ?? (empresas.length === 1 ? empresas[0] : undefined);
  if (!empresa) redirect("/escolher-empresa");

  if (empresa.exige_2fa && sessao.aal !== "aal2") redirect("/login/2fa");

  if (empresa.status !== "ativa" && !opcoes.permitirSuspensa) redirect("/painel/conta-suspensa");

  return { ...sessao, empresa, empresas };
}


export const PODE_GERENCIAR: PerfilUsuario[] = ["dono", "admin"];
/** Quem opera o ponto no dia a dia (todos menos o contador, que só consulta). */
export const OPERAM: PerfilUsuario[] = ["dono", "admin", "rh", "gestor"];
/** Quem vê relatórios com valores e fechamentos. */
export const VEEM_RELATORIOS: PerfilUsuario[] = ["dono", "admin", "rh", "contador"];

/** Exige um dos perfis na empresa ativa (com 2FA, já garantido por exigirPainel). */
export async function exigirPerfil(perfis: PerfilUsuario[], opcoes: OpcoesPainel = {}) {
  const ctx = await exigirPainel(opcoes);
  if (!perfis.includes(ctx.empresa.perfil)) redirect("/painel");
  return ctx;
}

/** É da equipe Evolution (dona da plataforma)? Não exige 2FA: serve para encaminhar. */
export const souEquipeEvolution = cache(async (): Promise<boolean> => {
  const sessao = await obterSessao();
  if (!sessao || sessao.portal) return false;
  const { data } = await sessao.supabase.rpc("sou_equipe_evolution");
  return data === true;
});

/** Painel Evolution: só a equipe, sempre com 2FA. Para os outros, a área nem existe (404). */
export async function exigirEvolution() {
  const sessao = await exigirUsuario();
  if (!(await souEquipeEvolution())) notFound();
  if (sessao.aal !== "aal2") redirect("/login/2fa");
  return sessao;
}
