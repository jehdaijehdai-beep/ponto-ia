/** Sinais que o relatório de batidas pelo celular aponta para o RH conferir (nunca bloqueiam a batida). */
export type MotivoSuspeita = "fora" | "sem_localizacao" | "precisao_ruim" | "precisao_irreal" | "ponto_repetido" | "deslocamento" | "rede_distante";

export const MOTIVOS: Record<MotivoSuspeita, { rotulo: string; explicacao: string; forte: boolean }> = {
  ponto_repetido: {
    rotulo: "Mesmo ponto exato",
    explicacao: "A localização foi idêntica, até os centímetros, à de outro dia. Um GPS de verdade sempre varia um pouco; aplicativos que fingem a localização costumam repetir o mesmo ponto.",
    forte: true,
  },
  deslocamento: {
    rotulo: "Deslocamento impossível",
    explicacao: "Entre esta batida e a anterior, a pessoa teria andado mais de 250 km/h.",
    forte: true,
  },
  precisao_irreal: {
    rotulo: "Precisão irreal",
    explicacao: "O celular informou precisão de 1 metro ou menos, o que quase nunca acontece com GPS de verdade.",
    forte: true,
  },
  rede_distante: {
    rotulo: "Internet de outra região",
    explicacao: "A internet usada estava a mais de 500 km do ponto do GPS. Pode ser só a operadora, mas vale conferir junto com os outros sinais.",
    forte: false,
  },
  fora: { rotulo: "Fora da área", explicacao: "A batida foi feita fora da área do local de trabalho da filial.", forte: false },
  sem_localizacao: { rotulo: "Sem localização", explicacao: "O celular não enviou a localização (permissão negada ou sem sinal).", forte: false },
  precisao_ruim: { rotulo: "Localização imprecisa", explicacao: "A localização tinha margem de erro acima de 150 metros.", forte: false },
};

export const ORDEM_MOTIVOS = Object.keys(MOTIVOS) as MotivoSuspeita[];

/** Motivos conhecidos, na ordem de importância (os fortes primeiro). */
export function ordenarMotivos(motivos: string[]): MotivoSuspeita[] {
  return ORDEM_MOTIVOS.filter((m) => motivos.includes(m));
}

/** Destaque no aviso do celular do RH quando a batida pelo celular precisa de conferência. */
export function alertaDoCelular(local: { situacao: string; distancia_m: number | null } | null | undefined): { titulo: string; corpo: string } | null {
  if (!local) return null;
  if (local.situacao === "fora") {
    const d = local.distancia_m;
    const distancia =
      d === null ? "" : d >= 1000 ? ` (a ${(d / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km da filial)` : ` (a ${d} m da filial)`;
    return { titulo: "FORA DA ÁREA", corpo: `celular, fora da área${distancia}` };
  }
  if (local.situacao === "sem_localizacao") return { titulo: "SEM LOCALIZAÇÃO", corpo: "celular, sem localização" };
  return null;
}
