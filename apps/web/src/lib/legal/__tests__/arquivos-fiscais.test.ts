import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { codigoHorario, duracaoJornada, gerarAej, indiceSemana, type DadosAej } from "../aej";
import { conferirCadeia, gerarAfd, hashTipo7, nomeArquivoAfd, registroCabecalho, registroMarcacao, registroTrailer, type DadosAfd, type MarcacaoAfd } from "../afd";
import { ASSINATURA_P7S, bytesLatin1, campoA, campoN, crc16Kermit, textoLatin1 } from "../comum";

describe("peças comuns", () => {
  it("CRC-16/KERMIT bate com o exemplo do anexo", () => {
    expect(crc16Kermit("123456789")).toBe("2189");
  });
  it("campos de tamanho fixo", () => {
    expect(campoA("Ação", 6)).toBe("Ação  ");
    expect(campoA("abcdef", 3)).toBe("abc");
    expect(campoN(42, 5)).toBe("00042");
    expect(campoN("", 3)).toBe("   ");
    expect(() => campoN("123456", 3)).toThrow();
  });
  it("texto fica no ISO 8859-1 e sem separadores", () => {
    expect(textoLatin1("José | Ltda\n😀")).toBe("José   Ltda ?");
    expect(bytesLatin1("é").length).toBe(1);
  });
});

const sha = (s: string) => createHash("sha256").update(s, "latin1").digest("hex");

function cadeia(): MarcacaoAfd[] {
  const base = [
    { nsr: 1, dh: "2026-12-01T08:00:00-0300", cpf: "52998224725", dhGravacao: "2026-12-01T08:00:00-0300", coletor: "02", offline: false },
    { nsr: 2, dh: "2026-12-01T12:00:00-0300", cpf: "52998224725", dhGravacao: "2026-12-01T13:05:00-0300", coletor: "02", offline: true },
  ];
  const out: MarcacaoAfd[] = [];
  for (const m of base) out.push({ ...m, hash: hashTipo7(m, out.at(-1)?.hash ?? null) });
  return out;
}

const dadosAfd = (marcacoes = cadeia()): DadosAfd => ({
  empresa: { razaoSocial: "Padaria São João Ltda", cnpj: "98.765.432/0001-98" },
  inpi: "12345",
  documentoDesenvolvedor: "11222333000181",
  inicio: "2026-12-01",
  fim: "2026-12-31",
  geradoEm: "2026-12-04T10:00:00-0300",
  marcacoes,
});

describe("AFD", () => {
  it("cabeçalho com 302 posições, versão 004 e CRC do próprio registro", () => {
    const r = registroCabecalho(dadosAfd());
    expect(r).toHaveLength(302);
    expect(r.slice(0, 10)).toBe("0000000001");
    expect(r[10]).toBe("1");
    expect(r.slice(11, 25)).toBe("98765432000198");
    expect(r.slice(189, 206)).toBe("00000000000012345");
    expect(r.slice(206, 216)).toBe("2026-12-01");
    expect(r.slice(250, 253)).toBe("004");
    expect(r.slice(298)).toBe(crc16Kermit(r.slice(0, 298)));
  });

  it("tipo 7 com 137 posições e hash conforme o anexo", () => {
    const [m1, m2] = cadeia();
    const r = registroMarcacao(m2);
    expect(r).toHaveLength(137);
    expect(r.slice(0, 10)).toBe("0000000027");
    expect(r.slice(34, 46)).toBe("052998224725");
    expect(r.slice(70, 73)).toBe("021");
    expect(m1.hash).toBe(sha("0000000017" + "2026-12-01T08:00:00-0300" + "052998224725" + "2026-12-01T08:00:00-0300" + "02" + "0"));
    expect(m2.hash).toBe(sha("0000000027" + "2026-12-01T12:00:00-0300" + "052998224725" + "2026-12-01T13:05:00-0300" + "02" + "1" + m1.hash));
  });

  it("confere a cadeia e aponta o registro adulterado", () => {
    const c = cadeia();
    expect(conferirCadeia(c)).toBeNull();
    expect(conferirCadeia([c[1]])).toBeNull(); // o anterior não está no arquivo
    expect(conferirCadeia([c[0], { ...c[1], dh: "2026-12-01T11:00:00-0300" }])).toBe(2);
  });

  it("trailer e arquivo completo", () => {
    expect(registroTrailer(2)).toBe("999999999" + "000000000".repeat(5) + "000000002" + "9");
    const arquivo = gerarAfd(dadosAfd([...cadeia()].reverse()));
    const linhas = arquivo.split("\r\n");
    expect(linhas.at(-1)).toBe("");
    expect(linhas).toHaveLength(6);
    expect(linhas[1].slice(0, 9)).toBe("000000001"); // ordenado por NSR
    expect(linhas[4]).toBe(ASSINATURA_P7S);
    expect(ASSINATURA_P7S).toHaveLength(100);
    expect(arquivo.includes("\n\n")).toBe(false);
  });

  it("nome do arquivo", () => {
    expect(nomeArquivoAfd("12345", "98.765.432/0001-98")).toBe("AFD0000000000001234598765432000198REP_P.txt");
  });
});

