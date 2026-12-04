"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { exigirPerfil, PODE_GERENCIAR } from "@/lib/auth/dal";
import { diaNoFuso } from "@/lib/batidas";
import { cargaSemanal, type Dias } from "@/lib/jornada/jornada";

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

  // Intervalo é opcional, mas se um dos dois foi preenchido, os dois precisam estar.
  const dias = v.data.dias.map((d) =>
    d ? { entrada: d.entrada, saida: d.saida, saida_intervalo: d.saida_intervalo || null, volta_intervalo: d.volta_intervalo || null } : null,
  ) as Dias;
  if (dias.some((d) => d && !!d.saida_intervalo !== !!d.volta_intervalo)) return { erro: "Preencha a saída e a volta do intervalo (ou deixe as duas em branco)." };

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
  revalidatePath("/painel", "layout");
  revalidatePath("/meu-ponto", "layout");
  const hoje = diaNoFuso(new Date());
  const data = v.data.vigente_desde.split("-").reverse().join("/");
  return {
    sucesso:
      v.data.vigente_desde > hoje
        ? `Jornada salva. Começa a valer em ${data}; até lá continua a atual.`
        : `Jornada salva e já em uso desde ${data} nas batidas, escala, banco de horas e no Meu ponto.`,
  };
}

const esquemaRegras = z.object({
  atividade: z.enum(["comercio", "outras"]),
  norma_coletiva_8h24: z.enum(["sim", "nao"]),
  regime_compensatorio_cct: z.enum(["sim", "nao"]),
  destino_saldo: z.enum(["banco", "pagar", "misto"]),
});

export async function salvarRegras(_anterior: EstadoJornada, formData: FormData): Promise<EstadoJornada> {
  const { supabase, empresa } = await exigirPerfil(PODE_GERENCIAR);
  const v = esquemaRegras.safeParse(Object.fromEntries(formData));
  if (!v.success) return { erro: "Dados inválidos." };
  const { error } = await supabase.from("regras_empresa").upsert({
    empresa_id: empresa.empresa_id,
    atividade: v.data.atividade,
    norma_coletiva_8h24: v.data.norma_coletiva_8h24 === "sim",
    regime_compensatorio_cct: v.data.regime_compensatorio_cct === "sim",
    destino_saldo: v.data.destino_saldo,
  });
  if (error) return { erro: "Não foi possível salvar as regras." };
  revalidatePath("/painel/adequacao");
  return { sucesso: "Regras da empresa salvas." };
}
