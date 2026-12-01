"use client";

import Link from "next/link";
import { useState } from "react";
import { atualizarMembro, type EstadoEquipe } from "@/app/painel/equipe/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";
import type { PerfilUsuario } from "@/lib/perfis";
import { CamposPerfil } from "./campos-perfil";

type Props = {
  meuPerfil: PerfilUsuario;
  filiais: { id: string; nome: string }[];
  membro: { usuario_id: string; perfil: PerfilUsuario; filiais_permitidas: string[] | null; ativo: boolean };
};

export function FormEditarMembro({ meuPerfil, filiais, membro }: Props) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoEquipe>(atualizarMembro, {});
  const [ativo, setAtivo] = useState(membro.ativo);

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5" noValidate>
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      <input type="hidden" name="usuarioId" value={membro.usuario_id} />
      <input type="hidden" name="ativo" value={ativo ? "sim" : "nao"} />

      <CamposPerfil
        meuPerfil={meuPerfil}
        filiais={filiais}
        perfilInicial={membro.perfil}
        filiaisIniciais={membro.filiais_permitidas}
      />

      <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-border px-3 py-2.5">
        <input
          type="checkbox"
          checked={ativo}
          onChange={(e) => setAtivo(e.target.checked)}
          className="mt-1 size-5 shrink-0 accent-[var(--marca)]"
        />
        <span>
          <span className="block text-sm font-semibold">Acesso ativo</span>
          <span className="block text-sm text-muted-foreground">
            Desmarque para bloquear o acesso imediatamente. O histórico é mantido.
          </span>
        </span>
      </label>

      {!ativo && membro.ativo && (
        <Aviso tipo="alerta">Ao salvar, esta pessoa perde o acesso à empresa na mesma hora.</Aviso>
      )}

      <div className="flex gap-3">
        <Botao type="submit" carregando={pendente} textoCarregando="Salvando…">Salvar alterações</Botao>
        <Link href="/painel/equipe" className="flex min-h-11 items-center rounded-lg px-4 text-[15px] font-semibold hover:bg-muted">
          Cancelar
        </Link>
      </div>
    </form>
  );
}
