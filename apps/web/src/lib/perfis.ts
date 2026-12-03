// Textos dos perfis de acesso (compartilhado entre servidor e navegador).
export type PerfilUsuario = "dono" | "admin" | "rh" | "gestor" | "contador";

export const DESCRICAO_PERFIL: Record<PerfilUsuario, { rotulo: string; descricao: string }> = {
  dono: { rotulo: "Dono", descricao: "Acesso total, inclusive a outros donos. 2FA obrigatório." },
  admin: { rotulo: "Administrador", descricao: "Acesso total à empresa, exceto alterar donos. 2FA obrigatório." },
  rh: { rotulo: "RH", descricao: "Funcionários, espelho e ajustes das filiais escolhidas. 2FA obrigatório." },
  gestor: { rotulo: "Gestor", descricao: "Acompanha a equipe das filiais escolhidas." },
  contador: {
    rotulo: "Contador",
    descricao: "Escritório de contabilidade: só consulta e baixa fechamentos, batidas, banco de horas e horas extras. Não altera nada nem vê fotos. 2FA obrigatório.",
  },
};
