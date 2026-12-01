"use client";

import Link from "next/link";
import { useActionState, useEffect } from "react";
import { entrar, type EstadoLogin } from "@/app/login/actions";
import { Aviso } from "@/components/ui/aviso";
import { BotaoEnviar } from "@/components/ui/botao";
import { Campo } from "@/components/ui/campo";

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

export function LoginForm({ slug }: { slug: string | null }) {
  const [estado, acao] = useActionState<EstadoLogin, FormData>(entrar, {});
  const mostrarCaptcha = !!estado.exigeCaptcha && !!SITE_KEY;

  useEffect(() => {
    if (!mostrarCaptcha || document.getElementById("cf-turnstile-script")) return;
    const s = document.createElement("script");
    s.id = "cf-turnstile-script";
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
    s.async = true;
    document.head.appendChild(s);
  }, [mostrarCaptcha]);

  const linkEsqueci = slug ? `/esqueci-senha?empresa=${encodeURIComponent(slug)}` : "/esqueci-senha";

  return (
    <form action={acao} className="flex flex-col gap-5" noValidate>
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {slug && <input type="hidden" name="slug" value={slug} />}

      <Campo
        rotulo="E-mail"
        name="email"
        type="email"
        autoComplete="username"
        inputMode="email"
        defaultValue={estado.email}
        required
        autoFocus
      />

      <div className="flex flex-col gap-2">
        <Campo rotulo="Senha" name="senha" type="password" autoComplete="current-password" required />
        <Link
          href={linkEsqueci}
          className="inline-flex min-h-11 items-center self-end rounded text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          Esqueci minha senha
        </Link>
      </div>

      {mostrarCaptcha && <div className="cf-turnstile" data-sitekey={SITE_KEY} data-language="pt-br" />}

      <BotaoEnviar textoCarregando="Entrando…" className="w-full">
        Entrar
      </BotaoEnviar>
    </form>
  );
}
