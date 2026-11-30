"use client";

import { Copy, Check, Smartphone } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import {
  iniciarCadastro2FA,
  verificar2FA,
  type EstadoCadastro2FA,
  type EstadoVerificar2FA,
} from "@/app/login/2fa/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao, BotaoEnviar } from "@/components/ui/botao";
import { Campo } from "@/components/ui/campo";

function CampoCodigo({ erro }: { erro?: string }) {
  return (
    <Campo
      rotulo="Código de 6 números"
      name="codigo"
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9]{6}"
      maxLength={6}
      required
      autoFocus
      erro={erro}
      className="[&_input]:text-center [&_input]:text-2xl [&_input]:tracking-[0.4em]"
    />
  );
}

/** Login com 2FA já cadastrado. */
export function Verificar2FA({ proximo }: { proximo?: string }) {
  const [estado, acao] = useActionState<EstadoVerificar2FA, FormData>(verificar2FA, {});
  return (
    <form action={acao} className="flex flex-col gap-5" noValidate>
      {proximo && <input type="hidden" name="next" value={proximo} />}
      <p className="flex items-start gap-3 text-[15px] text-muted-foreground">
        <Smartphone className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
        Abra o aplicativo autenticador (Google Authenticator, Microsoft Authenticator, 1Password…) e digite o código
        do Ponto.IA.
      </p>
      <CampoCodigo erro={estado.erro} />
      <BotaoEnviar textoCarregando="Verificando…" className="w-full">
        Verificar
      </BotaoEnviar>
    </form>
  );
}

/** Primeiro acesso: cadastrar o aplicativo autenticador. */
export function Cadastrar2FA() {
  const [cadastro, setCadastro] = useState<EstadoCadastro2FA>({});
  const [iniciando, iniciar] = useTransition();
  const [estado, acao] = useActionState<EstadoVerificar2FA, FormData>(verificar2FA, {});
  const [copiado, setCopiado] = useState(false);

  if (!cadastro.factorId) {
    return (
      <div className="flex flex-col gap-5">
        <Aviso tipo="info">
          Seu perfil acessa dados de funcionários. Por segurança, é obrigatório ativar a verificação em duas etapas.
        </Aviso>
        <ol className="list-decimal space-y-2 pl-5 text-[15px] text-muted-foreground">
          <li>Instale um aplicativo autenticador no celular.</li>
          <li>Leia o QR Code que vamos mostrar.</li>
          <li>Digite o código de 6 números gerado pelo aplicativo.</li>
        </ol>
        {cadastro.erro && <Aviso tipo="erro">{cadastro.erro}</Aviso>}
        <Botao
          className="w-full"
          carregando={iniciando}
          textoCarregando="Preparando…"
          onClick={() => iniciar(async () => setCadastro(await iniciarCadastro2FA()))}
        >
          Configurar autenticador
        </Botao>
      </div>
    );
  }

  return (
    <form action={acao} className="flex flex-col gap-5" noValidate>
      <input type="hidden" name="factorId" value={cadastro.factorId} />
      <div className="flex justify-center rounded-xl border border-border bg-white p-4">
        {/* QR Code em data:image/svg+xml gerado pelo Supabase Auth */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={cadastro.qr} alt="QR Code para cadastrar o Ponto.IA no aplicativo autenticador" className="size-48" />
      </div>
      <div className="text-sm text-muted-foreground">
        <p>Não consegue ler o QR Code? Digite esta chave no aplicativo:</p>
        <div className="mt-2 flex items-center gap-2">
          <code className="flex-1 rounded-md bg-muted px-3 py-2 font-mono text-xs break-all text-foreground">
            {cadastro.segredo}
          </code>
          <button
            type="button"
            className="flex size-11 cursor-pointer items-center justify-center rounded-lg border border-border hover:bg-muted"
            aria-label={copiado ? "Chave copiada" : "Copiar chave"}
            onClick={async () => {
              await navigator.clipboard.writeText(cadastro.segredo ?? "");
              setCopiado(true);
              setTimeout(() => setCopiado(false), 2000);
            }}
          >
            {copiado ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
          </button>
        </div>
      </div>
      <CampoCodigo erro={estado.erro} />
      <BotaoEnviar textoCarregando="Ativando…" className="w-full">
        Ativar verificação em duas etapas
      </BotaoEnviar>
    </form>
  );
}
