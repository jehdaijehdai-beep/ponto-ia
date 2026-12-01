"use client";

import { KeyRound } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  cadastrarFuncionario,
  editarFuncionario,
  novoPin,
  type EstadoFuncionario,
} from "@/app/painel/funcionarios/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { Campo } from "@/components/ui/campo";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";

type Filial = { id: string; nome: string };

/** Mostra o PIN uma única vez, grande, para entregar ao funcionário. */
export function AvisoPin({ nome, pin }: { nome?: string; pin: string }) {
  return (
    <div className="rounded-xl border-2 border-primary bg-muted p-4" role="status">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <KeyRound className="size-4" aria-hidden="true" /> PIN de {nome || "acesso"}
      </p>
      <p className="my-2 font-mono text-4xl font-bold tracking-[0.3em]">{pin}</p>
      <p className="text-sm text-muted-foreground">
        Anote e entregue ao funcionário. Por segurança, este PIN não será mostrado de novo.
      </p>
    </div>
  );
}

function SeletorFilial({ filiais, valor }: { filiais: Filial[]; valor?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="filial" className="text-sm font-medium">
        Filial
      </label>
      <select
        id="filial"
        name="filial"
        defaultValue={valor ?? (filiais.length === 1 ? filiais[0].id : "")}
        required
        className="min-h-11 rounded-lg border border-border bg-card px-3 text-base"
      >
        <option value="" disabled>
          Escolha…
        </option>
        {filiais.map((f) => (
          <option key={f.id} value={f.id}>
            {f.nome}
          </option>
        ))}
      </select>
    </div>
  );
}

export function FormCadastroFuncionario({ filiais }: { filiais: Filial[] }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoFuncionario>(cadastrarFuncionario, {});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (estado.pin) form.current?.reset();
  }, [estado]);

  return (
    <form ref={form} onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {estado.pin && <AvisoPin nome={estado.nome} pin={estado.pin} />}
      <Campo rotulo="Nome completo" name="nome" autoComplete="off" required maxLength={120} />
      <Campo rotulo="CPF" name="cpf" inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" required maxLength={14} />
      <Campo rotulo="PIS (opcional)" name="pis" inputMode="numeric" autoComplete="off" maxLength={14} />
      <SeletorFilial filiais={filiais} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo rotulo="Cargo" name="cargo" autoComplete="off" maxLength={80} />
        <Campo rotulo="Departamento" name="departamento" autoComplete="off" maxLength={80} />
      </div>
      <Campo rotulo="Data de admissão" name="admissao" type="date" />
      <Botao type="submit" carregando={pendente} textoCarregando="Cadastrando…">
        Cadastrar e gerar PIN
      </Botao>
      <p className="text-xs text-muted-foreground">O CPF e o PIS são guardados criptografados. O painel mostra só o CPF mascarado.</p>
    </form>
  );
}

export function BotaoNovoPin({ funcionarioId, nome }: { funcionarioId: string; nome: string }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoFuncionario>(novoPin, {});
  const [confirmar, setConfirmar] = useState(false);
  if (estado.pin) return <AvisoPin nome={nome} pin={estado.pin} />;
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      <input type="hidden" name="funcionario" value={funcionarioId} />
      <input type="hidden" name="nome" value={nome} />
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {!confirmar ? (
        <Botao type="button" variante="secundario" onClick={() => setConfirmar(true)}>
          <KeyRound className="size-4" aria-hidden="true" /> Gerar novo PIN
        </Botao>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">O PIN atual deixará de funcionar.</span>
          <Botao type="submit" carregando={pendente} variante="primario">
            Confirmar
          </Botao>
          <Botao type="button" variante="fantasma" onClick={() => setConfirmar(false)}>
            Cancelar
          </Botao>
        </div>
      )}
    </form>
  );
}

export function FormEditarFuncionario({
  filiais,
  funcionario,
}: {
  filiais: Filial[];
  funcionario: { id: string; nome: string; filial_id: string; cargo: string | null; departamento: string | null; data_admissao: string | null; ativo: boolean };
}) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoFuncionario>(editarFuncionario, {});
  const [ativo, setAtivo] = useState(funcionario.ativo);
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      <input type="hidden" name="id" value={funcionario.id} />
      <input type="hidden" name="ativo" value={ativo ? "sim" : "nao"} />
      <Campo rotulo="Nome completo" name="nome" defaultValue={funcionario.nome} required maxLength={120} />
      <SeletorFilial filiais={filiais} valor={funcionario.filial_id} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo rotulo="Cargo" name="cargo" defaultValue={funcionario.cargo ?? ""} maxLength={80} />
        <Campo rotulo="Departamento" name="departamento" defaultValue={funcionario.departamento ?? ""} maxLength={80} />
      </div>
      <Campo rotulo="Data de admissão" name="admissao" type="date" defaultValue={funcionario.data_admissao ?? ""} />
      <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-border px-3 py-2.5">
        <input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} className="mt-1 size-5 shrink-0 accent-[var(--marca)]" />
        <span>
          <span className="block text-sm font-semibold">Funcionário ativo</span>
          <span className="block text-sm text-muted-foreground">Desligado não aparece no tablet e não consegue bater ponto. O histórico é mantido.</span>
        </span>
      </label>
      <div className="flex gap-3">
        <Botao type="submit" carregando={pendente} textoCarregando="Salvando…">
          Salvar
        </Botao>
        <Link href="/painel/funcionarios" className="flex min-h-11 items-center rounded-lg px-4 font-semibold hover:bg-muted">
          Cancelar
        </Link>
      </div>
    </form>
  );
}
