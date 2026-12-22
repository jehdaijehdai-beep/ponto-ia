"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { exigirUsuario, minhasEmpresas } from "@/lib/auth/dal";
import { slugValido } from "@/lib/tenant";

export type EstadoRedefinir = { erro?: string };

const esquema = z
  .object({
    senha: z
      .string()
      .min(10, "A senha precisa ter pelo menos 10 caracteres.")
      .max(128)
      .regex(/[a-zA-Z]/, "Use pelo menos uma letra.")
      .regex(/\d/, "Use pelo menos um número."),
    confirmar: z.string(),
  })
  .refine((d) => d.senha === d.confirmar, { message: "As senhas não são iguais.", path: ["confirmar"] });

export async function redefinirSenha(_anterior: EstadoRedefinir, formData: FormData): Promise<EstadoRedefinir> {
  const { supabase } = await exigirUsuario();
  const dados = esquema.safeParse({ senha: formData.get("senha"), confirmar: formData.get("confirmar") });
  if (!dados.success) return { erro: dados.error.issues[0]?.message ?? "Senha inválida." };

  const { error } = await supabase.auth.updateUser({ password: dados.data.senha });
  if (error) {
    // Conta com 2FA: o Supabase exige AAL2 para trocar a senha.
    if (error.code === "insufficient_aal") redirect("/login/2fa?next=/redefinir-senha");
    if (error.code === "weak_password") return { erro: "Senha fraca ou já vazada em outros sites. Escolha outra." };
    if (error.code === "same_password") return { erro: "A nova senha precisa ser diferente da atual." };
    return { erro: "Não foi possível alterar a senha. Solicite um novo link." };
  }

  // Quem é de uma empresa só volta para o login com a marca dela (é por lá que vai entrar no dia a dia).
  const empresas = await minhasEmpresas();
  const slug = empresas.length === 1 ? empresas[0].slug : null;

  // Encerra todas as sessões (inclusive esta) e pede login com a nova senha.
  await supabase.auth.signOut({ scope: "global" });
  redirect(slug && slugValido(slug) ? `/${slug}?msg=senha-alterada` : "/login?msg=senha-alterada");
}
