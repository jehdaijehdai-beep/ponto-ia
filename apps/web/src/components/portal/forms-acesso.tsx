"use client";

import { useActionState, useEffect } from "react";
import { criarSenhaPortal, entrarPortal, type EstadoPortal, type EstadoSenha } from "@/app/meu-ponto/actions";
import { Aviso } from "@/components/ui/aviso";
import { BotaoEnviar } from "@/components/ui/botao";
import { Campo } from "@/components/ui/campo";

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

/** "52998224725" -> "529.982.247-25" enquanto digita. */
function mascaraCpf(e: React.FormEvent<HTMLInputElement>) {
  const d = e.currentTarget.value.replace(/\D/g, "").slice(0, 11);
  e.currentTarget.value = d.replace(/^(\d{3})(\d)/, "$1.$2").replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d{1,2})$/, ".$1-$2");
}

export function FormEntrarPortal({ slug }: { slug: string | null }) {
  const [estado, acao] = useActionState<EstadoPortal, FormData>(entrarPortal, {});
  const mostrarCaptcha = !!estado.exigeCaptcha && !!SITE_KEY;

  useEffect(() => {
    if (!mostrarCaptcha || document.getElementById("cf-turnstile-script")) return;
    const s = document.createElement("script");
    s.id = "cf-turnstile-script";
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
    s.async = true;
    document.head.appendChild(s);
  }, [mostrarCaptcha]);

  return (
    <form action={acao} className="flex flex-col gap-5" noValidate>
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {slug && <input type="hidden" name="slug" value={slug} />}
      <Campo rotulo="CPF" name="cpf" inputMode="numeric" autoComplete="username" placeholder="000.000.000-00" maxLength={14} onInput={mascaraCpf} defaultValue={estado.cpf} required autoFocus />
      <div className="flex flex-col gap-2">
        <Campo rotulo="Senha" name="senha" type="password" autoComplete="current-password" required />
        <p className="text-sm text-muted-foreground">Esqueceu a senha ou é o primeiro acesso? Peça ao RH o link de acesso.</p>
      </div>
      {mostrarCaptcha && <div className="cf-turnstile" data-sitekey={SITE_KEY} data-language="pt-br" />}
      <BotaoEnviar textoCarregando="Entrando…" className="w-full">
        Entrar
      </BotaoEnviar>
    </form>
  );
}

export function FormCriarSenha({ token }: { token: string }) {
  const [estado, acao] = useActionState<EstadoSenha, FormData>(criarSenhaPortal, {});
  return (
    <form action={acao} className="flex flex-col gap-5" noValidate>
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      <input type="hidden" name="token" value={token} />
      <Campo rotulo="Seu CPF" name="cpf" inputMode="numeric" autoComplete="username" placeholder="000.000.000-00" maxLength={14} onInput={mascaraCpf} required autoFocus />
      <Campo rotulo="Crie uma senha" name="senha" type="password" autoComplete="new-password" ajuda="Pelo menos 10 caracteres, com letras e números." required />
      <Campo rotulo="Repita a senha" name="confirmar" type="password" autoComplete="new-password" required />
      <BotaoEnviar textoCarregando="Criando acesso…" className="w-full">
        Criar senha e entrar
      </BotaoEnviar>
    </form>
  );
}
