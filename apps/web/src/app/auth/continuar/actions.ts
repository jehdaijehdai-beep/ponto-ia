"use server";

import type { EmailOtpType } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { criarClienteServidor } from "@/lib/supabase/server";
import { caminhoInterno } from "@/lib/url";
import { TIPOS_LINK, tokenValido } from "./tipos";

/** Usa o link (uso único) só quando a pessoa clica em "Continuar". */
export async function usarLink(formData: FormData) {
  const token = formData.get("token_hash");
  const tipo = formData.get("type") as EmailOtpType | null;
  const proximo = caminhoInterno(formData.get("next")?.toString() ?? null, "/painel");
  let ok = false;
  if (tokenValido(token) && tipo && TIPOS_LINK.includes(tipo)) {
    const supabase = await criarClienteServidor();
    ok = !(await supabase.auth.verifyOtp({ type: tipo, token_hash: token })).error;
  }
  redirect(ok ? proximo : "/login?msg=link-invalido");
}
