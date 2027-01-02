"use client";

import { Loader2, MessageCircle, Save } from "lucide-react";
import { useId } from "react";
import { criarInstanciaWhatsapp, definirPlanoCliente, salvarPlano, salvarUazapi, type EstadoEvolution } from "@/app/evolution/actions";
import { EVO, MensagemEvo } from "@/components/evolution/ui";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";
import { resumoPlano } from "@/lib/evolution/planos";
import type { PlanoCatalogo, RecursosCliente } from "@/lib/evolution/tipos";

function Botao({ pendente, rotulo, Icone = Save }: { pendente: boolean; rotulo: string; Icone?: typeof Save }) {
  return (
    <button type="submit" disabled={pendente} aria-busy={pendente || undefined} className={EVO.botao}>
      {pendente ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Icone className="size-4" aria-hidden="true" />}
      {rotulo}
    </button>
  );
}

function Mensagens({ estado }: { estado: EstadoEvolution }) {
  return (
    <>
      {estado.erro && <MensagemEvo tipo="erro">{estado.erro}</MensagemEvo>}
      {estado.sucesso && <MensagemEvo tipo="sucesso">{estado.sucesso}</MensagemEvo>}
    </>
  );
}

function CampoLimite({ nome, rotulo, valor, ajuda }: { nome: string; rotulo: string; valor: number | null | undefined; ajuda: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {rotulo}
      </label>
      <input id={id} name={nome} type="number" min={1} max={100000} inputMode="numeric" defaultValue={valor ?? ""} placeholder={ajuda} className={EVO.campo} />
    </div>
  );
}

/** Cria ou edita um plano do catálogo. Sem `plano` = plano novo. */
export function FormPlano({ plano }: { plano?: PlanoCatalogo }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoEvolution>(salvarPlano, {});
  const novo = !plano;
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <Mensagens estado={estado} />
      <div className="grid gap-3 sm:grid-cols-2">
        {novo ? (
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Código (não muda depois)
            <input name="id" required pattern="[a-z0-9][a-z0-9-]{1,29}" maxLength={30} placeholder="ex.: plus" className={EVO.campo} autoComplete="off" />
          </label>
        ) : (
          <input type="hidden" name="id" value={plano.id} />
        )}
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Nome
          <input name="nome" required maxLength={60} defaultValue={plano?.nome} className={EVO.campo} autoComplete="off" />
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <CampoLimite nome="limFuncionarios" rotulo="Funcionários ativos" valor={plano?.limite_funcionarios} ajuda="Vazio = sem limite" />
        <CampoLimite nome="limFiliais" rotulo="Filiais" valor={plano?.limite_filiais} ajuda="Vazio = sem limite" />
        <CampoLimite nome="limTablets" rotulo="Tablets" valor={plano?.limite_tablets} ajuda="Vazio = sem limite" />
      </div>
      <fieldset className="flex flex-wrap gap-x-6 gap-y-2">
        <legend className="mb-1 text-sm font-medium">Módulos</legend>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="whatsapp" defaultChecked={plano?.whatsapp} className="size-5 accent-[#afc326]" /> WhatsApp (comprovante e avisos)
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="aparencia" defaultChecked={plano?.aparencia} className="size-5 accent-[#afc326]" /> Login personalizado (Aparência)
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="biometria" defaultChecked={plano?.biometria ?? true} className="size-5 accent-[#afc326]" /> Biometria facial (confere o rosto no tablet)
        </label>
      </fieldset>
      {!novo && (
        <label className="flex max-w-xs flex-col gap-1.5 text-sm font-medium">
          Disponível para novos clientes
          <select name="ativo" defaultValue={plano.ativo ? "sim" : "nao"} className={EVO.campo}>
            <option value="sim">Sim</option>
            <option value="nao">Não (quem já tem continua com ele)</option>
          </select>
        </label>
      )}
      <div>
        <Botao pendente={pendente} rotulo={novo ? "Criar plano" : "Salvar plano"} />
      </div>
    </form>
  );
}

