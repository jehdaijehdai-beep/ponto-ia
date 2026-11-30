"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COOKIE_EMPRESA, minhasEmpresas } from "@/lib/auth/dal";

export async function escolherEmpresa(formData: FormData) {
  const id = String(formData.get("empresa_id") ?? "");
  const empresas = await minhasEmpresas();
  // Só aceita empresas com vínculo ativo (o RLS também bloquearia o acesso).
  if (!empresas.some((e) => e.empresa_id === id)) redirect("/escolher-empresa");

  (await cookies()).set(COOKIE_EMPRESA, id, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  redirect("/painel");
}
