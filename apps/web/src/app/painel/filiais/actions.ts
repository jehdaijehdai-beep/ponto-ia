"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { exigirPerfil, PODE_GERENCIAR } from "@/lib/auth/dal";
import { FUSOS, lerCoordenadas, UFS } from "@/lib/filiais";

export type EstadoFilial = { erro?: string; sucesso?: string };

const texto = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || undefined);

const esquema = z.object({
  nome: z.string().trim().min(2, "Informe o nome da filial.").max(120),
  cnpj: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase().replace(/[^0-9A-Z]/g, ""))
    .refine((v) => v === "" || v.length === 14, "CNPJ deve ter 14 caracteres.")
    .transform((v) => v || null),
  fuso: z.string().refine((v) => FUSOS.some((f) => f.valor === v), "Escolha o fuso horário."),
  cep: z
    .string()
    .trim()
    .transform((v) => v.replace(/\D/g, ""))
    .refine((v) => v === "" || v.length === 8, "CEP deve ter 8 números.")
    .transform((v) => v || undefined),
  logradouro: texto(120),
  numero: texto(20),
  complemento: texto(60),
  bairro: texto(80),
  cidade: texto(80),
  uf: z
    .string()
    .trim()
    .transform((v) => v || undefined)
    .refine((v) => !v || (UFS as readonly string[]).includes(v), "Estado inválido."),
});

function mensagemDoBanco(e: { code?: string; message: string } | null, padrao: string) {
  if (e?.code === "23514" && /cnpj/i.test(e.message)) return "CNPJ inválido. Confira os números.";
  if (e?.code === "23514") return "Algum dado está fora do formato aceito.";
  if (e?.code === "42501") return "Você não tem permissão para esta ação.";
  return padrao;
}

function montar(d: z.infer<typeof esquema>) {
  const endereco = Object.fromEntries(
    Object.entries({ cep: d.cep, logradouro: d.logradouro, numero: d.numero, complemento: d.complemento, bairro: d.bairro, cidade: d.cidade, uf: d.uf }).filter(([, v]) => v),
  );
  return { nome: d.nome, cnpj: d.cnpj, fuso: d.fuso, endereco };
}

export async function criarFilial(_anterior: EstadoFilial, formData: FormData): Promise<EstadoFilial> {
  const { supabase, empresa } = await exigirPerfil(PODE_GERENCIAR);
  const dados = esquema.safeParse(Object.fromEntries(formData));
  if (!dados.success) return { erro: dados.error.issues[0]?.message ?? "Dados inválidos." };

  // O banco (RLS) confere: só dono/admin com 2FA da própria empresa.
  const { error } = await supabase.from("filiais").insert({ empresa_id: empresa.empresa_id, ...montar(dados.data) });
  if (error) return { erro: mensagemDoBanco(error, "Não foi possível cadastrar a filial.") };

  revalidatePath("/painel/filiais");
  return { sucesso: `Filial "${dados.data.nome}" cadastrada.` };
}

export async function editarFilial(_anterior: EstadoFilial, formData: FormData): Promise<EstadoFilial> {
  const { supabase, empresa } = await exigirPerfil(PODE_GERENCIAR);
  const id = z.uuid().safeParse(formData.get("id"));
  const dados = esquema.safeParse(Object.fromEntries(formData));
  if (!id.success) return { erro: "Filial inválida." };
  if (!dados.success) return { erro: dados.error.issues[0]?.message ?? "Dados inválidos." };
  const ativo = formData.get("ativo") === "sim";

  const { data, error } = await supabase
    .from("filiais")
    .update({ ...montar(dados.data), ativo })
    .eq("id", id.data)
    .eq("empresa_id", empresa.empresa_id)
    .select("id");
  if (error) return { erro: mensagemDoBanco(error, "Não foi possível salvar.") };
  if (!data?.length) return { erro: "Filial não encontrada." };

  revalidatePath("/painel/filiais");
  redirect("/painel/filiais");
}

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const esquemaHorario = z.object({
  filial: z.uuid(),
  horario: z
    .array(z.object({ abre: hhmm, fecha: hhmm }).refine((d) => d.abre !== d.fecha, "Abertura e fechamento iguais.").nullable())
    .length(7)
    .nullable(),
});

