import { LogIn, LogOut, Undo2, Utensils, type LucideIcon } from "lucide-react";

export type TipoMarcacao = "entrada" | "saida_almoco" | "volta_almoco" | "saida";

// Cores com contraste >= 4.5:1 com texto branco; sempre com ícone + texto.
export const TIPOS: Record<TipoMarcacao, { rotulo: string; cor: string; icone: LucideIcon }> = {
  entrada: { rotulo: "Entrada", cor: "#15803D", icone: LogIn },
  saida_almoco: { rotulo: "Saída almoço", cor: "#C2410C", icone: Utensils },
  volta_almoco: { rotulo: "Volta almoço", cor: "#1D4ED8", icone: Undo2 },
  saida: { rotulo: "Saída", cor: "#B91C1C", icone: LogOut },
};

export const ORDEM_TIPOS: TipoMarcacao[] = ["entrada", "saida_almoco", "volta_almoco", "saida"];

export type Contexto = {
  dispositivo: { id: string; nome: string };
  empresa: { id: string; nome: string };
  filial: { id: string; nome: string; fuso: string };
  marca: { cor: string | null; cor_texto: string | null; logoUrl: string | null };
  config: { permitir_registro_por_nome: boolean; exigir_pin_apos_nome: boolean };
  /** Chave pública (SPKI base64) que tranca o PIN das batidas feitas sem internet. */
  chaveOffline: string | null;
  agora: number;
};

export type Funcionario = { id: string; nome: string };

export type Comprovante = {
  marcacao: { id: string; nsr: number; tipo: TipoMarcacao; data_hora: string; fuso: string; hash: string };
  funcionario: { nome: string };
  empresa: { nome: string };
  filial: { nome: string };
};

export function saudacao(hora: number) {
  if (hora < 12) return "Bom dia";
  if (hora < 18) return "Boa tarde";
  return "Boa noite";
}
