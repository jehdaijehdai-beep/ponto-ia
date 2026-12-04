import "server-only";
import { serverEnv } from "@/lib/env.server";

/** Quem pode gerar os arquivos da fiscalização (o banco confere de novo, com 2FA). */
export const EXPORTAM_FISCAL = ["dono", "admin", "rh", "contador"] as const;

/** Identificação do REP-P (do programa Ponto.IA) usada no AFD e no AEJ. */
export function identificacaoRep() {
  const inpi = serverEnv.REP_INPI_REGISTRO.replace(/\D/g, "").slice(0, 17);
  const doc = serverEnv.REP_DESENVOLVEDOR_DOCUMENTO.replace(/\D/g, "");
  const documento = doc.length === 11 || doc.length === 14 ? doc : "";
  const pendencias: string[] = [];
  if (!inpi) pendencias.push("O número de registro do programa no INPI ainda não foi informado (o campo sai com zeros).");
  if (!documento) pendencias.push("O CNPJ do desenvolvedor do programa ainda não foi informado.");
  return {
    inpi,
    documento,
    nome: serverEnv.REP_DESENVOLVEDOR_NOME.trim() || "Ponto.IA",
    email: serverEnv.REP_DESENVOLVEDOR_EMAIL.trim(),
    versao: "1.0",
    pendencias,
  };
}
