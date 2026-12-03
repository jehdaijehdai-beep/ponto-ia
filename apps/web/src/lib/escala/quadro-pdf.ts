/**
 * Quadro mensal da escala de revezamento (domingos e folgas), por filial, para afixar e apresentar
 * à fiscalização (Portaria MTE 2.041/2026, art. 5º §2º). Gerado na hora, a partir da escala.
 */
import { PDFDocument } from "pdf-lib";
import type { EstadoDia } from "@/lib/jornada/escala";
import { A4_DEITADO, COR, Escritor, formatarCnpj, MARGEM, nomeCompetencia, type Coluna } from "@/lib/fechamento/pdf";

export type DadosQuadro = {
  empresa: { razaoSocial: string; cnpj: string };
  filial: { nome: string; endereco: string };
  competencia: string; // AAAA-MM
  atividade: "comercio" | "outras";
  dias: string[]; // todas as datas do mês
  funcionarios: { nome: string; cargo: string; estados: EstadoDia[] }[];
  geradoEm: Date;
};

export async function gerarQuadroDomingos(d: DadosQuadro): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const competencia = nomeCompetencia(d.competencia);
  doc.setTitle(`Escala de revezamento — ${competencia} — ${d.filial.nome}`);
  doc.setAuthor("Ponto.IA");
  doc.setCreator("Ponto.IA");
  doc.setProducer("Ponto.IA");
  doc.setCreationDate(d.geradoEm);
  doc.setModificationDate(d.geradoEm);
  const e = new Escritor(doc);
  await e.iniciar();
  const domingos = d.dias.map((x, i) => ({ x, i })).filter(({ x }) => new Date(`${x}T12:00:00Z`).getUTCDay() === 0);
  const ehFolga = (s: EstadoDia) => s === "folga_fixa" || s === "folga_escala";

  const cabecalho = () => {
    e.texto("Escala de revezamento — domingos e folgas", { tamanho: 15, negrito: true });
    e.texto(competencia, { x: MARGEM, tamanho: 12, negrito: true, maxLargura: e.largura, alinhar: "dir" });
    e.pular(17);
    e.texto(`${d.empresa.razaoSocial} · CNPJ ${formatarCnpj(d.empresa.cnpj)} · ${d.filial.nome}${d.filial.endereco ? ` · ${d.filial.endereco}` : ""}`, { tamanho: 9, cor: COR.suave, maxLargura: e.largura });
    e.pular(13);
    e.texto(
      d.atividade === "comercio"
        ? "Comércio: folga em domingo ao menos 1 vez a cada 3 semanas (Portaria MTE 2.041/2026, art. 5º §4º). 2 folgas por semana a partir de 16/12/2026 (EC 141/2026)."
        : "Demais atividades: folga em domingo preferencialmente 1 vez a cada 4 semanas (Portaria MTE 2.041/2026, art. 5º §5º). 2 folgas por semana a partir de 16/12/2026.",
      { tamanho: 8, cor: COR.suave, maxLargura: e.largura },
    );
    e.pular(18);
  };

  e.novaPagina(A4_DEITADO);
  cabecalho();
  const largDomingo = 52;
  const largFolgas = 210;
  const larguraNome = e.largura - largDomingo * domingos.length - largFolgas - 40;
  const colunas: Coluna[] = [
    { titulo: "Funcionário (cargo)", largura: larguraNome },
    ...domingos.map(({ x }) => ({ titulo: `Dom ${x.slice(8, 10)}/${x.slice(5, 7)}`, largura: largDomingo, alinhar: "dir" as const })),
    { titulo: "Folgas", largura: 40, alinhar: "dir" },
    { titulo: "Dias de folga no mês", largura: largFolgas },
  ];
  e.tabela(
    colunas,
    d.funcionarios.map((f) => {
      const semJornada = f.estados.every((s) => s === "sem_jornada");
      const diasFolga = d.dias.filter((_, i) => ehFolga(f.estados[i])).map((x) => x.slice(8, 10));
      return {
        celulas: [
          f.cargo ? `${f.nome} (${f.cargo})` : f.nome,
          ...domingos.map(({ i }) => (semJornada ? "" : ehFolga(f.estados[i]) ? "FOLGA" : "trabalha")),
          semJornada ? "" : String(diasFolga.length),
          semJornada ? "sem jornada cadastrada" : diasFolga.join(", "),
        ],
      };
    }),
    { tamanho: 8, alturaLinha: 16, tamanhoPagina: A4_DEITADO, aoQuebrar: cabecalho },
  );

  if (e.y < MARGEM + 90) e.novaPagina(A4_DEITADO);
  e.pular(14);
  const resumo = domingos.map(({ x, i }) => `${x.slice(8, 10)}/${x.slice(5, 7)}: ${d.funcionarios.filter((f) => ehFolga(f.estados[i])).length} de folga`).join(" · ");
  e.texto(`Domingos — ${resumo}`, { tamanho: 8.5, negrito: true, maxLargura: e.largura });
  e.pular(14);
  e.paragrafo(
    "Quadro organizado mensalmente e sujeito à fiscalização (Portaria MTE 2.041/2026, art. 5º §2º). Folgas fixas vêm da jornada contratual; as demais, da escala do mês. Alterações posteriores devem ser comunicadas ao empregado e refletidas em novo quadro.",
    { tamanho: 8, cor: COR.suave, entrelinha: 11 },
  );
  e.pular(34);
  e.pagina.drawLine({ start: { x: MARGEM, y: e.y }, end: { x: MARGEM + 260, y: e.y }, thickness: 0.6, color: COR.suave });
  e.pular(11);
  e.texto(`${d.empresa.razaoSocial} — responsável`, { tamanho: 8, cor: COR.suave });

  const geradoEm = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(d.geradoEm);
  const paginas = doc.getPages();
  paginas.forEach((p, i) => {
    p.drawText(e.limpar(`${d.filial.nome} · ${competencia} · gerado em ${geradoEm} · página ${i + 1} de ${paginas.length}`), { x: MARGEM, y: 20, size: 7, font: e.normal, color: COR.suave });
    const dir = "Ponto.IA · Portaria MTE 2.041/2026";
    p.drawText(dir, { x: p.getWidth() - MARGEM - e.normal.widthOfTextAtSize(dir, 7), y: 20, size: 7, font: e.normal, color: COR.suave });
  });
  return doc.save();
}
