/**
 * Gerador automático de escala de folgas (sugestão; a pessoa revisa na grade).
 *  - Completa as folgas que faltam em cada semana (seg–dom): 1 até 15/12/2026, 2 a partir de 16/12/2026.
 *  - Revezamento de domingos: cada funcionário folga 1 domingo a cada `limite` semanas (3 no comércio, 4 nas
 *    demais), desencontrado dos colegas (posição na lista + número absoluto da semana), para manter cobertura.
 *  - As demais folgas vão para os dias com MENOS gente de folga (cobertura), preferindo emendar com outra folga.
 *  - Nunca deixa passar de 6 dias seguidos de trabalho (conta o fim do mês anterior). Dia sem jornada
 *    (antes da jornada começar a valer) não conta como dia trabalhado.
 *  - Média de 2 folgas por semana no mês: só no regime compensatório por convenção coletiva (CF art. 7º, § 2º),
 *    e só nos dias com jornada. Sem convenção, vale a regra de cada semana.
 *  - Não mexe em folgas já marcadas nem sugere folga antes de `desde` (dias que já passaram).
 *  - A semana que termina no mês seguinte é completada quando o mês seguinte for gerado.
 * Função pura, testada em __tests__/gerador.test.ts.
 */
import type { EstadoDia } from "./escala";
import { faseNaData } from "./regras";

export type FuncionarioGerador = {
  id: string;
  /** Estado do dia sem as folgas que o gerador vai criar (trabalho = pode receber folga). */
  estado: (data: string) => EstadoDia;
  /** Folgas já existentes (fixas + escala), cobrindo o mês e ao menos 3 semanas antes. */
  folgas: Set<string>;
};

const somar = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const dow = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
/** Número absoluto da semana (segundas desde 05/01/1970), para o revezamento continuar de um mês para o outro. */
const semanaAbsoluta = (segunda: string) => Math.round((Date.parse(`${segunda}T12:00:00Z`) - Date.parse("1970-01-05T12:00:00Z")) / (7 * 86400000));

