"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { exigirPerfil } from "@/lib/auth/dal";
import { detectarTipoImagem } from "@/lib/imagem";
import { lerReais } from "@/lib/jornada/custos";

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

// ---------------------------------------------------------------------------
// Consentimento LGPD e foto de cadastro
// ---------------------------------------------------------------------------

export async function registrarConsentimento(funcionarioId: string, forma: "termo_assinado" | "recusa" | "revogacao"): Promise<EstadoFuncionario> {
  const { supabase } = await exigirPerfil([...PODE_CADASTRAR]);
  if (!z.uuid().safeParse(funcionarioId).success) return { erro: "Funcionário inválido." };
  if (!["termo_assinado", "recusa", "revogacao"].includes(forma)) return { erro: "Opção inválida." };

  const { data: fotoAntiga, error } = await supabase.rpc("registrar_consentimento", { p_funcionario: funcionarioId, p_forma: forma });
  if (error) return { erro: mensagemDoBanco(error, "Não foi possível registrar.") };
  // Sem consentimento, a foto de cadastro é apagada do armazenamento.
  if (typeof fotoAntiga === "string" && fotoAntiga) await supabase.storage.from("fotos-cadastro").remove([fotoAntiga]);

  revalidatePath(`/painel/funcionarios/${funcionarioId}`);
  return {
    sucesso:
      forma === "termo_assinado"
        ? "Consentimento registrado. Agora você pode cadastrar a foto."
        : forma === "recusa"
          ? "Recusa registrada. O funcionário continua usando PIN ou nome."
          : "Consentimento revogado e foto de cadastro apagada.",
  };
}

export async function enviarFotoCadastro(_anterior: EstadoFuncionario, formData: FormData): Promise<EstadoFuncionario> {
  const { supabase, empresa } = await exigirPerfil([...PODE_CADASTRAR]);
  const id = z.uuid().safeParse(formData.get("funcionario"));
  if (!id.success) return { erro: "Funcionário inválido." };

  const arquivo = formData.get("foto");
  if (!arquivo || typeof arquivo === "string" || arquivo.size === 0) return { erro: "Escolha ou tire uma foto." };
  if (arquivo.size > 600 * 1024) return { erro: "Foto muito grande." };
  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  const tipo = detectarTipoImagem(bytes);
  if (!tipo || tipo.ext === "png") return { erro: "Formato não aceito. Use JPG ou WEBP." };

  const caminho = `${empresa.empresa_id}/${id.data}/${randomUUID()}.${tipo.ext}`;
  const { error: erroEnvio } = await supabase.storage
    .from("fotos-cadastro")
    .upload(caminho, bytes, { contentType: tipo.contentType, upsert: false });
  if (erroEnvio) return { erro: "Não foi possível enviar a foto. Confira se o consentimento foi registrado." };

  const { data: antiga, error } = await supabase.rpc("definir_foto_cadastro", { p_funcionario: id.data, p_path: caminho });
  if (error) {
    await supabase.storage.from("fotos-cadastro").remove([caminho]);
    return { erro: mensagemDoBanco(error, "Não foi possível salvar a foto.") };
  }
  if (typeof antiga === "string" && antiga) await supabase.storage.from("fotos-cadastro").remove([antiga]);

  revalidatePath(`/painel/funcionarios/${id.data}`);
  return { sucesso: "Foto de cadastro salva." };
}

const esquemaSalario = z.object({
  funcionario: z.uuid(),
  salario: z
    .string()
    .trim()
    .transform(lerReais)
    .refine((v) => Number.isFinite(v) && v > 0 && v < 1000000, "Informe o salário mensal (ex.: 2.100,00)."),
  vigente_desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data em que o salário começa a valer."),
  observacao: z.string().trim().max(200).optional(),
});

