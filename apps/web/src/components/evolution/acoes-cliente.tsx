"use client";

import { CalendarClock, Check, CircleCheck, CirclePause, CirclePlay, CircleX, Copy, Link2, Loader2, MessageCircle, Send, Trash2 } from "lucide-react";
import { useState } from "react";
import { convidarDono, excluirCliente, mudarSituacao, type EstadoEvolution } from "@/app/evolution/actions";
import { EVO, MensagemEvo, type StatusEmpresa } from "@/components/evolution/ui";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";

type Acao = "liberar" | "suspender" | "reativar" | "teste" | "cancelar";

const CONFIG: Record<Acao, { rotulo: string; Icone: typeof CircleCheck; classe: string; confirmar: string; exemplo: string }> = {
  liberar: { rotulo: "Liberar cliente", Icone: CircleCheck, classe: EVO.botao, confirmar: "Confirmar liberação", exemplo: "Ex.: contrato assinado em 04/12" },
  suspender: { rotulo: "Suspender", Icone: CirclePause, classe: EVO.botaoPerigo, confirmar: "Confirmar suspensão", exemplo: "Ex.: mensalidade de novembro em atraso" },
  reativar: { rotulo: "Reativar", Icone: CirclePlay, classe: EVO.botao, confirmar: "Confirmar reativação", exemplo: "Ex.: pagamento recebido" },
  teste: { rotulo: "Mudar fim do teste", Icone: CalendarClock, classe: EVO.botaoSecundario, confirmar: "Salvar nova data", exemplo: "Ex.: pediu mais uma semana para testar" },
  cancelar: { rotulo: "Cancelar contrato", Icone: CircleX, classe: EVO.botaoPerigo, confirmar: "Confirmar cancelamento", exemplo: "Ex.: encerrou o contrato em 04/12" },
};

export function AcoesSituacao({ empresa, status, testeAte, hoje }: { empresa: string; status: StatusEmpresa; testeAte: string | null; hoje: string }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoEvolution>(mudarSituacao, {});
  const [acao, setAcao] = useState<Acao | null>(null);
  const disponiveis: Acao[] =
    status === "cancelada"
      ? ["reativar"]
      : status === "suspensa"
        ? ["reativar", "cancelar"]
        : testeAte
          ? ["liberar", "teste", "suspender", "cancelar"]
          : ["suspender", "cancelar"];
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
          {acao === "cancelar" && (
            <p className="text-sm text-red-200">
              Os tablets param na hora. O painel do cliente fica só para consulta (fechamentos e arquivos da fiscalização) por 90 dias e depois fecha. Os
              dados ficam guardados por 5 anos, como a lei pede. Dá para reativar enquanto os dados existirem.
            </p>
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
            <button type="submit" disabled={pendente} className={acao === "suspender" || acao === "cancelar" ? EVO.botaoPerigo : EVO.botao}>
              {pendente && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              {CONFIG[acao].confirmar}
            </button>
            <button type="button" onClick={() => setAcao(null)} className={EVO.botaoSecundario}>
              Voltar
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
      {estado.link && <LinkConvite key={estado.link} link={estado.link} />}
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
      <div className="flex flex-wrap gap-2">
        <button type="submit" name="modo" value="email" disabled={pendente} className={EVO.botao}>
          {pendente ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Send className="size-4" aria-hidden="true" />}
          Enviar convite por e-mail
        </button>
        <button type="submit" name="modo" value="link" disabled={pendente} className={EVO.botaoSecundario}>
          <Link2 className="size-4" aria-hidden="true" /> Gerar link para mandar pelo WhatsApp
        </button>
      </div>
      <p className="text-xs text-white/60">Se o e-mail não sair, o link é criado sozinho. O link vale 24 horas e só pode ser usado uma vez. Se o dono ainda não entrou e o link venceu, gere outro aqui com o mesmo e-mail.</p>
    </form>
  );
}

/** Link do convite: copiar ou abrir no WhatsApp. É uma chave de entrada: mandar só para o dono. */
function LinkConvite({ link }: { link: string }) {
  const [copiado, setCopiado] = useState(false);
  const texto = `Olá! Seu acesso ao Ponto.IA está pronto. Abra este link para criar sua senha (vale 24 horas): ${link}`;
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-white/15 bg-black/30 p-3">
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Link do convite (mande só para o dono)
        <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} className={`${EVO.campo} font-mono text-xs`} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={EVO.botaoSecundario}
          onClick={async () => {
            await navigator.clipboard.writeText(link);
            setCopiado(true);
          }}
        >
          {copiado ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />} {copiado ? "Copiado" : "Copiar link"}
        </button>
        <a href={`https://wa.me/?text=${encodeURIComponent(texto)}`} target="_blank" rel="noopener noreferrer" className={EVO.botaoSecundario}>
          <MessageCircle className="size-4" aria-hidden="true" /> Abrir no WhatsApp
        </a>
      </div>
    </div>
  );
}

/** Excluir de vez: só conta de teste sem batidas. Pede o CNPJ para confirmar. */
export function FormExcluirCliente({ empresa }: { empresa: string }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoEvolution>(excluirCliente, {});
  const [aberto, setAberto] = useState(false);
  if (!aberto)
    return (
      <div>
        <button type="button" onClick={() => setAberto(true)} className={EVO.botaoPerigo}>
          <Trash2 className="size-4" aria-hidden="true" /> Excluir de vez
        </button>
      </div>
    );
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3 rounded-lg border border-red-400/30 bg-[#0b0d10] p-4">
      {estado.erro && <MensagemEvo tipo="erro">{estado.erro}</MensagemEvo>}
      <input type="hidden" name="empresa" value={empresa} />
      <p className="text-sm text-red-200">Apaga a empresa, os funcionários, os usuários e os arquivos. Não tem como desfazer.</p>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Digite o CNPJ do cliente para confirmar
        <input name="cnpj" required inputMode="numeric" maxLength={18} placeholder="00.000.000/0000-00" className={`${EVO.campo} max-w-xs`} autoComplete="off" />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Motivo (fica registrado)
        <input name="motivo" required minLength={3} maxLength={300} placeholder="Ex.: teste de demonstração, não vai contratar" className={EVO.campo} autoComplete="off" />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pendente} className={EVO.botaoPerigo}>
          {pendente ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Trash2 className="size-4" aria-hidden="true" />}
          Excluir definitivamente
        </button>
        <button type="button" onClick={() => setAberto(false)} className={EVO.botaoSecundario}>
          Voltar
        </button>
      </div>
    </form>
  );
}
