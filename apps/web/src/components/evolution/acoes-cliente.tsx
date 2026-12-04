"use client";

import { CalendarClock, CircleCheck, CirclePause, CirclePlay, Loader2, Send } from "lucide-react";
import { useState } from "react";
import { convidarDono, mudarSituacao, type EstadoEvolution } from "@/app/evolution/actions";
import { EVO, MensagemEvo, type StatusEmpresa } from "@/components/evolution/ui";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";

type Acao = "liberar" | "suspender" | "reativar" | "teste";

const CONFIG: Record<Acao, { rotulo: string; Icone: typeof CircleCheck; classe: string; confirmar: string; exemplo: string }> = {
  liberar: { rotulo: "Liberar cliente", Icone: CircleCheck, classe: EVO.botao, confirmar: "Confirmar liberação", exemplo: "Ex.: contrato assinado em 04/12" },
  suspender: { rotulo: "Suspender", Icone: CirclePause, classe: EVO.botaoPerigo, confirmar: "Confirmar suspensão", exemplo: "Ex.: mensalidade de novembro em atraso" },
  reativar: { rotulo: "Reativar", Icone: CirclePlay, classe: EVO.botao, confirmar: "Confirmar reativação", exemplo: "Ex.: pagamento recebido" },
  teste: { rotulo: "Mudar fim do teste", Icone: CalendarClock, classe: EVO.botaoSecundario, confirmar: "Salvar nova data", exemplo: "Ex.: pediu mais uma semana para testar" },
};

export function AcoesSituacao({ empresa, status, testeAte, hoje }: { empresa: string; status: StatusEmpresa; testeAte: string | null; hoje: string }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoEvolution>(mudarSituacao, {});
  const [acao, setAcao] = useState<Acao | null>(null);
  if (status === "cancelada") return <p className={EVO.suave}>Cliente cancelado.</p>;

  const disponiveis: Acao[] =
    status === "suspensa" ? ["reativar"] : testeAte ? ["liberar", "teste", "suspender"] : ["suspender"];
  const limite = new Date(Date.parse(`${hoje}T12:00:00Z`) + 90 * 86_400_000).toISOString().slice(0, 10);

  return (
    <div className="flex flex-col gap-4">
      {estado.erro && <MensagemEvo tipo="erro">{estado.erro}</MensagemEvo>}
      {estado.sucesso && !acao && <MensagemEvo tipo="sucesso">{estado.sucesso}</MensagemEvo>}
      <div className="flex flex-wrap gap-2">
        {disponiveis.map((a) => {
          const { rotulo, Icone, classe } = CONFIG[a];
          return (
            <button key={a} type="button" aria-expanded={acao === a} onClick={() => setAcao(acao === a ? null : a)} className={classe}>
              <Icone className="size-4" aria-hidden="true" /> {rotulo}
            </button>
          );
        })}
      </div>
      {acao && (
        <form
          onSubmit={(e) => {
            onSubmit(e);
            setAcao(null);
          }}
          className="flex flex-col gap-3 rounded-lg border border-white/10 bg-[#0b0d10] p-4"
        >
          <input type="hidden" name="empresa" value={empresa} />
          <input type="hidden" name="acao" value={acao} />
          {acao === "suspender" && (
            <p className="text-sm text-red-200">Os tablets param de registrar o ponto e o painel do cliente mostra o aviso de conta suspensa. Fechamentos e arquivos da fiscalização continuam liberados.</p>
          )}
          {acao === "teste" && (
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Novo fim do teste
              <input type="date" name="testeAte" required min={hoje} max={limite} defaultValue={testeAte ?? undefined} className={`${EVO.campo} max-w-xs`} />
            </label>
          )}
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Motivo (fica no histórico)
            <input name="motivo" required minLength={3} maxLength={300} placeholder={CONFIG[acao].exemplo} className={EVO.campo} autoComplete="off" />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={pendente} className={acao === "suspender" ? EVO.botaoPerigo : EVO.botao}>
              {pendente && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              {CONFIG[acao].confirmar}
            </button>
            <button type="button" onClick={() => setAcao(null)} className={EVO.botaoSecundario}>
              Cancelar
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export function FormConvidarDono({ empresa }: { empresa: string }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoEvolution>(convidarDono, {});
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      {estado.erro && <MensagemEvo tipo="erro">{estado.erro}</MensagemEvo>}
      {estado.sucesso && <MensagemEvo tipo="sucesso">{estado.sucesso}</MensagemEvo>}
      <input type="hidden" name="empresa" value={empresa} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Nome do dono
          <input name="nome" required maxLength={120} className={EVO.campo} autoComplete="off" />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          E-mail do dono
          <input name="email" type="email" required maxLength={254} className={EVO.campo} autoComplete="off" />
        </label>
      </div>
      <div>
        <button type="submit" disabled={pendente} className={EVO.botao}>
          {pendente ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Send className="size-4" aria-hidden="true" />}
          Enviar convite
        </button>
      </div>
    </form>
  );
}