/** Horário de funcionamento (seg..dom). Usado para alertar batidas fora do horário e, depois, na escala de folgas. */
export async function salvarHorarioFilial(filial: string, horario: unknown): Promise<EstadoFilial> {
  const { supabase, empresa } = await exigirPerfil(PODE_GERENCIAR);
  const v = esquemaHorario.safeParse({ filial, horario });
  if (!v.success) return { erro: "Confira os horários: preencha abertura e fechamento de cada dia aberto." };
  const { data, error } = await supabase
    .from("filiais")
    .update({ horario_funcionamento: v.data.horario })
    .eq("id", v.data.filial)
    .eq("empresa_id", empresa.empresa_id)
    .select("id");
  if (error) return { erro: mensagemDoBanco(error, "Não foi possível salvar o horário.") };
  if (!data?.length) return { erro: "Filial não encontrada." };
  revalidatePath(`/painel/filiais/${v.data.filial}`);
  return { sucesso: "Horário de funcionamento salvo." };
}

const esquemaArea = z.object({
  filial: z.uuid(),
  coordenadas: z.string().trim().max(60),
  raio: z.coerce.number({ error: "Informe o raio em metros." }).int("Use um número inteiro de metros.").min(50, "O raio mínimo é 50 metros.").max(5000, "O raio máximo é 5.000 metros."),
});

/** Área permitida da filial para a batida pelo celular (centro + raio). Sem coordenadas = remove a área. */
export async function salvarAreaFilial(_anterior: EstadoFilial, formData: FormData): Promise<EstadoFilial> {
  const { supabase, empresa } = await exigirPerfil(PODE_GERENCIAR);
  const v = esquemaArea.safeParse(Object.fromEntries(formData));
  if (!v.success) return { erro: v.error.issues[0]?.message ?? "Dados inválidos." };
  let ponto: { latitude: number; longitude: number } | null = null;
  if (v.data.coordenadas) {
    ponto = lerCoordenadas(v.data.coordenadas);
    if (!ponto) return { erro: "Coordenadas inválidas. Use o formato -23.550520, -46.633308." };
  }
  const { data, error } = await supabase
    .from("filiais")
    .update({ geo_lat: ponto?.latitude ?? null, geo_lng: ponto?.longitude ?? null, raio_m: ponto ? v.data.raio : null })
    .eq("id", v.data.filial)
    .eq("empresa_id", empresa.empresa_id)
    .select("id");
  if (error) return { erro: mensagemDoBanco(error, "Não foi possível salvar a área.") };
  if (!data?.length) return { erro: "Filial não encontrada." };
  revalidatePath(`/painel/filiais/${v.data.filial}`);
  return { sucesso: ponto ? "Área do local de trabalho salva." : "Área removida. As batidas pelo celular ficam sem conferência de local." };
}

/** Como a batida pelo celular funciona na empresa: confere a área da filial (lojas) ou só registra o local (externo). */
export async function salvarModoCelular(_anterior: EstadoFilial, formData: FormData): Promise<EstadoFilial> {
  const { supabase, empresa } = await exigirPerfil(PODE_GERENCIAR);
  const modo = formData.get("modo");
  if (modo !== "area" && modo !== "externo") return { erro: "Escolha como a batida pelo celular funciona." };
  const { error } = await supabase.from("regras_empresa").upsert({ empresa_id: empresa.empresa_id, batida_celular_modo: modo });
  if (error) return { erro: mensagemDoBanco(error, "Não foi possível salvar.") };
  revalidatePath("/painel/filiais");
  return { sucesso: modo === "area" ? "Salvo: a batida pelo celular confere a área da filial." : "Salvo: a batida pelo celular só registra o local (trabalho externo)." };
}
