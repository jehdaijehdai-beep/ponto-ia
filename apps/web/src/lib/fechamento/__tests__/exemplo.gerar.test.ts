import { writeFileSync } from "node:fs";
import { it } from "vitest";
import { gerarPdfFechamento } from "../pdf";
import type { DadosFechamento } from "../dados";

it.skipIf(!process.env.GERAR_EXEMPLO)("gera PDF de exemplo", async () => {
  const dias = Array.from({ length: 30 }, (_, i) => {
    const d = `2026-11-${String(i + 1).padStart(2, "0")}`;
    const dow = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (dow === 0 || dow === 6) return { data: d, entrada: "", saidaAlmoco: "", voltaAlmoco: "", saida: "", trabalhadoMin: 0, extraMin: 0, extraRepousoMin: 0, devidoMin: 0, ocorrencia: "Folga" };
    if (i === 19) return { data: d, entrada: "", saidaAlmoco: "", voltaAlmoco: "", saida: "", trabalhadoMin: 0, extraMin: 0, extraRepousoMin: 0, devidoMin: 0, ocorrencia: "Feriado: Dia Nacional de Zumbi e da Consciência Negra" };
    if (i === 23) return { data: d, entrada: "07:58", saidaAlmoco: "12:00", voltaAlmoco: "13:00", saida: "18:30", trabalhadoMin: 572, extraMin: 92, extraRepousoMin: 0, devidoMin: 0, ocorrencia: "" };
    if (i === 24) return { data: d, entrada: "08:25", saidaAlmoco: "12:00", voltaAlmoco: "13:00", saida: "17:00", trabalhadoMin: 455, extraMin: 0, extraRepousoMin: 0, devidoMin: 25, ocorrencia: "Atraso 25 min" };
    if (i === 25) return { data: d, entrada: "", saidaAlmoco: "", voltaAlmoco: "", saida: "", trabalhadoMin: 0, extraMin: 0, extraRepousoMin: 0, devidoMin: 0, ocorrencia: "Atestado médico" };
    return { data: d, entrada: "08:03", saidaAlmoco: "12:00", voltaAlmoco: "13:01", saida: "17:04", trabalhadoMin: 480, extraMin: 0, extraRepousoMin: 0, devidoMin: 0, ocorrencia: "" };
  });
  const f = (nome: string, cargo: string, valor: number | null) => ({ id: nome, nome, cpf: "***.982.247-**", cargo, filial: "Matriz Centro", previstoMin: 9600, trabalhadoMin: 9547, extraMin: 92, extraRepousoMin: 360, noturnoMin: 0, devidoMin: 25, faltasJustificadas: 1, faltasInjustificadas: 0, atrasos: 1, atrasoMin: 25, incompletos: [], bancoAnteriorMin: 130, bancoMovimentoMin: 427, bancoAtualMin: 557, bancoPagoMin: 0, valorFolha: valor, dias });
  const d: DadosFechamento = {
    empresa: { razaoSocial: "Padaria Aurora Ltda", cnpj: "11222333000181" },
    competencia: "2026-11",
    regras: { atividade: "comercio", tolerancia_marcacao_min: 5, tolerancia_dia_min: 10, destino_saldo: "banco", prazo_banco: "6m", perc_extra_util: 50, perc_extra_repouso: 100, norma_coletiva_8h24: false, regime_compensatorio_cct: false, regra_8h24_stf: false, divisor_convencao: null, inicio_apuracao: "2026-01-01", calculo_dsr: "portaria" },
    funcionarios: [f("João Pereira da Silva", "Padeiro", 150.5), f("Maria Aparecida Souza", "Atendente", null)],
    tratamentosPendentes: 1,
    ajustesPendentes: 0,
    semJornadaComBatidas: [],
  };
  const bytes = await gerarPdfFechamento(d, { codigo: "7f3ac91e0b2d4e6f8a1c3b5d7e9f0a2b", urlValidacao: "https://ponto-ia-eight.vercel.app/fechamento/7f3ac91e0b2d4e6f8a1c3b5d7e9f0a2b", geradoEm: new Date(), versao: 1 });
  writeFileSync(process.env.GERAR_EXEMPLO!, bytes);
});
