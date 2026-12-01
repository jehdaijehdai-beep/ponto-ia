"use client";

import { Printer } from "lucide-react";
import { Botao } from "@/components/ui/botao";

export function BotaoImprimir() {
  return (
    <Botao type="button" onClick={() => window.print()}>
      <Printer className="size-4" aria-hidden="true" /> Imprimir
    </Botao>
  );
}
