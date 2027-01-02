import "server-only";
import type { TipoMarcacao } from "@/components/quiosque/tipos";
import type { Sessao } from "@/lib/auth/dal";

export type Batida = {
  id: string;
  nsr: number;
  tipo: TipoMarcacao;
  data_hora: string;
  fuso: string;
  metodo_identificacao: "pin" | "nome_foto" | "facial" | "qr" | "celular";
  /** Feita no tablet sem internet e enviada depois (a hora é a da batida). */
  offline?: boolean;
  foto_path: string | null;
  funcionario_id: string;
  dispositivos: { nome: string } | null;
  conferencias_foto: { status: "conferida" | "suspeita" } | null;
  /** Conferência do rosto no tablet (só quando o funcionário tem biometria facial). */
  marcacoes_facial: { resultado: ResultadoRosto; similaridade: number | null } | null;
  /** Batida pelo celular (Meu ponto): onde foi feita, só naquele momento. */
  marcacoes_celular?: { situacao: SituacaoLocal; distancia_m: number | null; precisao_m: number | null; confirmacao?: "senha" | "digital" } | null;
};

export type SituacaoLocal = "dentro" | "fora" | "sem_localizacao" | "sem_area" | "externo";

export const ROTULO_LOCAL: Record<SituacaoLocal, string> = {
  dentro: "dentro da área",
  fora: "fora da área",
  sem_localizacao: "sem localização",
  sem_area: "filial sem área marcada",
  externo: "trabalho externo",
};

export type ResultadoRosto = "confere" | "nao_confere" | "sem_vida" | "sem_rosto" | "sem_cadastro";

export const ROTULO_ROSTO: Record<ResultadoRosto, string> = {
  confere: "rosto confere",
  nao_confere: "rosto não confere",
  sem_vida: "sem prova de vida",
  sem_rosto: "rosto não lido",
  sem_cadastro: "sem biometria",
};

export const ROTULO_METODO: Record<Batida["metodo_identificacao"], string> = {
  pin: "PIN",
  nome_foto: "Nome + foto",
  facial: "Facial",
  qr: "QR Code",
  celular: "Celular",
};

export const DIA_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const MES_REGEX = /^\d{4}-\d{2}$/;
const FUSO_PADRAO = "America/Sao_Paulo";

/** "AAAA-MM-DD" no fuso informado. */
export function diaNoFuso(data: Date | string, fuso = FUSO_PADRAO): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: fuso }).format(new Date(data));
}

export function horaNoFuso(data: Date | string, fuso: string): string {
  return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: fuso }).format(new Date(data));
}

export function somarDias(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function formatarDia(dia: string, opcoes: Intl.DateTimeFormatOptions = { dateStyle: "full" }): string {
  return new Intl.DateTimeFormat("pt-BR", { ...opcoes, timeZone: "UTC" }).format(new Date(`${dia}T12:00:00Z`));
}

/**
 * Busca batidas entre dois dias (inclusive). A janela é ampliada para cobrir
 * todos os fusos do Brasil; o dia exato de cada batida é calculado no fuso da filial.
 */
export async function buscarBatidas(
  supabase: Sessao["supabase"],
  empresaId: string,
  { de, ate, funcionarioId }: { de: string; ate: string; funcionarioId?: string },
): Promise<Batida[]> {
  let consulta = supabase
    .from("marcacoes")
    .select("id, nsr, tipo, data_hora, fuso, metodo_identificacao, offline, foto_path, funcionario_id, dispositivos(nome), conferencias_foto(status), marcacoes_facial(resultado, similaridade), marcacoes_celular(situacao, distancia_m, precisao_m, confirmacao)")
    .eq("empresa_id", empresaId)
    .gte("data_hora", new Date(`${de}T00:00:00-02:00`).toISOString())
    .lte("data_hora", new Date(`${ate}T23:59:59-05:00`).toISOString())
    .order("data_hora", { ascending: true })
    .limit(5000);
  if (funcionarioId) consulta = consulta.eq("funcionario_id", funcionarioId);
  const { data } = await consulta;
  return ((data ?? []) as unknown as Batida[]).filter((b) => {
    const dia = diaNoFuso(b.data_hora, b.fuso);
    return dia >= de && dia <= ate;
  });
}

/** Agrupa as batidas de um dia por tipo (pode haver mais de uma do mesmo tipo). */
export function porTipo(batidas: Batida[]): Record<TipoMarcacao, Batida[]> {
  const grupos: Record<TipoMarcacao, Batida[]> = { entrada: [], saida_almoco: [], volta_almoco: [], saida: [] };
  for (const b of batidas) grupos[b.tipo].push(b);
  return grupos;
}
