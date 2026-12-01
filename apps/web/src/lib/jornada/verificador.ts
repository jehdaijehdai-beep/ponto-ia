/**
 * Verificador de adequação à EC 141/2026.
 * Reproduz as regras do script `verificar_escala.py` da skill "escala-5x2-ec141"
 * (subcomandos semana/mes/hora) e acrescenta o que a Portaria MTE 2.041/2026 regulou depois
 * (domingos por atividade, máximo de 6 dias seguidos). Resultado para conferência — não substitui
 * o contador/jurídico nem a convenção coletiva.
 */
import { faseNaData, formatarMinutos, formatarReais, LIMITE_ALTA_RENDA, MARCOS, type FaseLegal } from "./regras";

const DIAS = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"] as const;

export type ResultadoVerificacao = {
  conforme: boolean;
  fase: FaseLegal;
  totalMin: number;
  diasTrabalhados: number;
  folgas: number;
  escala: string; // "5x2"
  erros: string[];
  alertas: string[];
};

export type OpcoesSemana = {
  /** Minutos de trabalho de seg a dom (7 valores; 0 = folga). */
  minutosPorDia: number[];
  /** Data de referência (AAAA-MM-DD) — define a fase legal. */
  data: string;
  salarioMensal?: number | null;
  diploma?: boolean;
  /** Existe convenção/acordo coletivo com regime compensatório de repousos (CF art. 7º §2º). */
  regimeCompensatorioCct?: boolean;
  /** Norma coletiva autoriza ampliar a jornada diária na 1ª etapa para distribuir as 42h (EC art. 7º). */
  normaColetiva8h24?: boolean;
};

export function verificarSemana(o: OpcoesSemana): ResultadoVerificacao {
  if (o.minutosPorDia.length !== 7) throw new Error("minutosPorDia precisa de 7 valores (seg..dom)");
  const fase = faseNaData(o.data);
  const erros: string[] = [];
  const alertas: string[] = [];

  const altaRenda = !!o.diploma && (o.salarioMensal ?? 0) >= LIMITE_ALTA_RENDA;
  if (altaRenda) {
    alertas.push(
      `Alta renda (EC art. 8º): diploma superior e remuneração ≥ ${formatarReais(LIMITE_ALTA_RENDA)}. Regras de duração e controle de jornada não se aplicam (salvo liberalidade ou norma coletiva — se a empresa controla o ponto, valem todas as regras: Portaria art. 9º §1º), mas as 2 folgas semanais continuam obrigatórias.`,
    );
  }

  const total = o.minutosPorDia.reduce((a, b) => a + b, 0);
  const trabalhados = o.minutosPorDia.filter((m) => m > 0).length;
  const folgas = 7 - trabalhados;
  const domingoFolga = o.minutosPorDia[6] === 0;
  const escala = `${trabalhados}x${folgas}`;

  // Folgas (CF art. 7º, XV)
  if (folgas < fase.repousosSemana) {
    if (o.regimeCompensatorioCct && folgas >= 1) {
      alertas.push(
        `Escala ${escala} só é válida pelo regime compensatório excepcional (CF art. 7º, § 2º): confira o mês inteiro (média de 2 folgas por semana no mês-calendário e no máximo 6 dias seguidos — Portaria art. 4º §§3º-4º).`,
      );
    } else {
      erros.push(
        `Folgas insuficientes: ${folgas} na semana, exigidas ${fase.repousosSemana} (CF art. 7º, XV). Sem acordo/convenção coletiva com regime compensatório, a escala precisa virar 5x2.`,
      );
    }
  }
  if (folgas >= 1 && !domingoFolga) {
    alertas.push(
      "Domingo não é folga: uma das folgas deve ser preferencialmente no domingo. Monte a escala de revezamento (comércio: domingo de folga ao menos 1x a cada 3 semanas; demais atividades: 1x a cada 4 semanas — Portaria art. 5º §§4º-5º).",
    );
  }

  // Jornada (não se aplica à alta renda)
  if (!altaRenda) {
    const excesso = total - fase.limiteSemanalMin;
    if (excesso > 0) {
      erros.push(
        `Jornada semanal acima do limite: ${formatarMinutos(total)} > ${fase.limiteSemanalMin / 60}h. Excesso de ${formatarMinutos(excesso)}/semana = hora extra (mín. 50%, CF art. 7º, XVI) ou ajuste da escala.`,
      );
    }
    const acimaDia = o.minutosPorDia.map((m, i) => [DIAS[i], m] as const).filter(([, m]) => m > fase.limiteDiarioMin);
    if (acimaDia.length) {
      const txt = acimaDia.map(([n, m]) => `${n} (${formatarMinutos(m)})`).join(", ");
      if (fase.limiteSemanalMin === 42 * 60 && total <= fase.limiteSemanalMin) {
        if (!o.normaColetiva8h24) {
          alertas.push(
            `Dias acima de 8h: ${txt}. Na 1ª etapa (42h), distribuir as horas além de 8h/dia exige acordo/convenção coletiva (EC 141, art. 7º) ou acordo de compensação válido.`,
          );
        }
      } else {
        alertas.push(
          `Dias acima de 8h: ${txt}. Só é válido com acordo de compensação/banco de horas (CLT art. 59) e respeitando o limite de 10h/dia; caso contrário, é hora extra.`,
        );
      }
    }
  }

  if (fase.repousosSemana === 1) {
    alertas.push(`Data anterior à vigência da 5x2. Prepare a migração: a nova regra começa em ${brData(MARCOS.inicio5x2)}.`);
  }

  return { conforme: erros.length === 0, fase, totalMin: total, diasTrabalhados: trabalhados, folgas, escala, erros, alertas };
}

