"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { exigirPerfil, PODE_GERENCIAR } from "@/lib/auth/dal";
import { diaNoFuso } from "@/lib/batidas";
import { cargaSemanal, normalizarDias, problemasDeHorario, type Dias } from "@/lib/jornada/jornada";

export type EstadoJornada = { erro?: string; sucesso?: string };

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const dia = z
  .object({ entrada: hhmm, saida_intervalo: hhmm.nullable().optional(), volta_intervalo: hhmm.nullable().optional(), saida: hhmm })
  .nullable();

const esquema = z.object({
  funcionario: z.uuid(),
  vigente_desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data de início."),
  tipo: z.enum(["5x2", "compensatoria_cct", "12x36", "turno_revezamento", "parcial", "sem_controle", "personalizada"]),
  dias: z.array(dia).length(7),
  observacao: z.string().trim().max(300).optional(),
});

export async function salvarJornada(dados: unknown): Promise<EstadoJornada> {
  const { supabase } = await exigirPerfil(["dono", "admin", "rh"]);
  const v = esquema.safeParse(dados);
  if (!v.success) return { erro: v.error.issues[0]?.message ?? "Confira os horários." };

  // Intervalo é opcional (dia sem intervalo: em branco, ou 00:00 como muita gente preenche).
  const dias = normalizarDias(v.data.dias as Dias);
  const problemas = problemasDeHorario(dias);
  if (problemas.length) return { erro: problemas[0] };

  const { error } = await supabase.rpc("definir_jornada", {
    p_funcionario: v.data.funcionario,
    p_vigente_desde: v.data.vigente_desde,
    p_tipo: v.data.tipo,
    p_dias: dias,
    p_carga_min: cargaSemanal(dias),
    p_observacao: v.data.observacao ?? null,
  });
  if (error) return { erro: error.code === "P0001" ? error.message : error.code === "42501" ? "Você não tem permissão." : "Não foi possível salvar a jornada." };

  // A jornada é usada em várias abas (batidas, escala, banco de horas, horas extras, adequação, fechamento)
  // e no Meu ponto do funcionário: atualiza todas.
  const hoje = diaNoFuso(new Date());
  // As folgas sugeridas pelo gerador foram calculadas com a jornada antiga: saem (de hoje em diante).
  // As marcadas à mão ficam.
  const desde = v.data.vigente_desde > hoje ? v.data.vigente_desde : hoje;
  const { data: apagadas } = await supabase
    .from("escala_folgas")
    .delete()
    .eq("funcionario_id", v.data.funcionario)
    .eq("origem", "gerador")
    .gte("data", desde)
    .select("data");
  revalidatePath("/painel", "layout");
  revalidatePath("/meu-ponto", "layout");
  const data = v.data.vigente_desde.split("-").reverse().join("/");
  const escala = apagadas?.length
    ? ` ${apagadas.length} folga(s) que o gerador tinha sugerido com a jornada antiga foram tiradas da escala: gere de novo se precisar.`
    : "";
  return {
    sucesso:
      (v.data.vigente_desde > hoje
        ? `Jornada salva. Começa a valer em ${data}; até lá continua a atual.`
        : `Jornada salva e já em uso desde ${data} nas batidas, escala, banco de horas e no Meu ponto.`) + escala,
  };
}

const inteiro = (min: number, max: number, msg: string) => z.coerce.number().int(msg).min(min, msg).max(max, msg);
const esquemaRegras = z.object({
  atividade: z.enum(["comercio", "outras"]),
  norma_coletiva_8h24: z.enum(["sim", "nao"]),
  regime_compensatorio_cct: z.enum(["sim", "nao"]),
  destino_saldo: z.enum(["banco", "pagar"]),
  prazo_banco: z.enum(["mes", "6m", "12m"]),
  perc_extra_util: inteiro(50, 200, "O adicional da hora extra em dia normal vai de 50% a 200%."),
  perc_extra_repouso: inteiro(100, 300, "O adicional em folga/feriado vai de 100% a 300%."),
  tolerancia_marcacao_min: inteiro(0, 5, "A tolerância por batida vai de 0 a 5 minutos (CLT art. 58 §1º)."),
  tolerancia_dia_min: inteiro(0, 10, "A tolerância por dia vai de 0 a 10 minutos (CLT art. 58 §1º)."),
  divisor_convencao: z.union([z.literal(""), inteiro(100, 220, "O divisor da convenção vai de 100 a 220 (ou deixe em branco).")]),
  inicio_apuracao: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data de início inválida.")]),
  calculo_dsr: z.enum(["portaria", "dias_uteis"], { error: "Escolha como calcular o reflexo no DSR." }),
});

export async function salvarRegras(_anterior: EstadoJornada, formData: FormData): Promise<EstadoJornada> {
  const { supabase, empresa } = await exigirPerfil(PODE_GERENCIAR);
  const v = esquemaRegras.safeParse(Object.fromEntries(formData));
  if (!v.success) return { erro: v.error.issues[0]?.message ?? "Confira os campos." };
  const { error } = await supabase.from("regras_empresa").upsert({
    empresa_id: empresa.empresa_id,
    atividade: v.data.atividade,
    norma_coletiva_8h24: v.data.norma_coletiva_8h24 === "sim",
    regime_compensatorio_cct: v.data.regime_compensatorio_cct === "sim",
    destino_saldo: v.data.destino_saldo,
    prazo_banco: v.data.prazo_banco,
    perc_extra_util: v.data.perc_extra_util,
    perc_extra_repouso: v.data.perc_extra_repouso,
    tolerancia_marcacao_min: v.data.tolerancia_marcacao_min,
    tolerancia_dia_min: v.data.tolerancia_dia_min,
    divisor_convencao: v.data.divisor_convencao === "" ? null : v.data.divisor_convencao,
    calculo_dsr: v.data.calculo_dsr,
    // Em branco = mantém o que está (preenchido sozinho na primeira batida).
    ...(v.data.inicio_apuracao ? { inicio_apuracao: v.data.inicio_apuracao } : {}),
  });
  if (error) return { erro: error.code === "42501" ? "Só o dono ou um administrador altera as regras." : "Não foi possível salvar as regras." };
  // Tolerância, destino e início mudam o cálculo: o banco recalcula os dias em aberto; todas as abas atualizam.
  revalidatePath("/painel", "layout");
  revalidatePath("/meu-ponto", "layout");
  return { sucesso: "Regras salvas. Os dias dos últimos 2 meses (não fechados) foram recalculados." };
}
