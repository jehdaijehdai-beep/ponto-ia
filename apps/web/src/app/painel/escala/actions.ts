"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { exigirPerfil, OPERAM } from "@/lib/auth/dal";
import { diaNoFuso, somarDias } from "@/lib/batidas";
import { estadoDoDia } from "@/lib/jornada/escala";
import { gerarEscala } from "@/lib/jornada/gerador";
import { carregarJornadas, carregarRegras } from "@/lib/jornada/servidor";

export type EstadoEscala = { erro?: string };

/** Marca ou desmarca a folga de um funcionário em um dia (o banco confere filial, perfil e mês fechado). */
export async function alternarFolga(funcionario: string, data: string): Promise<EstadoEscala> {
  const { supabase, empresa, usuarioId } = await exigirPerfil(OPERAM);
  if (!z.uuid().safeParse(funcionario).success || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return { erro: "Dados inválidos." };
  const { data: existente } = await supabase.from("escala_folgas").select("id").eq("funcionario_id", funcionario).eq("data", data).maybeSingle();
  const { error } = existente
    ? await supabase.from("escala_folgas").delete().eq("id", existente.id)
    : await supabase.from("escala_folgas").insert({ empresa_id: empresa.empresa_id, funcionario_id: funcionario, data, criado_por: usuarioId });
  if (error) return { erro: error.code === "P0001" ? error.message : error.code === "42501" ? "Você não pode alterar a escala deste funcionário." : "Não foi possível salvar." };
  revalidatePath("/painel/escala");
  revalidatePath(`/painel/batidas/funcionario/${funcionario}`);
  return {};
}

/** Dá uma folga na mesma semana compensando o trabalho num dia de repouso/feriado (sem dobra). */
export async function criarCompensacao(funcionario: string, dataRepouso: string, dataFolga: string): Promise<EstadoEscala> {
  const { supabase, empresa, usuarioId } = await exigirPerfil(OPERAM);
  const data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
  if (!z.uuid().safeParse(funcionario).success || !data.safeParse(dataRepouso).success || !data.safeParse(dataFolga).success) return { erro: "Dados inválidos." };
  const { error } = await supabase
    .from("escala_folgas")
    .insert({ empresa_id: empresa.empresa_id, funcionario_id: funcionario, data: dataFolga, compensa_data: dataRepouso, criado_por: usuarioId });
  if (error)
    return {
      erro:
        error.code === "23514" ? "A folga compensatória precisa ser na mesma semana (segunda a domingo)."
        : error.code === "23505" ? "Esse dia já tem folga ou esse repouso já foi compensado."
        : error.code === "P0001" ? error.message
        : error.code === "42501" ? "Você não pode alterar a escala deste funcionário."
        : "Não foi possível salvar.",
    };
  revalidatePath(`/painel/batidas/funcionario/${funcionario}`);
  revalidatePath("/painel/escala");
  return {};
}

export type EstadoGerador = { erro?: string; sucesso?: string };

async function contexto(filialId: string, mes: string) {
  const ctx = await exigirPerfil(OPERAM);
  if (!z.uuid().safeParse(filialId).success || !/^\d{4}-\d{2}$/.test(mes)) return { ...ctx, erro: "Dados inválidos." as const };
  const { data: filial } = await ctx.supabase.from("filiais").select("id").eq("id", filialId).eq("empresa_id", ctx.empresa.empresa_id).maybeSingle();
  if (!filial) return { ...ctx, erro: "Filial não encontrada." as const };
  const hoje = diaNoFuso(new Date());
  const [ano, m] = mes.split("-").map(Number);
  const primeiro = `${mes}-01`;
  const ultimo = `${mes}-${String(new Date(Date.UTC(ano, m, 0)).getUTCDate()).padStart(2, "0")}`;
  if (ultimo < hoje) return { ...ctx, erro: "Este mês já passou: o gerador só sugere folgas de hoje em diante." as const };
  return { ...ctx, erro: undefined, ano, m, primeiro, ultimo, desde: primeiro > hoje ? primeiro : hoje };
}

/** Sugere folgas para a filial no mês (de hoje em diante), sem mexer nas folgas já marcadas. */
export async function gerarEscalaAutomatica(filialId: string, mes: string): Promise<EstadoGerador> {
  const c = await contexto(filialId, mes);
  if (c.erro !== undefined) return { erro: c.erro };
  const { supabase, empresa, usuarioId } = c;
  const [{ data: funcs }, jornadas, regras, { data: folgas }] = await Promise.all([
    supabase.from("funcionarios").select("id").eq("empresa_id", empresa.empresa_id).eq("filial_id", filialId).eq("ativo", true).order("nome"),
    carregarJornadas(supabase, empresa.empresa_id),
    carregarRegras(supabase, empresa.empresa_id),
    supabase.from("escala_folgas").select("funcionario_id, data").eq("empresa_id", empresa.empresa_id).gte("data", somarDias(c.primeiro, -21)).lte("data", c.ultimo),
  ]);
  const funcionarios = (funcs ?? []).map((f) => {
    const js = jornadas.filter((j) => j.funcionario_id === f.id);
    const escala = new Set((folgas ?? []).filter((x) => x.funcionario_id === f.id).map((x) => x.data as string));
    const todas = new Set<string>();
    for (let d = somarDias(c.primeiro, -21); d <= c.ultimo; d = somarDias(d, 1)) {
      const e = estadoDoDia(js, escala, d);
      if (e === "folga_fixa" || e === "folga_escala") todas.add(d);
    }
    return { id: f.id, estado: (d: string) => estadoDoDia(js, escala, d), folgas: todas };
  });
  const novas = gerarEscala({ ano: c.ano, mes: c.m, desde: c.desde, atividade: regras.atividade, funcionarios, regimeCompensatorioCct: regras.regime_compensatorio_cct });
  if (!novas.length) return { sucesso: "Nada a sugerir: todos já têm as folgas da regra neste mês." };
  const { error } = await supabase
    .from("escala_folgas")
    .insert(novas.map((x) => ({ empresa_id: empresa.empresa_id, funcionario_id: x.funcionario_id, data: x.data, origem: "gerador", criado_por: usuarioId })));
  if (error) return { erro: error.code === "P0001" ? error.message : error.code === "42501" ? "Você não pode alterar a escala desta filial." : "Não foi possível gerar a escala." };
  revalidatePath("/painel/escala");
  const pessoas = new Set(novas.map((x) => x.funcionario_id)).size;
  return { sucesso: `${novas.length} folga(s) sugerida(s) para ${pessoas} funcionário(s). Revise na grade e ajuste se precisar.` };
}

/** Apaga as folgas criadas pelo gerador no mês (de hoje em diante). As marcadas à mão ficam. */
export async function apagarSugestoes(filialId: string, mes: string): Promise<EstadoGerador> {
  const c = await contexto(filialId, mes);
  if (c.erro !== undefined) return { erro: c.erro };
  const { supabase, empresa } = c;
  const { data: funcs } = await supabase.from("funcionarios").select("id").eq("empresa_id", empresa.empresa_id).eq("filial_id", filialId);
  const { data, error } = await supabase
    .from("escala_folgas")
    .delete()
    .eq("empresa_id", empresa.empresa_id)
    .eq("origem", "gerador")
    .is("compensa_data", null)
    .gte("data", c.desde)
    .lte("data", c.ultimo)
    .in("funcionario_id", (funcs ?? []).map((f) => f.id))
    .select("id");
  if (error) return { erro: error.code === "P0001" ? error.message : "Não foi possível apagar." };
  revalidatePath("/painel/escala");
  return { sucesso: `${data?.length ?? 0} folga(s) do gerador apagada(s).` };
}