const ROTULO_MODULO = { whatsapp: "WhatsApp", aparencia: "Login personalizado", biometria: "Biometria facial" } as const;

const opcaoModulo = (valor: boolean | undefined) => (valor === undefined ? "" : valor ? "sim" : "nao");

/** Plano do cliente, com ajustes de limite e módulo só para ele. */
export function FormPlanoCliente({ empresa, recursos, planos }: { empresa: string; recursos: RecursosCliente; planos: PlanoCatalogo[] }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoEvolution>(definirPlanoCliente, {});
  const a = recursos.ajustes ?? {};
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <Mensagens estado={estado} />
      <input type="hidden" name="empresa" value={empresa} />
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Plano
        <select name="plano" defaultValue={recursos.plano} className={EVO.campo}>
          {planos
            .filter((p) => p.ativo || p.id === recursos.plano)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome} — {resumoPlano(p)}
              </option>
            ))}
        </select>
      </label>
      <details className="rounded-lg border border-white/10 p-4" open={Object.keys(a).length > 0}>
        <summary className="cursor-pointer text-sm font-semibold">Ajustes só para este cliente (opcional)</summary>
        <p className={`mt-2 text-sm ${EVO.suave}`}>Deixe vazio para valer o que o plano define.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <CampoLimite nome="limFuncionarios" rotulo="Funcionários ativos" valor={a.limite_funcionarios} ajuda="Do plano" />
          <CampoLimite nome="limFiliais" rotulo="Filiais" valor={a.limite_filiais} ajuda="Do plano" />
          <CampoLimite nome="limTablets" rotulo="Tablets" valor={a.limite_tablets} ajuda="Do plano" />
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {(["whatsapp", "aparencia", "biometria"] as const).map((m) => (
            <label key={m} className="flex flex-col gap-1.5 text-sm font-medium">
              {ROTULO_MODULO[m]}
              <select name={m} defaultValue={opcaoModulo(a[m])} className={EVO.campo}>
                <option value="">Do plano</option>
                <option value="sim">Liberado</option>
                <option value="nao">Bloqueado</option>
              </select>
            </label>
          ))}
        </div>
      </details>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Motivo (fica no histórico)
        <input name="motivo" required minLength={3} maxLength={300} placeholder="Ex.: cliente contratou o Profissional" className={EVO.campo} autoComplete="off" />
      </label>
      <div>
        <Botao pendente={pendente} rotulo="Salvar plano do cliente" />
      </div>
    </form>
  );
}

/** Cria a instância de WhatsApp do cliente na UAZAPI da Evolution. */
export function BotaoAtivarWhatsapp({ empresa }: { empresa: string }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoEvolution>(criarInstanciaWhatsapp, {});
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <Mensagens estado={estado} />
      <input type="hidden" name="empresa" value={empresa} />
      <div>
        <Botao pendente={pendente} rotulo={pendente ? "Ativando…" : "Ativar WhatsApp deste cliente"} Icone={MessageCircle} />
      </div>
    </form>
  );
}

/** Servidor e token principal da UAZAPI (o token nunca volta para a tela). */
export function FormUazapi({ servidor, temToken }: { servidor: string | null; temToken: boolean }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoEvolution>(salvarUazapi, {});
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <Mensagens estado={estado} />
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Endereço do servidor
        <input name="servidor" type="url" required maxLength={200} defaultValue={servidor ?? ""} placeholder="https://suaempresa.uazapi.com" className={EVO.campo} autoComplete="off" />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Token principal (admintoken)
        <input
          name="admintoken"
          type="password"
          required={!temToken}
          maxLength={300}
          placeholder={temToken ? "Guardado. Deixe vazio para manter." : "Cole o admintoken da UAZAPI"}
          className={EVO.campo}
          autoComplete="off"
        />
      </label>
      <div>
        <Botao pendente={pendente} rotulo="Salvar" />
      </div>
    </form>
  );
}
