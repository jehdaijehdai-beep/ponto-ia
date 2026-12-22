"use client";

import { useEffect, useRef } from "react";
import { convidarMembro, type EstadoEquipe } from "@/app/painel/equipe/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";
import { Campo } from "@/components/ui/campo";
import type { PerfilUsuario } from "@/lib/perfis";
import { CamposPerfil } from "./campos-perfil";
import { LinkConvite } from "./link-convite";

export function FormConvite({ meuPerfil, filiais }: { meuPerfil: PerfilUsuario; filiais: { id: string; nome: string }[] }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoEquipe>(convidarMembro, {});
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (estado.sucesso) form.current?.reset();
  }, [estado]);

  return (
    <form ref={form} onSubmit={onSubmit} className="flex flex-col gap-5" noValidate>
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {estado.sucesso && <Aviso tipo="sucesso">{estado.sucesso}</Aviso>}
      {estado.link && <LinkConvite key={estado.link} link={estado.link} />}
      <Campo rotulo="Nome" name="nome" autoComplete="off" required maxLength={120} />
      <Campo rotulo="E-mail" name="email" type="email" autoComplete="off" inputMode="email" required />
      <CamposPerfil meuPerfil={meuPerfil} filiais={filiais} />
      <Botao type="submit" carregando={pendente} textoCarregando="Enviando convite…">Enviar convite</Botao>
    </form>
  );
}