/** Salário mensal com vigência (reajuste = novo registro). Só dono/admin/RH. */
export async function salvarSalario(_anterior: EstadoFuncionario, formData: FormData): Promise<EstadoFuncionario> {
  const { supabase } = await exigirPerfil([...PODE_CADASTRAR]);
  const v = esquemaSalario.safeParse(Object.fromEntries(formData));
  if (!v.success) return { erro: v.error.issues[0]?.message ?? "Dados inválidos." };
  const { error } = await supabase.rpc("definir_salario", {
    p_funcionario: v.data.funcionario,
    p_vigente_desde: v.data.vigente_desde,
    p_salario: v.data.salario,
    p_observacao: v.data.observacao || null,
  });
  if (error) return { erro: mensagemDoBanco(error, "Não foi possível salvar o salário.") };
  revalidatePath(`/painel/funcionarios/${v.data.funcionario}`);
  revalidatePath("/painel/horas");
  return { sucesso: "Salário salvo. O histórico anterior foi mantido." };
}

/** WhatsApp do funcionário com aceite (LGPD) ou saída (revoga e apaga o número). */
export async function salvarWhatsapp(_anterior: EstadoFuncionario, formData: FormData): Promise<EstadoFuncionario> {
  const { supabase } = await exigirPerfil([...PODE_CADASTRAR]);
  const id = z.uuid().safeParse(formData.get("funcionario"));
  if (!id.success) return { erro: "Funcionário inválido." };
  const sair = formData.get("acao") === "sair";
  if (!sair && formData.get("aceite") !== "sim") return { erro: "Marque que o funcionário autorizou receber mensagens pelo WhatsApp." };
  const numero = String(formData.get("numero") ?? "").slice(0, 25);
  const { error } = await supabase.rpc("registrar_whatsapp_funcionario", { p_funcionario: id.data, p_numero: sair ? null : numero, p_aceite: !sair });
  if (error) return { erro: mensagemDoBanco(error, "Não foi possível salvar.") };
  revalidatePath(`/painel/funcionarios/${id.data}`);
  return { sucesso: sair ? "Pronto: o funcionário não recebe mais mensagens e o número foi apagado." : "WhatsApp salvo com a autorização registrada." };
}

// -----------------------------------------------------------------------------
// Biometria facial (o vetor é calculado no navegador; a comparação é no banco)
// -----------------------------------------------------------------------------

const esquemaVetor = z.array(z.number().finite().min(-10).max(10)).length(1024);

export async function salvarBiometria(funcionarioId: string, vetor: number[]): Promise<EstadoFuncionario> {
  const { supabase } = await exigirPerfil([...PODE_CADASTRAR]);
  const id = z.uuid().safeParse(funcionarioId);
  const v = esquemaVetor.safeParse(vetor);
  if (!id.success) return { erro: "Funcionário inválido." };
  if (!v.success) return { erro: "Não foi possível ler o rosto. Tente de novo, com boa luz." };
  const { error } = await supabase.rpc("salvar_biometria_facial", { p_funcionario: id.data, p_vetor: v.data });
  if (error) return { erro: mensagemDoBanco(error, "Não foi possível salvar a biometria.") };
  revalidatePath(`/painel/funcionarios/${id.data}`);
  return { sucesso: "Biometria facial cadastrada." };
}

export async function testarBiometria(funcionarioId: string, vetor: number[]): Promise<{ erro?: string; similaridade?: number; confere?: boolean }> {
  const { supabase } = await exigirPerfil([...PODE_CADASTRAR]);
  const id = z.uuid().safeParse(funcionarioId);
  const v = esquemaVetor.safeParse(vetor);
  if (!id.success || !v.success) return { erro: "Não foi possível ler o rosto. Tente de novo, com boa luz." };
  const { data, error } = await supabase.rpc("testar_biometria_facial", { p_funcionario: id.data, p_vetor: v.data });
  if (error) return { erro: mensagemDoBanco(error, "Não foi possível testar.") };
  const r = data as { similaridade: number; confere: boolean };
  return { similaridade: Number(r.similaridade), confere: r.confere };
}

export async function removerBiometria(funcionarioId: string): Promise<EstadoFuncionario> {
  const { supabase } = await exigirPerfil([...PODE_CADASTRAR]);
  const id = z.uuid().safeParse(funcionarioId);
  if (!id.success) return { erro: "Funcionário inválido." };
  const { error } = await supabase.rpc("remover_biometria_facial", { p_funcionario: id.data });
  if (error) return { erro: mensagemDoBanco(error, "Não foi possível remover a biometria.") };
  revalidatePath(`/painel/funcionarios/${id.data}`);
  return { sucesso: "Biometria facial removida." };
}
