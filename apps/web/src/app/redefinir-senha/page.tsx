"use client";

import { useActionState } from "react";
import { Aviso } from "@/components/ui/aviso";
import { BotaoEnviar } from "@/components/ui/botao";
import { Campo } from "@/components/ui/campo";
import { redefinirSenha, type EstadoRedefinir } from "./actions";

export default function PaginaRedefinirSenha() {
  const [estado, acao] = useActionState<EstadoRedefinir, FormData>(redefinirSenha, {});

  return (
    <main className="flex min-h-dvh items-center justify-center px-5 py-10">
      <div className="w-full max-w-sm">
        <h1 className="text-2xl font-bold tracking-tight">Defina sua senha</h1>
        <p className="mt-2 text-[15px] text-muted-foreground">
          Depois de salvar, você entra com a nova senha. Por segurança, outras sessões abertas são encerradas.
        </p>
        <form action={acao} className="mt-8 flex flex-col gap-5" noValidate>
          {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
          <Campo
            rotulo="Nova senha"
            name="senha"
            type="password"
            autoComplete="new-password"
            ajuda="Mínimo de 10 caracteres, com letras e números."
            required
            autoFocus
          />
          <Campo rotulo="Confirmar nova senha" name="confirmar" type="password" autoComplete="new-password" required />
          <BotaoEnviar textoCarregando="Salvando…" className="w-full">
            Salvar nova senha
          </BotaoEnviar>
        </form>
      </div>
    </main>
  );
}
