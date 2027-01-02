import "server-only";
import { cache } from "react";
import { criarClienteServidor } from "@/lib/supabase/server";

/** Plano do cliente: limites, módulos liberados e uso atual (o banco aplica os limites de verdade). */
export type MeuPlano = {
  plano: string;
  nome_plano: string;
  limite_funcionarios: number | null;
  limite_filiais: number | null;
  limite_tablets: number | null;
  whatsapp: boolean;
  aparencia: boolean;
  /** Biometria facial (conferência do rosto no tablet). */
  biometria: boolean;
  funcionarios: number;
  filiais: number;
  tablets: number;
};

export const meuPlano = cache(async (empresaId: string): Promise<MeuPlano | null> => {
  const supabase = await criarClienteServidor();
  const { data } = await supabase.rpc("meu_plano", { p_empresa: empresaId });
  return (data as MeuPlano | null) ?? null;
});
