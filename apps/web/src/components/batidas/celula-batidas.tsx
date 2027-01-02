import { HorarioBatida } from "@/components/batidas/horario-batida";
import { TIPOS, type TipoMarcacao } from "@/components/quiosque/tipos";
import type { Ajuste } from "@/lib/ajustes";
import { horaNoFuso, ROTULO_LOCAL, ROTULO_METODO, ROTULO_ROSTO, type Batida } from "@/lib/batidas";

type Props = {
  batidas: Batida[];
  tipo: TipoMarcacao;
  nome: string;
  dia: string;
  /** Correções do dia (desconsiderar batida / incluir batida esquecida), aprovadas ou pendentes. */
  ajustes?: Ajuste[];
};

/** Célula da tabela: horário(s) de um tipo de marcação, cada um abrindo a foto; mostra também as correções. */
export function CelulaBatidas({ batidas, tipo, nome, dia, ajustes = [] }: Props) {
  const desconsiderar = new Map(ajustes.filter((a) => a.tipo === "desconsiderar").map((a) => [a.marcacao_id, a.status]));
  const incluidas = ajustes.filter((a) => a.tipo === "incluir" && a.tipo_marcacao === tipo && a.data_hora && a.fuso);
  if (batidas.length === 0 && incluidas.length === 0) return <span className="inline-flex min-h-9 items-center px-2 text-muted-foreground" aria-label="Sem registro">—</span>;
  return (
    <div className="flex flex-col items-start">
      {batidas.map((b) => {
        const hora = horaNoFuso(b.data_hora, b.fuso);
        const st = desconsiderar.get(b.id);
        const rosto = b.marcacoes_facial;
        const textoRosto = rosto
          ? `${ROTULO_ROSTO[rosto.resultado]}${rosto.similaridade != null ? ` (${Math.round(Number(rosto.similaridade) * 100)}%)` : ""}`
          : null;
        const local = b.marcacoes_celular;
        const textoLocal = local
          ? `${ROTULO_LOCAL[local.situacao]}${local.distancia_m != null ? ` (a ${local.distancia_m} m${local.precisao_m != null ? `, precisão ${local.precisao_m} m` : ""})` : ""}`
          : null;
        return (
          <span key={b.id} className={st === "aprovado" ? "line-through opacity-60" : ""}>
            <HorarioBatida
              marcacaoId={b.id}
              hora={hora}
              temFoto={!!b.foto_path}
              conferencia={b.conferencias_foto?.status ?? null}
              titulo={`${nome} — ${TIPOS[tipo].rotulo} ${hora} — ${dia}`}
              detalhes={[`NSR ${b.nsr}`, ROTULO_METODO[b.metodo_identificacao], textoRosto, textoLocal, b.dispositivos?.nome, b.offline && "feita sem internet"].filter(Boolean).join(" · ")}
            />
            {rosto && rosto.resultado !== "sem_cadastro" && (
              <span
                className={`ml-1 rounded px-1 text-[11px] font-semibold ${rosto.resultado === "confere" ? "bg-green-50 text-green-800" : "bg-orange-50 text-orange-800"}`}
                title={textoRosto ?? undefined}
              >
                {rosto.resultado === "confere" ? "rosto ok" : "conferir rosto"}
              </span>
            )}
            {local && (
              <span
                className={`ml-1 rounded px-1 text-[11px] font-semibold ${local.situacao === "dentro" || local.situacao === "externo" ? "bg-slate-100 text-slate-700" : "bg-orange-50 text-orange-800"}`}
                title={[textoLocal, local.confirmacao === "digital" ? "Confirmada pela digital do celular" : "Confirmada com senha e selfie"].filter(Boolean).join(" · ")}
              >
                {local.situacao === "dentro" ? "celular" : local.situacao === "externo" ? "celular · externo" : local.situacao === "fora" ? "celular · fora da área" : "celular · conferir local"}
              </span>
            )}
            {b.offline && (
              <span className="ml-1 rounded bg-slate-100 px-1 text-[11px] font-semibold text-slate-700" title="Feita no tablet sem internet e enviada depois">
                sem internet
              </span>
            )}
            {st === "aprovado" && <span className="sr-only"> (desconsiderada)</span>}
            {st === "pendente" && <span className="ml-1 rounded bg-orange-50 px-1 text-[11px] font-semibold text-orange-800 no-underline">desconsiderar?</span>}
          </span>
        );
      })}
      {incluidas.map((a) => (
        <span
          key={a.id}
          title={`Incluída: ${a.motivo}`}
          className={`inline-flex min-h-9 items-center gap-1 px-2 font-semibold tabular-nums ${a.status === "aprovado" ? "" : "opacity-60"}`}
        >
          {horaNoFuso(a.data_hora!, a.fuso!)}
          <span className={`rounded px-1 text-[11px] font-semibold ${a.status === "aprovado" ? "bg-blue-50 text-blue-800" : "bg-orange-50 text-orange-800"}`}>
            {a.status === "aprovado" ? "incluída" : "pendente"}
          </span>
        </span>
      ))}
    </div>
  );
}
