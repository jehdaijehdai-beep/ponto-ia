"use client";

import { useMemo, useState, useTransition } from "react";
import { salvarJornada, type EstadoJornada } from "@/app/painel/jornada/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { cargaSemanal, MODELOS, minutosPorDia, NOMES_DIAS, normalizarDias, problemasDeHorario, ROTULO_TIPO, type Dias, type TipoJornada } from "@/lib/jornada/jornada";
import { formatarMinutos, MARCOS } from "@/lib/jornada/regras";
import { verificarSemana } from "@/lib/jornada/verificador";
import { ResultadoVerificacaoView } from "./resultado-verificacao";

type Props = {
  funcionarioId: string;
  inicial: { tipo: TipoJornada; dias: Dias } | null;
  regras: { norma_coletiva_8h24: boolean; regime_compensatorio_cct: boolean };
  hoje: string;
  /** Data que o "Vale a partir de" já traz (padrão: hoje). Sem jornada valendo, o início do cálculo. */
  inicioSugerido?: string;
  /** Meses fechados ("AAAA-MM"): a jornada não pode começar dentro deles. */
  mesesFechados?: string[];
};

const campo = "min-h-11 w-full rounded-lg border border-border bg-card px-2 text-base tabular-nums";

export function FormJornada({ funcionarioId, inicial, regras, hoje, inicioSugerido, mesesFechados = [] }: Props) {
  const [tipo, setTipo] = useState<TipoJornada>(inicial?.tipo ?? "5x2");
  const [dias, setDias] = useState<Dias>(inicial?.dias ?? MODELOS[0].dias);
  // Padrão: vale a partir de hoje, para as outras abas (batidas, escala, banco de horas, Meu ponto) já usarem.
  const [vigente, setVigente] = useState(inicioSugerido ?? hoje);
  const [estado, setEstado] = useState<EstadoJornada>({});
  const [salvando, iniciar] = useTransition();

  // Dia sem intervalo preenchido com 00:00 (ou com a saída no campo do intervalo) já conta certo.
  const normalizados = useMemo(() => normalizarDias(dias), [dias]);
  const porDia = minutosPorDia(normalizados);
  const carga = cargaSemanal(normalizados);
  // Verificação ao vivo: na data de início escolhida e na regra definitiva de 40h.
  const verificacoes = useMemo(() => {
    const opcoes = { minutosPorDia: minutosPorDia(normalizados), regimeCompensatorioCct: regras.regime_compensatorio_cct, normaColetiva8h24: regras.norma_coletiva_8h24 };
    const lista = [{ titulo: `A partir de ${vigente.split("-").reverse().join("/")}`, r: verificarSemana({ ...opcoes, data: vigente }) }];
    if (vigente < MARCOS.inicio5x2) lista.push({ titulo: "A partir de 16/12/2026 (5x2)", r: verificarSemana({ ...opcoes, data: MARCOS.inicio5x2 }) });
    if (vigente < MARCOS.inicio40h) lista.push({ titulo: "A partir de 16/12/2027 (40h)", r: verificarSemana({ ...opcoes, data: MARCOS.inicio40h }) });
    return lista;
  }, [normalizados, vigente, regras]);

  const mudarDia = (i: number, campoNome: "entrada" | "saida_intervalo" | "volta_intervalo" | "saida", valor: string) => {
    setEstado({});
    // Entrada/saída guardam "" enquanto vazias (o cálculo trata como 0); intervalo vazio vira null.
    setDias((atual) =>
      atual.map((d, k) =>
        k === i && d ? { ...d, [campoNome]: campoNome === "entrada" || campoNome === "saida" ? valor : valor || null } : d,
      ) as Dias,
    );
  };
  /** Tira o intervalo do dia. Se a saída estava vazia/00:00 e a hora estava no campo do intervalo, ela vira a saída. */
  const semIntervalo = (i: number) => {
    setEstado({});
    setDias((atual) =>
      atual.map((d, k) => {
        if (k !== i || !d) return d;
        const saidaVazia = !d.saida || d.saida === "00:00";
        const saida = saidaVazia && d.saida_intervalo && d.saida_intervalo !== d.entrada ? d.saida_intervalo : d.saida;
        return { entrada: d.entrada, saida_intervalo: null, volta_intervalo: null, saida };
      }) as Dias,
    );
  };
  const alternarDia = (i: number, trabalha: boolean) => {
    setEstado({});
    setDias((atual) =>
      atual.map((d, k) => (k === i ? (trabalha ? { entrada: "08:00", saida_intervalo: "12:00", volta_intervalo: "13:00", saida: "17:00" } : null) : d)) as Dias,
    );
  };

  return (
    <div className="flex flex-col gap-5">

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Começar de um modelo</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {MODELOS.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setDias(m.dias);
                setTipo(m.tipo);
              }}
              className="min-h-11 cursor-pointer rounded-lg border border-border bg-card px-3 py-2 text-left hover:border-primary hover:bg-muted"
            >
              <span className="block text-sm font-semibold">{m.nome}</span>
              <span className="block text-xs text-muted-foreground">{m.descricao}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Horários de cada dia</legend>
        <div className="flex flex-col divide-y divide-border rounded-lg border border-border">
          {dias.map((d, i) => (
            <div key={i} className="flex flex-col gap-2 p-3">
              <div className="flex items-center gap-2">
                <label className="flex min-h-11 flex-1 cursor-pointer items-center gap-2 text-sm font-semibold">
                  <input type="checkbox" checked={!!d} onChange={(e) => alternarDia(i, e.target.checked)} className="size-5 shrink-0 accent-[var(--marca)]" />
                  {NOMES_DIAS[i]}
                  {!d && <span className="font-normal text-muted-foreground">{" · folga"}</span>}
                </label>
                {d && (d.saida_intervalo || d.volta_intervalo) && (
                  <button
                    type="button"
                    onClick={() => semIntervalo(i)}
                    className="min-h-11 shrink-0 cursor-pointer rounded-lg px-2 text-xs font-medium text-muted-foreground underline hover:text-foreground"
                  >
                    Sem intervalo
                  </button>
                )}
                {d && <span className="shrink-0 text-sm font-semibold tabular-nums">{formatarMinutos(porDia[i])}</span>}
              </div>
              {d && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(
                    [
                      ["entrada", "Entrada"],
                      ["saida_intervalo", "Saída intervalo"],
                      ["volta_intervalo", "Volta intervalo"],
                      ["saida", "Saída"],
                    ] as const
                  ).map(([nome, rotulo]) => (
                    <label key={nome} className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
                      {rotulo}
                      <input type="time" value={d[nome] ?? ""} onChange={(e) => mudarDia(i, nome, e.target.value)} className={campo} />
                    </label>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Dia sem intervalo: deixe os campos do intervalo em branco (botão “Sem intervalo”).</p>
        <p className="text-sm">
          Carga semanal: <strong className="tabular-nums">{formatarMinutos(carga)}</strong>
        </p>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
          Tipo de jornada
          <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoJornada)} className="min-h-11 w-full min-w-0 rounded-lg border border-border bg-card px-3 font-normal">
            {(Object.keys(ROTULO_TIPO) as TipoJornada[]).map((t) => (
              <option key={t} value={t}>
                {ROTULO_TIPO[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
          Vale a partir de
          <input type="date" value={vigente} onChange={(e) => setVigente(e.target.value)} className="min-h-11 rounded-lg border border-border bg-card px-3 font-normal" />
          <span className="text-xs font-normal text-muted-foreground">
            {vigente > hoje ? "Data futura: até lá continua valendo a jornada atual." : "Já vale nas batidas, escala, banco de horas e no Meu ponto."}
          </span>
        </label>
      </div>

      <div className="flex flex-col gap-2" aria-live="polite">
        <p className="text-sm font-medium">Conferência com a EC 141/2026</p>
        {verificacoes.map(({ titulo, r }) => (
          <ResultadoVerificacaoView key={titulo} titulo={titulo} r={r} />
        ))}
      </div>

      {/* A mensagem fica junto do botão: no fim de um formulário longo, um aviso no topo passa despercebido. */}
      <div aria-live="polite" className="flex flex-col gap-2 empty:hidden">
        {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
        {estado.sucesso && <Aviso tipo="sucesso">{estado.sucesso}</Aviso>}
      </div>

      <Botao
        type="button"
        carregando={salvando}
        textoCarregando="Salvando…"
        className="w-full sm:w-fit"
        onClick={() =>
          iniciar(async () => {
            setEstado({});
            const problemas = problemasDeHorario(normalizados);
            if (problemas.length) return setEstado({ erro: problemas[0] });
            if (!/^\d{4}-\d{2}-\d{2}$/.test(vigente)) return setEstado({ erro: "Informe a data em que a jornada começa a valer." });
            if (mesesFechados.includes(vigente.slice(0, 7))) {
              const nome = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${vigente.slice(0, 7)}-15T12:00:00Z`));
              const [a, m] = vigente.slice(0, 7).split("-").map(Number);
              const proximo = `01/${String((m % 12) + 1).padStart(2, "0")}/${m === 12 ? a + 1 : a}`;
              return setEstado({ erro: `O mês de ${nome} já foi fechado: escolha em “Vale a partir de” uma data a partir de ${proximo} (ou peça ao dono para reabrir o mês).` });
            }
            const r = await salvarJornada({ funcionario: funcionarioId, vigente_desde: vigente, tipo, dias: normalizados });
            if (!r.erro) setDias(normalizados); // mostra o dia como foi guardado (ex.: 00:00 do intervalo vira "sem intervalo")
            setEstado(r);
          })
        }
      >
        Salvar jornada
      </Botao>
    </div>
  );
}
