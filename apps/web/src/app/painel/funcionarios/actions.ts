"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { exigirPerfil } from "@/lib/auth/dal";

export type EstadoFuncionario = { erro?: string; sucesso?: string; pin?: string; nome?: string };

const PODE_CADASTRAR = ["dono", "admin", "rh"] as const;

function mensagemDoBanco(e: { code?: string; message: string } | null, padrao: string) {
  if (e?.code === "P0001") return e.message;
  if (e?.code === "42501") return "Você não tem permissão para esta ação.";
  return padrao;
}

const opcional = z
  .string()
  .trim()
  .max(80)
  .transform((v) => v || null);

const esquemaCadastro = z.object({
  nome: z.string().trim().min(3, "Informe o nome completo.").max(120),
  cpf: z.string().trim().min(11, "Informe o CPF.").max(14),
  pis: z.string().trim().max(14).transform((v) => v || null),
  filial: z.uuid("Escolha a filial."),
  cargo: opcional,
  departamento: opcional,
  admissao: z
    .string()
    .trim()
    .transform((v) => v || null)
    .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Data de admissão inválida."),
});

export async function cadastrarFuncionario(_anterior: EstadoFuncionario, formData: FormData): Promise<EstadoFuncionario> {
  const { supabase, empresa } = await exigirPerfil([...PODE_CADASTRAR]);
  const dados = esquemaCadastro.safeParse(Object.fromEntries(formData));
  if (!dados.success) return { erro: dados.error.issues[0]?.message ?? "Dados inválidos." };
  const d = dados.data;

  const { data, error } = await supabase
    .rpc("criar_funcionario", {
      p_empresa: empresa.empresa_id,
      p_filial: d.filial,
      p_nome: d.nome,
      p_cpf: d.cpf,
      p_pis: d.pis,
      p_cargo: d.cargo,
      p_departamento: d.departamento,
      p_data_admissao: d.admissao,
    })
    .single<{ funcionario_id: string; pin: string }>();

  if (error || !data) return { erro: mensagemDoBanco(error, "Não foi possível cadastrar.") };
  revalidatePath("/painel/funcionarios");
  // O PIN aparece UMA vez, para ser entregue ao funcionário. Não fica guardado em texto.
  return { sucesso: "Funcionário cadastrado.", pin: data.pin, nome: d.nome };
}

export async function novoPin(_anterior: EstadoFuncionario, formData: FormData): Promise<EstadoFuncionario> {
  const { supabase } = await exigirPerfil([...PODE_CADASTRAR]);
  const id = z.uuid().safeParse(formData.get("funcionario"));
  if (!id.success) return { erro: "Funcionário inválido." };
  const { data, error } = await supabase.rpc("redefinir_pin", { p_funcionario: id.data });
  if (error || !data) return { erro: mensagemDoBanco(error, "Não foi possível gerar o PIN.") };
  return { pin: data as string, nome: String(formData.get("nome") ?? "") };
}

const esquemaEdicao = z.object({
  id: z.uuid(),
  nome: z.string().trim().min(3, "Informe o nome completo.").max(120),
  filial: z.uuid("Escolha a filial."),
  cargo: opcional,
  departamento: opcional,
  admissao: z
    .string()
    .trim()
    .transform((v) => v || null),
  ativo: z.enum(["sim", "nao"]),
});

export async function editarFuncionario(_anterior: EstadoFuncionario, formData: FormData): Promise<EstadoFuncionario> {
  const { supabase } = await exigirPerfil([...PODE_CADASTRAR]);
  const dados = esquemaEdicao.safeParse(Object.fromEntries(formData));
  if (!dados.success) return { erro: dados.error.issues[0]?.message ?? "Dados inválidos." };
  const d = dados.data;
  const { error } = await supabase.rpc("atualizar_funcionario", {
    p_funcionario: d.id,
    p_filial: d.filial,
    p_nome: d.nome,
    p_cargo: d.cargo,
    p_departamento: d.departamento,
    p_data_admissao: d.admissao,
    p_ativo: d.ativo === "sim",
  });
  if (error) return { erro: mensagemDoBanco(error, "Não foi possível salvar.") };
  revalidatePath("/painel/funcionarios");
  redirect("/painel/funcionarios");
}
