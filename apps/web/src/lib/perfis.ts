// Textos dos perfis de acesso (compartilhado entre servidor e navegador).
export type PerfilUsuario = "dono" | "admin" | "rh" | "gestor";

export const DESCRICAO_PERFIL: Record<PerfilUsuario, { rotulo: string; descricao: string }> = {
  dono: { rotulo: "Dono", descricao: "Acesso total, inclusive a outros donos. 2FA obrigatório." },
  admin: { rotulo: "Administrador", descricao: "Acesso total à empresa, exceto alterar donos. 2FA obrigatório." },
  rh: { rotulo: "RH", descricao: "Funcionários, espelho e ajustes das filiais escolhidas. 2FA obrigatório." },
  gestor: { rotulo: "Gestor", descricao: "Acompanha a equipe das filiais escolhidas." },
};
