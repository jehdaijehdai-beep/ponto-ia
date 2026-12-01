import { HorarioBatida } from "@/components/batidas/horario-batida";
import { TIPOS, type TipoMarcacao } from "@/components/quiosque/tipos";
import { horaNoFuso, ROTULO_METODO, type Batida } from "@/lib/batidas";

/** Célula da tabela: horário(s) de um tipo de marcação, cada um abrindo a foto. */
export function CelulaBatidas({ batidas, tipo, nome, dia }: { batidas: Batida[]; tipo: TipoMarcacao; nome: string; dia: string }) {
  if (batidas.length === 0) return <span className="inline-flex min-h-9 items-center px-2 text-muted-foreground" aria-label="Sem registro">—</span>;
  return (
    <div className="flex flex-col items-start">
      {batidas.map((b) => {
        const hora = horaNoFuso(b.data_hora, b.fuso);
        return (
          <HorarioBatida
            key={b.id}
            marcacaoId={b.id}
            hora={hora}
            temFoto={!!b.foto_path}
            conferencia={b.conferencias_foto?.status ?? null}
            titulo={`${nome} — ${TIPOS[tipo].rotulo} ${hora} — ${dia}`}
            detalhes={[`NSR ${b.nsr}`, ROTULO_METODO[b.metodo_identificacao], b.dispositivos?.nome].filter(Boolean).join(" · ")}
          />
        );
      })}
    </div>
  );
}
