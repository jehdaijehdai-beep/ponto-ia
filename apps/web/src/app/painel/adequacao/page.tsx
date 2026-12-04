import { AlertTriangle, CalendarClock, CheckCircle2, CircleHelp, Pencil, XCircle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FormRegras } from "@/components/jornada/form-regras";
import { exigirPerfil, PODE_GERENCIAR } from "@/lib/auth/dal";
import { diaNoFuso } from "@/lib/batidas";
import { jornadaVigente, minutosPorDia } from "@/lib/jornada/jornada";
import { formatarMinutos, MARCOS } from "@/lib/jornada/regras";
import { carregarJornadas, carregarRegras } from "@/lib/jornada/servidor";
import { verificarSemana, type ResultadoVerificacao } from "@/lib/jornada/verificador";

export const metadata: Metadata = { title: "Adequação EC 141" };

type Linha = {
  id: string;
  nome: string;
  cargo: string | null;
  r42: ResultadoVerificacao | null;
  r40: ResultadoVerificacao | null;
  carga: number | null;
};

export default async function PaginaAdequacao() {
  const { supabase, empresa } = await exigirPerfil(["dono", "admin", "rh"]);
  const hoje = diaNoFuso(new Date());
  const [{ data: funcionarios }, jornadas, regras] = await Promise.all([
    supabase.from("funcionarios").select("id, nome, cargo").eq("empresa_id", empresa.empresa_id).eq("ativo", true).order("nome"),
    carregarJornadas(supabase, empresa.empresa_id),
    carregarRegras(supabase, empresa.empresa_id),
  ]);

  const opcoes = { regimeCompensatorioCct: regras.regime_compensatorio_cct, normaColetiva8h24: regras.norma_coletiva_8h24 };
  const linhas: Linha[] = (funcionarios ?? []).map((f) => {
    const doFunc = jornadas.filter((j) => j.funcionario_id === f.id);
    const j42 = jornadaVigente(doFunc, MARCOS.inicio5x2);
    const j40 = jornadaVigente(doFunc, MARCOS.inicio40h);
    return {
      id: f.id,
      nome: f.nome,
      cargo: f.cargo,
      r42: j42 ? verificarSemana({ ...opcoes, minutosPorDia: minutosPorDia(j42.dias), data: MARCOS.inicio5x2 }) : null,
      r40: j40 ? verificarSemana({ ...opcoes, minutosPorDia: minutosPorDia(j40.dias), data: MARCOS.inicio40h }) : null,
      carga: j42?.carga_semanal_min ?? null,
    };
  });

  const semJornada = linhas.filter((l) => !l.r42).length;
  const naoConformes = linhas.filter((l) => l.r42 && !l.r42.conforme).length;
  const conformes = linhas.filter((l) => l.r42?.conforme).length;
  const faltam = Math.ceil((Date.parse(`${MARCOS.inicio5x2}T00:00:00-03:00`) - Date.parse(`${hoje}T00:00:00-03:00`)) / 86_400_000);
  const podeEditarRegras = PODE_GERENCIAR.includes(empresa.perfil);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Adequação à EC 141/2026</h1>
        <p className="mt-1 text-muted-foreground">Fim da escala 6x1: 2 folgas por semana e jornada de 42h (a partir de 16/12/2026) e 40h (a partir de 16/12/2027), sem redução de salário.</p>
      </div>

      {faltam > 0 && (
        <div className="flex items-center gap-3 rounded-xl border border-orange-700/30 bg-orange-50 px-4 py-3 text-orange-900" role="status">
          <CalendarClock className="size-6 shrink-0" aria-hidden="true" />
          <p>
            <strong>Faltam {faltam} dia(s)</strong> para a nova regra (16/12/2026). Confira as jornadas abaixo.
          </p>
        </div>
      )}

      <section aria-label="Resumo" className="grid grid-cols-3 gap-2 sm:gap-4">
        <Resumo titulo="Conformes" valor={conformes} cor="text-green-800" />
        <Resumo titulo="Não conformes" valor={naoConformes} cor="text-red-800" />
        <Resumo titulo="Sem jornada" valor={semJornada} cor="text-orange-900" />
      </section>

      <section aria-labelledby="t-func" className="flex flex-col gap-3">
        <h2 id="t-func" className="text-lg font-semibold">
          Funcionários
        </h2>
        <ul className="flex flex-col gap-3">
          {linhas.map((l) => (
            <li key={l.id} className="rounded-xl border border-border bg-card p-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{l.nome}</p>
                  <p className="text-sm text-muted-foreground">
                    {[l.cargo, l.carga !== null ? `${formatarMinutos(l.carga)}/semana` : null].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <Situacao rotulo="16/12/2026 (42h)" curto="42h" r={l.r42} />
                <Situacao rotulo="16/12/2027 (40h)" curto="40h" r={l.r40} />
                <Link
                  href={`/painel/funcionarios/${l.id}#titulo-jornada`}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted"
                >
                  <Pencil className="size-4" aria-hidden="true" /> {l.r42 ? "Ajustar jornada" : "Cadastrar jornada"}
                </Link>
              </div>
              {l.r42 && (l.r42.erros.length > 0 || (l.r40 && l.r40.erros.length > 0)) && (
                <ul className="mt-3 space-y-1 border-t border-border pt-3 text-sm">
                  {[...l.r42.erros, ...(l.r40?.erros ?? []).filter((e) => !l.r42!.erros.includes(e))].map((e) => (
                    <li key={e} className="flex gap-2 text-red-900">
                      <XCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {e}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
          {linhas.length === 0 && <li className="rounded-xl border border-border bg-card px-4 py-10 text-center text-muted-foreground">Nenhum funcionário ativo.</li>}
        </ul>
      </section>

      <section id="regras" aria-labelledby="t-regras" className="scroll-mt-4 rounded-xl border border-border bg-card p-5">
        <h2 id="t-regras" className="mb-1 text-lg font-semibold">
          Regras de horas da empresa
        </h2>
        <p className="mb-4 text-sm text-muted-foreground">
          Valem para o cálculo de faltas, atrasos, horas extras, banco de horas e fechamento, e para a conferência acima. Ao salvar, os dias dos últimos 2 meses que não foram fechados são recalculados. Confira a convenção coletiva da categoria.
        </p>
        <FormRegras
          podeEditar={podeEditarRegras}
          inicial={{
            atividade: regras.atividade,
            norma_coletiva_8h24: regras.norma_coletiva_8h24,
            regime_compensatorio_cct: regras.regime_compensatorio_cct,
            destino_saldo: regras.destino_saldo,
            prazo_banco: regras.prazo_banco,
            perc_extra_util: regras.perc_extra_util,
            perc_extra_repouso: regras.perc_extra_repouso,
            tolerancia_marcacao_min: regras.tolerancia_marcacao_min,
            calculo_dsr: regras.calculo_dsr,
            tolerancia_dia_min: regras.tolerancia_dia_min,
            divisor_convencao: regras.divisor_convencao,
            inicio_apuracao: regras.inicio_apuracao,
          }}
        />
      </section>

      <p className="text-xs text-muted-foreground">
        Conferência baseada na EC 141/2026 e na Portaria MTE 2.041/2026. Não substitui o parecer do contador/jurídico nem a convenção coletiva da categoria.
      </p>
    </div>
  );
}

function Resumo({ titulo, valor, cor }: { titulo: string; valor: number; cor: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-3 py-2.5 sm:px-4 sm:py-3">
      <p className="text-xs text-muted-foreground sm:text-sm">{titulo}</p>
      <p className={`text-2xl font-bold tabular-nums ${cor}`}>{valor}</p>
    </div>
  );
}

function Situacao({ rotulo, curto, r }: { rotulo: string; curto: string; r: ResultadoVerificacao | null }) {
  const [Icone, texto, classe] = !r
    ? [CircleHelp, "Sem jornada", "bg-orange-50 text-orange-900"]
    : r.conforme
      ? r.alertas.some((a) => a.startsWith("Dias acima") || a.startsWith("Escala"))
        ? [AlertTriangle, "Conforme com ressalva", "bg-orange-50 text-orange-900"]
        : [CheckCircle2, "Conforme", "bg-green-50 text-green-800"]
      : [XCircle, "Não conforme", "bg-red-50 text-red-800"];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${classe}`}>
      <Icone className="size-3.5" aria-hidden="true" />
      <span className="hidden sm:inline">{rotulo}: </span>
      <span className="sm:hidden" aria-hidden="true">{curto}: </span>
      {texto}
    </span>
  );
}