export type ResultadoMes = {
  conforme: boolean;
  fase: FaseLegal;
  diasNoMes: number;
  folgasExigidas: number;
  maiorSequencia: number;
  domingosFolga: number;
  domingos: number;
  erros: string[];
  alertas: string[];
};

/** Confere o mês (regime compensatório, sequência máxima e domingos). `folgas` = dias do mês (1..31). */
export function verificarMes(o: {
  ano: number;
  mes: number; // 1..12
  folgas: number[];
  regimeCompensatorioCct?: boolean;
  atividade?: "comercio" | "outras";
}): ResultadoMes {
  const diasNoMes = new Date(Date.UTC(o.ano, o.mes, 0)).getUTCDate();
  const folgas = [...new Set(o.folgas)].sort((a, b) => a - b);
  if (folgas.some((d) => d < 1 || d > diasNoMes)) throw new Error(`Dias de folga fora do mês (1..${diasNoMes})`);
  const ultimo = `${o.ano}-${String(o.mes).padStart(2, "0")}-${String(diasNoMes).padStart(2, "0")}`;
  const fase = faseNaData(ultimo);
  const exigidas = Math.ceil((fase.repousosSemana * diasNoMes) / 7);
  const erros: string[] = [];
  const alertas: string[] = [];

  if (folgas.length < exigidas) erros.push(`Faltam ${exigidas - folgas.length} folga(s) no mês.`);

  let seq = 0;
  let maior = 0;
  for (let d = 1; d <= diasNoMes; d++) {
    if (folgas.includes(d)) seq = 0;
    else maior = Math.max(maior, ++seq);
  }
  if (maior > 6) {
    erros.push(`${maior} dias seguidos sem folga: é obrigatória pelo menos 1 folga a cada no máximo 6 dias seguidos de trabalho (CF art. 7º §2º; Portaria art. 4º §3º).`);
  }

  const diaSemana = (d: number) => new Date(Date.UTC(o.ano, o.mes - 1, d)).getUTCDay(); // 0 = domingo
  const domingos = Array.from({ length: diasNoMes }, (_, i) => i + 1).filter((d) => diaSemana(d) === 0);
  const domFolga = domingos.filter((d) => folgas.includes(d));
  if (domFolga.length === 0) {
    alertas.push(
      o.atividade === "outras"
        ? "Nenhum domingo de folga no mês. Demais atividades: domingo de folga preferencialmente ao menos 1x a cada 4 semanas (Portaria art. 5º §5º)."
        : "Nenhum domingo de folga no mês. Comércio: domingo de folga ao menos 1x a cada 3 semanas (Lei 10.101/2000; Portaria art. 5º §4º).",
    );
  }

  if (fase.repousosSemana === 2 && !o.regimeCompensatorioCct) {
    const curtas: string[] = [];
    // semanas seg-dom inteiramente dentro do mês
    let d = 1;
    while (diaSemana(d) !== 1) d++;
    for (; d + 6 <= diasNoMes; d += 7) {
      const n = Array.from({ length: 7 }, (_, k) => d + k).filter((x) => folgas.includes(x)).length;
      if (n < 2) curtas.push(`${String(d).padStart(2, "0")}/${String(o.mes).padStart(2, "0")} (${n} folga)`);
    }
    if (curtas.length) {
      erros.push(
        `Sem acordo/convenção coletiva, cada semana precisa de 2 folgas. Semanas com menos: ${curtas.join(", ")}. A compensação dentro do mês só vale com norma coletiva (CF art. 7º, § 2º).`,
      );
    }
  }

  return { conforme: erros.length === 0, fase, diasNoMes, folgasExigidas: exigidas, maiorSequencia: maior, domingosFolga: domFolga.length, domingos: domingos.length, erros, alertas };
}

function brData(iso: string) {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}
