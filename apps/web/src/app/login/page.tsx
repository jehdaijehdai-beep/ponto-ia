import type { Metadata } from "next";
import { TelaLogin } from "@/components/login/tela-login";

export const metadata: Metadata = { title: "Entrar" };

export default async function PaginaLogin({
  searchParams,
}: {
  searchParams: Promise<{ empresa?: string; msg?: string }>;
}) {
  const { empresa, msg } = await searchParams;
  return <TelaLogin slugParam={empresa} msg={msg} />;
}
