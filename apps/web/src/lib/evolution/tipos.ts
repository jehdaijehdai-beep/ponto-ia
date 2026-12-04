import type { StatusEmpresa } from "@/components/evolution/ui";

/** Números de uso de um cliente (sem dado pessoal). */
export type UsoCliente = {
  funcionarios: number;
  filiais: number;
  tablets: number;
  batidas_30d: number;
  ultima_batida: string | null;
  usuarios: number;
};

export type ClienteLista = {
  id: string;
  razao_social: string;
  nome_fantasia: string | null;
  cnpj: string;
  slug: string | null;
  status: StatusEmpresa;
  teste_ate: string | null;
  plano: string;
  criado_em: string;
  uso: UsoCliente;
  dono: string | null;
};

export type ClienteFicha = Omit<ClienteLista, "dono"> & {
  usuarios: { nome: string; email: string; perfil: string; ativo: boolean; tem_2fa: boolean; ultimo_acesso: string | null }[];
  historico: { acao: string; status: StatusEmpresa; teste_ate: string | null; motivo: string; autor: string | null; criado_em: string }[];
};

export type AlertaEvolution = {
  tipo: "teste_vencido" | "teste_vencendo" | "sem_batidas" | "tablet_sem_sinal" | "sem_dono";
  empresa_id: string;
  nome: string;
  data?: string | null;
  quantidade?: number;
};

export type ResumoEvolution = {
  ativos: number;
  em_teste: number;
  suspensos: number;
  cancelados: number;
  funcionarios: number;
  batidas_hoje: number;
  alertas: AlertaEvolution[];
};

export const nomeCliente = (c: { nome_fantasia: string | null; razao_social: string }) => c.nome_fantasia || c.razao_social;
