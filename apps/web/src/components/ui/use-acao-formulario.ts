"use client";

import { useActionState, useTransition, type FormEvent } from "react";

/**
 * Envia uma Server Action sem o "reset automático" do React 19 em <form action>.
 * Assim, se o servidor devolver um erro, o que a pessoa preencheu (inclusive
 * arquivos escolhidos) continua no formulário.
 */
export function useAcaoFormulario<S>(acao: (anterior: Awaited<S>, dados: FormData) => S | Promise<S>, inicial: Awaited<S>) {
  const [estado, despachar, pendente] = useActionState<S, FormData>(acao, inicial);
  const [, iniciar] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Inclui o botão clicado (name/value), para formulários com mais de um botão de envio.
    const botao = (e.nativeEvent as SubmitEvent).submitter;
    const dados = new FormData(e.currentTarget, botao instanceof HTMLButtonElement && botao.name ? botao : null);
    iniciar(() => despachar(dados));
  }

  return { estado, onSubmit, pendente };
}
