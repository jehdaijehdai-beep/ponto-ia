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
  consulta_ate?: string | null;
  plano: string;
  nome_plano?: string;
  criado_em: string;
  uso: UsoCliente;
  dono: string | null;
};

/** Plano do catálogo (limite null = sem limite). */
export type PlanoCatalogo = {
  id: string;
  nome: string;
  limite_funcionarios: number | null;
  limite_filiais: number | null;
  limite_tablets: number | null;
  whatsapp: boolean;
  aparencia: boolean;
  biometria: boolean;
  ativo: boolean;
  clientes: number;
};

/** Plano efetivo do cliente: o do plano com os ajustes da Evolution. */
export type RecursosCliente = {
  plano: string;
  nome_plano: string;
  limite_funcionarios: number | null;
  limite_filiais: number | null;
  limite_tablets: number | null;
  whatsapp: boolean;
  aparencia: boolean;
  biometria: boolean;
  ajustes: Partial<{ limite_funcionarios: number; limite_filiais: number; limite_tablets: number; whatsapp: boolean; aparencia: boolean; biometria: boolean }>;
};

export type ClienteFicha = Omit<ClienteLista, "dono"> & {
  recursos: RecursosCliente;
  cancelada_em: string | null;
  guardar_ate: string | null;
  /** Por que não pode ser excluído (null = pode). */
  exclusao: string | null;
  whatsapp: { status: "desconectado" | "conectando" | "conectado"; conectado_numero: boolean; atualizado_em: string } | null;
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
