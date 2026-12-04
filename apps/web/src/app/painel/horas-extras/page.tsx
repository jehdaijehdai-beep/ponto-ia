import { redirect } from "next/navigation";
import { MES_REGEX } from "@/lib/batidas";

/** "Horas extras" virou "Horas do mês" (extras, atrasos e faltas numa conta só). O endereço antigo continua funcionando. */
export default async function PaginaHorasExtras({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { mes } = await searchParams;
  redirect(mes && MES_REGEX.test(mes) ? `/painel/horas?mes=${mes}` : "/painel/horas");
}
