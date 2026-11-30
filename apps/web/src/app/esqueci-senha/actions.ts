"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { obterOrigem } from "@/lib/origem";
import { hashEmail, obterIp } from "@/lib/seguranca";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { criarClienteServidor } from "@/lib/supabase/server";

export async function solicitarRedefinicao(formData: FormData) {
  const email = z.email().max(254).safeParse(formData.get("email"));

  if (email.success) {
    const ip = await obterIp();
    const admin = criarClienteAdmin();
    const { data: status } = await admin
      .rpc("login_status", { p_email_hash: hashEmail(email.data), p_ip: ip || null })
      .single<{ bloqueado: boolean }>();

    if (!status?.bloqueado) {
      const origem = await obterOrigem();
      const supabase = await criarClienteServidor();
      await supabase.auth.resetPasswordForEmail(email.data, {
        redirectTo: `${origem}/auth/confirm?next=/redefinir-senha`,
      });
    }
  }

  // Resposta sempre igual: não revela se o e-mail existe.
  redirect("/login?msg=link-enviado");
}
