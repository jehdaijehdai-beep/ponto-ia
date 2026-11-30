"use client";

import { Eye, EyeOff } from "lucide-react";
import { useId, useState } from "react";

type Props = React.InputHTMLAttributes<HTMLInputElement> & {
  rotulo: string;
  erro?: string;
  ajuda?: string;
};

/** Campo com rótulo visível, ajuda e erro ligados por aria-describedby. */
export function Campo({ rotulo, erro, ajuda, type = "text", className = "", ...props }: Props) {
  const id = useId();
  const [mostrar, setMostrar] = useState(false);
  const ehSenha = type === "password";
  const descricao = [ajuda && `${id}-ajuda`, erro && `${id}-erro`].filter(Boolean).join(" ") || undefined;

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {rotulo}
      </label>
      <div className="relative">
        <input
          id={id}
          type={ehSenha && mostrar ? "text" : type}
          aria-invalid={erro ? true : undefined}
          aria-describedby={descricao}
          className={`min-h-11 w-full rounded-lg border bg-card px-3 text-base text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus-visible:outline-3 focus-visible:outline-offset-0 ${
            erro ? "border-destructive" : "border-border"
          } ${ehSenha ? "pr-12" : ""}`}
          {...props}
        />
        {ehSenha && (
          <button
            type="button"
            onClick={() => setMostrar((v) => !v)}
            aria-label={mostrar ? "Ocultar senha" : "Mostrar senha"}
            aria-pressed={mostrar}
            className="absolute inset-y-0 right-0 flex w-11 cursor-pointer items-center justify-center rounded-r-lg text-muted-foreground hover:text-foreground"
          >
            {mostrar ? <EyeOff className="size-5" aria-hidden="true" /> : <Eye className="size-5" aria-hidden="true" />}
          </button>
        )}
      </div>
      {ajuda && !erro && (
        <p id={`${id}-ajuda`} className="text-sm text-muted-foreground">
          {ajuda}
        </p>
      )}
      {erro && (
        <p id={`${id}-erro`} className="text-sm font-medium text-destructive">
          {erro}
        </p>
      )}
    </div>
  );
}