describe("AEJ", () => {
  it("dia da semana no padrão da jornada (segunda = 0)", () => {
    expect(indiceSemana("2026-12-07")).toBe(0);
    expect(indiceSemana("2026-12-06")).toBe(6);
  });

  it("duração com hora noturna reduzida", () => {
    expect(duracaoJornada({ entrada: "08:00", saida_intervalo: "12:00", volta_intervalo: "13:00", saida: "17:00" })).toBe(480);
    // 22h às 5h = 420 min noturnos = 480 min reduzidos
    expect(duracaoJornada({ entrada: "22:00", saida: "05:00" })).toBe(480);
    expect(codigoHorario({ entrada: "08:00", saida_intervalo: "12:00", volta_intervalo: "13:00", saida: "17:00" })).toBe("0800-1200-1300-1700");
  });

  const dadosAej = (): DadosAej => ({
    empresa: { razaoSocial: "Padaria São João Ltda", cnpj: "98765432000198" },
    inicio: "2026-12-01",
    fim: "2026-12-31",
    geradoEm: "2026-12-04T10:00:00-0300",
    inpi: "12345",
    programa: { nome: "Ponto.IA", versao: "1.0", documentoDesenvolvedor: "11222333000181", razaoDesenvolvedor: "Dev Ltda", emailDesenvolvedor: "contato@exemplo.com" },
    funcionarios: [{ id: "f1", nome: "Ana Lima", cpf: "52998224725" }],
    jornadas: [
      {
        funcionario_id: "f1",
        vigente_desde: "2026-01-01",
        criado_em: "2026-01-01T00:00:00Z",
        dias: [
          { entrada: "08:00", saida_intervalo: "12:00", volta_intervalo: "13:00", saida: "17:00" },
          null, null, null, null, null, null,
        ],
      },
    ],
    marcacoes: [
      { funcionario_id: "f1", dia: "2026-12-07", dh: "2026-12-07T08:01:00-0300", tipo: "entrada", desconsiderada: null },
      { funcionario_id: "f1", dia: "2026-12-07", dh: "2026-12-07T08:02:00-0300", tipo: "entrada", desconsiderada: "Batida repetida por engano" },
      { funcionario_id: "f1", dia: "2026-12-07", dh: "2026-12-07T12:00:00-0300", tipo: "saida_almoco", desconsiderada: null },
      { funcionario_id: "f1", dia: "2026-12-07", dh: "2026-12-07T17:00:00-0300", tipo: "saida", desconsiderada: null },
    ],
    incluidas: [{ funcionario_id: "f1", dia: "2026-12-07", dh: "2026-12-07T13:00:00-0300", tipo: "volta_almoco", motivo: "Esqueceu de bater a volta" }],
    ausencias: [{ funcionario_id: "f1", data: "2026-12-08", tipo: 2 }],
    banco: [{ funcionario_id: "f1", data: "2026-12-07", minutos: 15 }, { funcionario_id: "f1", data: "2026-12-09", minutos: -30 }],
  });

  it("monta os registros na ordem, com pares E/S, fonte e trailer", () => {
    const linhas = gerarAej(dadosAej()).split("\r\n");
    expect(linhas[0]).toBe("01|1|98765432000198|||Padaria São João Ltda|2026-12-01|2026-12-31|2026-12-04T10:00:00-0300|002");
    expect(linhas[1]).toBe("02|1|3|00000000000012345");
    expect(linhas[2]).toBe("03|1|52998224725|Ana Lima");
    expect(linhas[3]).toBe("04|0800-1200-1300-1700|480|0800|1200|1300|1700");
    expect(linhas.slice(4, 9)).toEqual([
      "05|1|2026-12-07T08:01:00-0300|1|E|1|O|0800-1200-1300-1700|",
      "05|1|2026-12-07T08:02:00-0300|1|D|1|O||Batida repetida por engano",
      "05|1|2026-12-07T12:00:00-0300|1|S|1|O||",
      "05|1|2026-12-07T13:00:00-0300||E|2|I||Esqueceu de bater a volta",
      "05|1|2026-12-07T17:00:00-0300|1|S|2|O||",
    ]);
    expect(linhas.slice(9, 12)).toEqual(["07|1|3|2026-12-07|15|1", "07|1|2|2026-12-08||", "07|1|3|2026-12-09|30|2"]);
    expect(linhas[12]).toBe("08|Ponto.IA|1.0|1|11222333000181|Dev Ltda|contato@exemplo.com");
    expect(linhas[13]).toBe("99|1|1|1|1|5|0|3|1");
    expect(linhas[14]).toBe(ASSINATURA_P7S);
    expect(linhas[15]).toBe("");
  });

  it("dia de folga com batida usa o horário da jornada; sem jornada usa LIVRE", () => {
    const d = dadosAej();
    d.funcionarios.push({ id: "f2", nome: "Bruno", cpf: "11144477735" });
    d.marcacoes = [
      { funcionario_id: "f1", dia: "2026-12-12", dh: "2026-12-12T08:00:00-0300", tipo: "entrada", desconsiderada: null },
      { funcionario_id: "f2", dia: "2026-12-12", dh: "2026-12-12T09:00:00-0300", tipo: "entrada", desconsiderada: null },
    ];
    d.incluidas = [];
    const texto = gerarAej(d);
    expect(texto).toContain("05|1|2026-12-12T08:00:00-0300|1|E|1|O|0800-1200-1300-1700|");
    expect(texto).toContain("04|LIVRE|0|0000|0000");
    expect(texto).toContain("05|2|2026-12-12T09:00:00-0300|1|E|1|O|LIVRE|");
  });
});
