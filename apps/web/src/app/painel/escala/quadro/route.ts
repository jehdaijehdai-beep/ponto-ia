import { NextResponse } from "next/server";
import { exigirPerfil, OPERAM } from "@/lib/auth/dal";
import { MES_REGEX, somarDias } from "@/lib/batidas";
import { enderecoResumido, type Endereco } from "@/lib/filiais";
import { gerarQuadroDomingos } from "@/lib/escala/quadro-pdf";
import { diasNoMes, estadoDoDia } from "@/lib/jornada/escala";
import { carregarJornadas, carregarRegras } from "@/lib/jornada/servidor";

/** PDF do quadro mensal da escala (domingos e folgas) de uma filial. */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const mes = searchParams.get("mes") ?? "";
  const filialId = searchParams.get("filial") ?? "";
  if (!MES_REGEX.test(mes) || !/^[0-9a-f-]{36}$/i.test(filialId)) return new NextResponse("Pedido inválido.", { status: 400 });
  const { supabase, empresa } = await exigirPerfil([...OPERAM, "contador"]);
  const [ano, m] = mes.split("-").map(Number);
  const n = diasNoMes(ano, m);
  const primeiro = `${mes}-01`;
  const ultimo = `${mes}-${String(n).padStart(2, "0")}`;

  const [{ data: emp }, { data: filial }, { data: funcs }, jornadas, regras, { data: folgas }] = await Promise.all([
    supabase.from("empresas").select("razao_social, cnpj").eq("id", empresa.empresa_id).single(),
    supabase.from("filiais").select("id, nome, endereco").eq("id", filialId).eq("empresa_id", empresa.empresa_id).maybeSingle(),
    supabase.from("funcionarios").select("id, nome, cargo").eq("empresa_id", empresa.empresa_id).eq("filial_id", filialId).eq("ativo", true).order("nome"),
    carregarJornadas(supabase, empresa.empresa_id),
    carregarRegras(supabase, empresa.empresa_id),
    supabase.from("escala_folgas").select("funcionario_id, data").eq("empresa_id", empresa.empresa_id).gte("data", primeiro).lte("data", ultimo),
  ]);
  if (!emp || !filial) return new NextResponse("Não encontrado.", { status: 404 });

  const dias = Array.from({ length: n }, (_, i) => somarDias(primeiro, i));
  const pdf = await gerarQuadroDomingos({
    empresa: { razaoSocial: emp.razao_social, cnpj: emp.cnpj },
    filial: { nome: filial.nome, endereco: enderecoResumido(filial.endereco as Endereco) },
    competencia: mes,
    atividade: regras.atividade,
    dias,
    funcionarios: (funcs ?? []).map((f) => {
      const js = jornadas.filter((j) => j.funcionario_id === f.id);
      const escala = new Set((folgas ?? []).filter((x) => x.funcionario_id === f.id).map((x) => x.data as string));
      return { nome: f.nome, cargo: f.cargo ?? "", estados: dias.map((d) => estadoDoDia(js, escala, d)) };
    }),
    geradoEm: new Date(),
  });
  const nome = `escala-domingos-${mes}-${filial.nome.normalize("NFD").replace(/[^\w]+/g, "-").toLowerCase()}.pdf`;
  return new NextResponse(Buffer.from(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${nome}"`, "Cache-Control": "no-store" },
  });
}
