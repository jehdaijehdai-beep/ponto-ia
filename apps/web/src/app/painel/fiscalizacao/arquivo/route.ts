import { NextResponse } from "next/server";
import { exigirPerfil } from "@/lib/auth/dal";
import { gerarAej, nomeArquivoAej, type DadosAej } from "@/lib/legal/aej";
import { conferirCadeia, gerarAfd, nomeArquivoAfd } from "@/lib/legal/afd";
import { bytesLatin1, DATA_REGEX } from "@/lib/legal/comum";
import { EXPORTAM_FISCAL, identificacaoRep } from "@/lib/legal/servidor";

type Dados = {
  empresa: { razao_social: string; cnpj: string };
  gerado_em: string;
  marcacoes: {
    nsr: number;
    funcionario_id: string;
    tipo: DadosAej["marcacoes"][number]["tipo"];
    dia: string;
    dh: string;
    dh_gravacao: string;
    coletor: string;
    offline: boolean;
    hash: string;
    desconsiderada: string | null;
  }[];
  funcionarios: { id: string; nome: string; cpf: string }[];
  jornadas: DadosAej["jornadas"];
  incluidas: DadosAej["incluidas"];
  ausencias: DadosAej["ausencias"];
  banco: DadosAej["banco"];
};

/** Baixa o AFD ou o AEJ de um período (Portaria MTP 671/2021). */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const tipo = searchParams.get("tipo");
  const de = searchParams.get("de") ?? "";
  const ate = searchParams.get("ate") ?? "";
  if ((tipo !== "afd" && tipo !== "aej") || !DATA_REGEX.test(de) || !DATA_REGEX.test(ate) || ate < de) {
    return new NextResponse("Pedido inválido.", { status: 400 });
  }
  const { supabase, empresa } = await exigirPerfil([...EXPORTAM_FISCAL], { permitirSuspensa: true });
  const { data, error } = await supabase.rpc("dados_fiscalizacao", { p_empresa: empresa.empresa_id, p_inicio: de, p_fim: ate });
  if (error || !data) return new NextResponse("Não foi possível gerar o arquivo. Confira o período (até 1 ano).", { status: 400 });
  const d = data as Dados;
  const rep = identificacaoRep();
  const cpfDe = new Map(d.funcionarios.map((f) => [f.id, f.cpf]));
  const emp = { razaoSocial: d.empresa.razao_social, cnpj: d.empresa.cnpj };

  let texto: string;
  let nome: string;
  if (tipo === "afd") {
    const marcacoes = d.marcacoes.map((m) => ({
      nsr: m.nsr,
      dh: m.dh,
      cpf: cpfDe.get(m.funcionario_id) ?? "",
      dhGravacao: m.dh_gravacao,
      coletor: m.coletor,
      offline: m.offline,
      hash: m.hash,
    }));
    const problema = conferirCadeia(marcacoes);
    if (problema !== null) console.error(`[fiscalizacao] cadeia AFD divergente na empresa ${empresa.empresa_id}, NSR ${problema}`);
    texto = gerarAfd({ empresa: emp, inpi: rep.inpi, documentoDesenvolvedor: rep.documento, inicio: de, fim: ate, geradoEm: d.gerado_em, marcacoes });
    nome = nomeArquivoAfd(rep.inpi, emp.cnpj);
  } else {
    texto = gerarAej({
      empresa: emp,
      inicio: de,
      fim: ate,
      geradoEm: d.gerado_em,
      inpi: rep.inpi,
      programa: { nome: "Ponto.IA", versao: rep.versao, documentoDesenvolvedor: rep.documento, razaoDesenvolvedor: rep.nome, emailDesenvolvedor: rep.email },
      funcionarios: d.funcionarios,
      jornadas: d.jornadas,
      marcacoes: d.marcacoes.map((m) => ({ funcionario_id: m.funcionario_id, dia: m.dia, dh: m.dh, tipo: m.tipo, desconsiderada: m.desconsiderada })),
      incluidas: d.incluidas,
      ausencias: d.ausencias,
      banco: d.banco,
    });
    nome = nomeArquivoAej(emp.cnpj, de, ate);
  }

  return new NextResponse(new Uint8Array(bytesLatin1(texto)), {
    headers: {
      "Content-Type": "text/plain; charset=ISO-8859-1",
      "Content-Disposition": `attachment; filename="${nome}"`,
      "Cache-Control": "no-store",
    },
  });
}
