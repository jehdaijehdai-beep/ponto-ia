"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { criarFilial, editarFilial, type EstadoFilial } from "@/app/painel/filiais/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { Campo } from "@/components/ui/campo";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";
import { FUSO_POR_UF, FUSOS, UFS, type Endereco, type UF } from "@/lib/filiais";

type Filial = { id: string; nome: string; cnpj: string | null; fuso: string; endereco: Endereco | null; ativo: boolean };

const select = "min-h-11 w-full rounded-lg border border-border bg-card px-3 text-base";

type PropsForm = { filial?: Filial; funcionariosAtivos?: number };

/** Envolve o formulário: após cada cadastro, recria tudo do zero (estado e campos). */
export function FormFilial(props: PropsForm) {
  const [versao, setVersao] = useState(0);
  const [mensagem, setMensagem] = useState<string | undefined>();
  return (
    <FormFilialInterno
      key={versao}
      {...props}
      mensagem={mensagem}
      aoCadastrar={(msg) => {
        setMensagem(msg);
        setVersao((v) => v + 1);
      }}
    />
  );
}

function FormFilialInterno({
  filial,
  funcionariosAtivos = 0,
  mensagem,
  aoCadastrar,
}: PropsForm & { mensagem?: string; aoCadastrar: (msg: string) => void }) {
  const editando = !!filial;
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoFilial>(editando ? editarFilial : criarFilial, {});
  const e = filial?.endereco ?? {};
  const [uf, setUf] = useState(e.uf ?? "");
  const [fuso, setFuso] = useState(filial?.fuso ?? "America/Sao_Paulo");
  const [fusoManual, setFusoManual] = useState(editando);
  const [ativo, setAtivo] = useState(filial?.ativo ?? true);

  useEffect(() => {
    if (estado.sucesso && !editando) aoCadastrar(estado.sucesso);
  }, [estado, editando, aoCadastrar]);

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {(estado.sucesso ?? mensagem) && !estado.erro && <Aviso tipo="sucesso">{estado.sucesso ?? mensagem}</Aviso>}
      {filial && <input type="hidden" name="id" value={filial.id} />}
      {editando && <input type="hidden" name="ativo" value={ativo ? "sim" : "nao"} />}

      <Campo rotulo="Nome da filial" name="nome" defaultValue={filial?.nome} placeholder="Ex.: Loja Centro" required maxLength={120} autoComplete="off" />
      <Campo
        rotulo="CNPJ da filial (opcional)"
        name="cnpj"
        defaultValue={filial?.cnpj ?? ""}
        placeholder="00.000.000/0000-00"
        maxLength={18}
        autoComplete="off"
        ajuda="Deixe em branco se a filial usa o CNPJ da empresa."
      />

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-medium">Endereço</legend>
        <div className="grid gap-3 sm:grid-cols-[140px_1fr]">
          <Campo rotulo="CEP" name="cep" defaultValue={e.cep ?? ""} inputMode="numeric" maxLength={9} autoComplete="postal-code" />
          <Campo rotulo="Rua / Avenida" name="logradouro" defaultValue={e.logradouro ?? ""} maxLength={120} autoComplete="address-line1" />
        </div>
        <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
          <Campo rotulo="Número" name="numero" defaultValue={e.numero ?? ""} maxLength={20} />
          <Campo rotulo="Complemento" name="complemento" defaultValue={e.complemento ?? ""} maxLength={60} autoComplete="address-line2" />
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_100px]">
          <Campo rotulo="Bairro" name="bairro" defaultValue={e.bairro ?? ""} maxLength={80} />
          <Campo rotulo="Cidade" name="cidade" defaultValue={e.cidade ?? ""} maxLength={80} autoComplete="address-level2" />
          <div className="flex flex-col gap-1.5">
            <label htmlFor="uf" className="text-sm font-medium">
              UF
            </label>
            <select
              id="uf"
              name="uf"
              value={uf}
              onChange={(ev) => {
                const v = ev.target.value;
                setUf(v);
                if (!fusoManual && v) setFuso(FUSO_POR_UF[v as UF]);
              }}
              className={select}
            >
              <option value="">—</option>
              {UFS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>
        </div>
      </fieldset>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="fuso" className="text-sm font-medium">
          Fuso horário
        </label>
        <select
          id="fuso"
          name="fuso"
          value={fuso}
          onChange={(ev) => {
            setFuso(ev.target.value);
            setFusoManual(true);
          }}
          aria-describedby="fuso-ajuda"
          className={select}
        >
          {FUSOS.map((f) => (
            <option key={f.valor} value={f.valor}>
              {f.rotulo}
            </option>
          ))}
        </select>
        <p id="fuso-ajuda" className="text-sm text-muted-foreground">
          As batidas desta filial são mostradas neste fuso. Escolhido automaticamente pelo estado.
        </p>
      </div>

      {editando && (
        <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-border px-3 py-2.5">
          <input type="checkbox" checked={ativo} onChange={(ev) => setAtivo(ev.target.checked)} className="mt-1 size-5 shrink-0 accent-[var(--marca)]" />
          <span>
            <span className="block text-sm font-semibold">Filial ativa</span>
            <span className="block text-sm text-muted-foreground">
              Desativada, não aparece para cadastrar funcionários nem conectar tablets novos. O histórico é mantido.
            </span>
          </span>
        </label>
      )}
      {editando && !ativo && filial?.ativo && funcionariosAtivos > 0 && (
        <Aviso tipo="alerta">
          Esta filial tem {funcionariosAtivos} funcionário(s) ativo(s). Transfira-os para outra filial em Funcionários antes de desativar.
        </Aviso>
      )}

      <div className="flex gap-3">
        <Botao type="submit" carregando={pendente} textoCarregando="Salvando…">
          {editando ? "Salvar" : "Cadastrar filial"}
        </Botao>
        {editando && (
          <Link href="/painel/filiais" className="flex min-h-11 items-center rounded-lg px-4 font-semibold hover:bg-muted">
            Cancelar
          </Link>
        )}
      </div>
    </form>
  );
}
