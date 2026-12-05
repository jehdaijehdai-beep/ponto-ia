/**
 * Escala de folgas: estado de cada dia e conferência das regras do mês.
 * Regras (EC 141/2026, Portaria MTE 2.041/2026, skill escala-5x2-ec141):
 *  - folgas por semana (seg–dom): 1 até 15/12/2026, 2 a partir de 16/12/2026 (regra pela data do domingo da semana);
 *    com acordo/convenção (regime compensatório): ao menos 1 por semana e a média do mês;
 *  - no máximo 6 dias seguidos de trabalho (CF art. 7º §2º; Portaria art. 4º §3º);
 *  - domingos: comércio, folga ao menos 1x a cada 3 semanas (Portaria art. 5º §4º);
 *    demais atividades, preferencialmente 1x a cada 4 (§5º).
 * Funções puras, testadas em __tests__/escala.test.ts.
 */
import { jornadaVigente, type JornadaRegistro } from "./jornada";
import { faseNaData } from "./regras";

export type EstadoDia = "trabalho" | "folga_fixa" | "folga_escala" | "sem_jornada";

const iso = (ano: number, mes: number, dia: number) => `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
export const diasNoMes = (ano: number, mes: number) => new Date(Date.UTC(ano, mes, 0)).getUTCDate();
const diaSemana = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay(); // 0 = domingo
function somar(d: string, n: number) {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}

/** Estado de um dia: folga fixa (dia sem horário na jornada), folga da escala, trabalho ou sem jornada. */
export function estadoDoDia(jornadas: JornadaRegistro[], folgasEscala: Set<string>, data: string): EstadoDia {
  const j = jornadaVigente(jornadas, data);
  if (!j) return "sem_jornada";
  if (!j.dias[(diaSemana(data) + 6) % 7]) return "folga_fixa";
  return folgasEscala.has(data) ? "folga_escala" : "trabalho";
}

export type ConferenciaEscala = {
  conforme: boolean;
  folgas: number;
  folgasExigidas: number;
  maiorSequencia: number;
  domingosFolga: number;
  erros: string[];
  alertas: string[];
};

/**
 * Confere o mês de um funcionário.
 * `folgas`: conjunto de datas AAAA-MM-DD de folga (fixas + escala) cobrindo o mês e, se possível, as 3 semanas anteriores
 * (para a regra dos domingos e a sequência de dias que vem do mês anterior).
 */
export function conferirEscala(o: {
  ano: number;
  mes: number;
  folgas: Set<string>;
  atividade: "comercio" | "outras";
  regimeCompensatorioCct?: boolean;
  /** Dias em que a pessoa não tinha jornada (antes de começar a valer): ficam fora das contas. */
  semJornada?: Set<string>;
}): ConferenciaEscala {
  const n = diasNoMes(o.ano, o.mes);
  const primeiro = iso(o.ano, o.mes, 1);
  const ultimo = iso(o.ano, o.mes, n);
  const dias = Array.from({ length: n }, (_, i) => iso(o.ano, o.mes, i + 1));
  const erros: string[] = [];
  const alertas: string[] = [];
  const br = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

  const semJornada = o.semJornada ?? new Set<string>();
  const comJornada = dias.filter((d) => !semJornada.has(d));
  const folgasMes = comJornada.filter((d) => o.folgas.has(d)).length;
  // Média de 2 folgas por semana no mês: regra do regime compensatório por convenção coletiva (CF art. 7º, § 2º).
  // Sem convenção, vale a regra de cada semana (abaixo); a semana partida do fim do mês é conferida no mês seguinte.
  const exigidas = Math.ceil(comJornada.reduce((t, d) => t + faseNaData(d).repousosSemana / 7, 0) - 1e-9);
  if (o.regimeCompensatorioCct && folgasMes < exigidas) erros.push(`Faltam ${exigidas - folgasMes} folga(s) no mês (${folgasMes} de ${exigidas}).`);

  // Semanas seg–dom inteiras dentro do mês.
  const curtas: string[] = [];
  const semFolga: string[] = [];
  for (let seg = dias.find((d) => diaSemana(d) === 1)!; somar(seg, 6) <= ultimo; seg = somar(seg, 7)) {
    const semana = Array.from({ length: 7 }, (_, k) => somar(seg, k));
    if (semana.some((d) => semJornada.has(d))) continue; // semana em que a jornada ainda não valia inteira
    const qtd = semana.filter((d) => o.folgas.has(d)).length;
    const exigidasSemana = faseNaData(semana[6]).repousosSemana;
    if (qtd === 0) semFolga.push(br(seg));
    else if (qtd < exigidasSemana && !o.regimeCompensatorioCct) curtas.push(`${br(seg)} (${qtd} folga)`);
  }
  if (semFolga.length) erros.push(`Semana sem nenhuma folga: ${semFolga.join(", ")}. Toda semana precisa de folga (CF art. 7º, XV).`);
  if (curtas.length)
    erros.push(`Semanas com menos de 2 folgas: ${curtas.join(", ")}. Sem acordo/convenção coletiva, cada semana precisa de 2 folgas a partir de 16/12/2026 (CF art. 7º §2º).`);

  // Dias seguidos de trabalho (conta também o fim do mês anterior, se informado).
  let seq = 0;
  let maior = 0;
  let inicioMaior = "";
  let inicio = "";
  for (let d = somar(primeiro, -6); d <= ultimo; d = somar(d, 1)) {
    if (o.folgas.has(d) || semJornada.has(d)) seq = 0;
    else {
      if (seq === 0) inicio = d;
      seq++;
      if (d >= primeiro && seq > maior) {
        maior = seq;
        inicioMaior = inicio;
      }
    }
  }
  if (maior > 6) erros.push(`${maior} dias seguidos sem folga a partir de ${br(inicioMaior)}: o máximo são 6 dias de trabalho seguidos (Portaria art. 4º §3º).`);

  // Domingos: sequência de domingos sem folga (com até 3 semanas anteriores).
  const limite = o.atividade === "comercio" ? 3 : 4;
  let domingo = somar(dias.find((d) => diaSemana(d) === 0)!, -7 * (limite - 1));
  let sem = 0;
  let pior: string[] = [];
  let atual: string[] = [];
  for (; domingo <= ultimo; domingo = somar(domingo, 7)) {
    if (o.folgas.has(domingo) || semJornada.has(domingo)) {
      sem = 0;
      atual = [];
    } else {
      sem++;
      atual.push(domingo);
      if (sem >= limite && domingo >= primeiro && atual.length > pior.length) pior = [...atual];
    }
  }
  const domingosFolga = dias.filter((d) => diaSemana(d) === 0 && o.folgas.has(d)).length;
  if (pior.length) {
    const texto = `${pior.length} domingos seguidos sem folga (${pior.map(br).join(", ")}).`;
    if (o.atividade === "comercio") erros.push(`${texto} No comércio, a folga cai no domingo ao menos 1x a cada 3 semanas (Portaria art. 5º §4º).`);
    else alertas.push(`${texto} Demais atividades: folga no domingo preferencialmente 1x a cada 4 semanas (Portaria art. 5º §5º).`);
  }

  return { conforme: erros.length === 0, folgas: folgasMes, folgasExigidas: exigidas, maiorSequencia: maior, domingosFolga, erros, alertas };
}
