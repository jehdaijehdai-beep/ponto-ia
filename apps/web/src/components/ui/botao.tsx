"use client";

import { Loader2 } from "lucide-react";
import { useFormStatus } from "react-dom";

type Variante = "primario" | "secundario" | "perigo" | "fantasma";

const estilos: Record<Variante, string> = {
  primario: "bg-primary text-on-primary hover:brightness-110 active:brightness-95",
  secundario: "border border-border bg-card text-foreground hover:bg-muted",
  perigo: "bg-destructive text-white hover:brightness-110",
  fantasma: "text-foreground hover:bg-muted",
};

type Props = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variante?: Variante;
  carregando?: boolean;
  textoCarregando?: string;
};

export function Botao({ variante = "primario", carregando, textoCarregando, className = "", children, ...props }: Props) {
  return (
    <button
      {...props}
      disabled={props.disabled || carregando}
      aria-busy={carregando || undefined}
      className={`inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-[15px] font-semibold transition-[filter,background-color] duration-200 disabled:cursor-not-allowed disabled:opacity-60 ${estilos[variante]} ${className}`}
    >
      {carregando && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
      {carregando && textoCarregando ? textoCarregando : children}
    </button>
  );
}

/** Botão de envio que mostra "carregando" enquanto a Server Action roda. */
export function BotaoEnviar(props: Omit<Props, "type" | "carregando">) {
  const { pending } = useFormStatus();
  return <Botao type="submit" carregando={pending} {...props} />;
}
