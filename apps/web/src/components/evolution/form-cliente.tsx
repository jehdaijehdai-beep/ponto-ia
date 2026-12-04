"use client";

import { Loader2, Send } from "lucide-react";
import { useId, useState } from "react";
import { criarCliente, type EstadoEvolution } from "@/app/evolution/actions";
import { EVO, MensagemEvo } from "@/components/evolution/ui";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";

/** "Padaria São João" -> "padaria-sao-joao" */
const sugerirSlug = (nome: string) =>
  nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\b(ltda|me|epp|eireli|s\/?a)\b/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

function CampoEvo({ rotulo, ajuda, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { rotulo: string; ajuda?: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {rotulo}
      </label>
      <input id={id} aria-describedby={ajuda ? `${id}-a` : undefined} className={EVO.campo} {...props} />
      {ajuda && (
        <p id={`${id}-a`} className={`text-sm ${EVO.suave}`}>
          {ajuda}
        </p>
      )}
    </div>
  );
}

export function FormNovoCliente({ planos }: { planos: { id: string; nome: string; resumo: string }[] }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoEvolution>(criarCliente, {});
  const [slug, setSlug] = useState("");
  const [slugEditado, setSlugEditado] = useState(false);

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6">
      {estado.erro && <MensagemEvo tipo="erro">{estado.erro}</MensagemEvo>}

      <fieldset className={`${EVO.cartao} grid gap-4 p-5 sm:grid-cols-2`}>
        <legend className="float-left mb-1 w-full text-lg font-semibold sm:col-span-2">Empresa</legend>
        <CampoEvo rotulo="Razão social" name="razao" required maxLength={200} autoComplete="off" />
        <CampoEvo
          rotulo="Nome fantasia"
          name="fantasia"
          maxLength={120}
          autoComplete="off"
          onChange={(e) => !slugEditado && setSlug(sugerirSlug(e.target.value))}
        />
        <CampoEvo rotulo="CNPJ" name="cnpj" required inputMode="numeric" maxLength={18} placeholder="00.000.000/0000-00" autoComplete="off" />
        <CampoEvo
          rotulo="Endereço do login"
          name="slug"
          required
          value={slug}
          onChange={(e) => {
            setSlugEditado(true);
            setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
          }}
          maxLength={40}
          ajuda={`O dono e a equipe entram em /${slug || "nome-da-empresa"}`}
          autoComplete="off"
        />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="plano" className="text-sm font-medium">
            Plano
          </label>
          <select id="plano" name="plano" defaultValue={planos[0]?.id} className={EVO.campo}>
            {planos.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome} — {p.resumo}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="dias" className="text-sm font-medium">
            Período de teste
          </label>
          <select id="dias" name="dias" defaultValue="15" className={EVO.campo}>
            <option value="0">Sem teste (já liberado)</option>
            <option value="7">7 dias</option>
            <option value="15">15 dias</option>
            <option value="30">30 dias</option>
          </select>
        </div>
      </fieldset>

      <fieldset className={`${EVO.cartao} grid gap-4 p-5 sm:grid-cols-2`}>
        <legend className="float-left mb-1 w-full text-lg font-semibold sm:col-span-2">Dono da empresa</legend>
        <p className={`text-sm sm:col-span-2 ${EVO.suave}`}>Ele recebe um e-mail para criar a senha e ativar a verificação em duas etapas.</p>
        <CampoEvo rotulo="Nome" name="donoNome" required maxLength={120} autoComplete="off" />
        <CampoEvo rotulo="E-mail" name="donoEmail" type="email" required maxLength={254} autoComplete="off" />
      </fieldset>

      <div>
        <button type="submit" disabled={pendente} aria-busy={pendente || undefined} className={EVO.botao}>
          {pendente ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Send className="size-4" aria-hidden="true" />}
          {pendente ? "Cadastrando…" : "Cadastrar e enviar convite"}
        </button>
      </div>
    </form>
  );
}
