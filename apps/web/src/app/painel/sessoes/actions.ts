"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { exigirUsuario } from "@/lib/auth/dal";

export async function encerrarSessao(formData: FormData) {
  const { supabase, sessaoId } = await exigirUsuario();
  const id = z.uuid().safeParse(formData.get("sessao_id"));
  if (!id.success) return;

  // A função do banco só apaga sessões do próprio usuário e registra auditoria.
  await supabase.rpc("encerrar_sessao", { p_sessao: id.data });

  if (id.data === sessaoId) {
    await supabase.auth.signOut({ scope: "local" });
    redirect("/login");
  }
  revalidatePath("/painel/sessoes");
}

export async function encerrarOutrasSessoes() {
  const { supabase } = await exigirUsuario();
  await supabase.auth.signOut({ scope: "others" });
  revalidatePath("/painel/sessoes");
}