export function gerarEscala(o: {
  ano: number;
  mes: number;
  desde: string;
  atividade: "comercio" | "outras";
  funcionarios: FuncionarioGerador[];
  regimeCompensatorioCct?: boolean;
}): { funcionario_id: string; data: string }[] {
  const n = new Date(Date.UTC(o.ano, o.mes, 0)).getUTCDate();
  const primeiro = `${o.ano}-${String(o.mes).padStart(2, "0")}-01`;
  const ultimo = `${o.ano}-${String(o.mes).padStart(2, "0")}-${String(n).padStart(2, "0")}`;
  const limite = o.atividade === "comercio" ? 3 : 4;
  const folgas = o.funcionarios.map((f) => new Set(f.folgas));
  /** Folga ou dia sem jornada: os dois interrompem a contagem de dias seguidos de trabalho. */
  const descansa = (i: number, d: string) => folgas[i].has(d) || o.funcionarios[i].estado(d) === "sem_jornada";
  const novas: { funcionario_id: string; data: string }[] = [];
  const cobertura = new Map<string, number>();
  for (let d = primeiro; d <= ultimo; d = somar(d, 1)) cobertura.set(d, folgas.filter((s) => s.has(d)).length);

  // Sem nenhuma folga registrada nas 3 semanas antes do mês, o histórico é desconhecido: a contagem de
  // dias seguidos começa no dia 1º (senão todos receberiam folga no mesmo dia). A tela de conferência avisa a virada.
  const inicioContagem = folgas.map((s) => {
    for (let d = somar(primeiro, -21); d < primeiro; d = somar(d, 1)) if (s.has(d)) return somar(primeiro, -21);
    return primeiro;
  });
  const pode = (i: number, d: string) => d >= primeiro && d <= ultimo && d >= o.desde && !folgas[i].has(d) && o.funcionarios[i].estado(d) === "trabalho";
  const marcar = (i: number, d: string) => {
    folgas[i].add(d);
    cobertura.set(d, (cobertura.get(d) ?? 0) + 1);
    novas.push({ funcionario_id: o.funcionarios[i].id, data: d });
  };
  /** Desfaz uma folga criada NESTA geração (nunca mexe nas já existentes). */
  const desmarcar = (i: number, d: string) => {
    const k = novas.findIndex((x) => x.funcionario_id === o.funcionarios[i].id && x.data === d);
    if (k < 0) return false;
    novas.splice(k, 1);
    folgas[i].delete(d);
    cobertura.set(d, (cobertura.get(d) ?? 1) - 1);
    return true;
  };
  // Semanas seg–dom que tocam o mês.
  let segunda = somar(primeiro, -((dow(primeiro) + 6) % 7));
  for (; segunda <= ultimo; segunda = somar(segunda, 7)) {
    const semana = Array.from({ length: 7 }, (_, k) => somar(segunda, k));
    const domingo = semana[6];
    // Semana que termina no mês seguinte: fica para o próximo mês (lá a semana aparece inteira).
    // Aqui só vale a garantia dos 6 dias seguidos, mais abaixo.
    if (domingo > ultimo) continue;
    const exigidas = faseNaData(domingo).repousosSemana;
    const abs = semanaAbsoluta(segunda);

    o.funcionarios.forEach((_, i) => {
      let falta = exigidas - semana.filter((d) => folgas[i].has(d)).length;
      // Domingo: vez dele no revezamento, ou já são (limite − 1) domingos seguidos trabalhados (obrigatório).
      if (pode(i, domingo)) {
        let trabalhados = 0;
        for (let k = 1; k < limite && somar(domingo, -7 * k) >= inicioContagem[i] && !descansa(i, somar(domingo, -7 * k)); k++) trabalhados++;
        const obrigatorio = trabalhados >= limite - 1;
        if (falta > 0 && ((abs + i) % limite === 0 || obrigatorio)) {
          marcar(i, domingo);
          falta--;
        } else if (falta <= 0 && obrigatorio) {
          // Semana já completa: troca uma folga sugerida agora (não as existentes) pelo domingo.
          const trocavel = semana.slice(0, 6).find((d) => desmarcar(i, d));
          marcar(i, domingo);
          if (!trocavel) falta--; // sem troca possível: fica com uma folga a mais nesta semana
        }
      }
      while (falta > 0) {
        const candidatos = semana.slice(0, 6).filter((d) => pode(i, d));
        if (!candidatos.length) break;
        let ultima = somar(segunda, -1);
        for (let k = 0; k < 14 && !descansa(i, ultima) && ultima >= inicioContagem[i]; k++) ultima = somar(ultima, -1);
        const passaDe6 = (d: string) => !semana.some((x) => x < d && folgas[i].has(x)) && (Date.parse(d) - Date.parse(ultima)) / 86400000 > 7;
        const pontos = (d: string, k: number) =>
          (passaDe6(d) ? 100 : 0) + // não deixar mais de 6 dias seguidos desde a última folga
          (cobertura.get(d) ?? 0) * 10 - // menos gente de folga no dia
          (folgas[i].has(somar(d, -1)) || folgas[i].has(somar(d, 1)) ? 3 : 0) + // emenda com outra folga
          ((k + i) % 6) * 0.01; // desempate diferente para cada funcionário
        const escolhido = candidatos.map((d) => ({ d, p: pontos(d, semana.indexOf(d)) })).sort((a, b) => a.p - b.p)[0].d;
        marcar(i, escolhido);
        falta--;
      }
    });
  }

  // Total do mês pela média (2 × dias/7, arredondado para cima — mesmo critério da conferência e da skill):
  // o que faltar vai para os dias livres com menos gente de folga (normalmente a semana partida do fim do mês).
  // Só no regime compensatório (convenção coletiva) e contando só os dias em que a pessoa tem jornada.
  o.funcionarios.forEach((_, i) => {
    if (!o.regimeCompensatorioCct) return;
    if (o.funcionarios[i].estado(ultimo) === "sem_jornada") return;
    const comJornada = Array.from({ length: n }, (_, k) => somar(primeiro, k)).filter((d) => o.funcionarios[i].estado(d) !== "sem_jornada");
    const exigidasMes = Math.ceil(comJornada.reduce((t, d) => t + faseNaData(d).repousosSemana / 7, 0) - 1e-9);
    let noMes = Array.from({ length: n }, (_, k) => somar(primeiro, k)).filter((d) => folgas[i].has(d)).length;
    while (noMes < exigidasMes) {
      const livres = Array.from({ length: n }, (_, k) => somar(primeiro, k)).filter((d) => pode(i, d));
      if (!livres.length) break;
      marcar(i, livres.sort((x, y) => (cobertura.get(x) ?? 0) - (cobertura.get(y) ?? 0) || (y < x ? -1 : 1))[0]);
      noMes++;
    }
  });

  // Garantia final: nenhuma sequência de mais de 6 dias de trabalho dentro do mês.
  // A folga extra vai para o dia (dentro da janela de 7 dias) com menos gente de folga, para não esvaziar a equipe.
  o.funcionarios.forEach((_, i) => {
    for (let d = primeiro; d <= ultimo; d = somar(d, 1)) {
      if (descansa(i, d)) continue;
      let run = 1;
      for (let x = somar(d, -1); !descansa(i, x) && x >= inicioContagem[i] && run <= 14; x = somar(x, -1)) run++;
      if (run <= 6) continue;
      const janela = Array.from({ length: 7 }, (_, k) => somar(d, -k)).filter((x) => pode(i, x));
      if (!janela.length) continue;
      const alvo = janela.sort((x, y) => (cobertura.get(x) ?? 0) - (cobertura.get(y) ?? 0) || (y < x ? -1 : 1))[0];
      marcar(i, alvo);
    }
  });

  return novas;
}
