"use client";

import { useState } from "react";
import { salvarWhatsapp, type EstadoFuncionario } from "@/app/painel/funcionarios/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";

export function FormWhatsapp({ funcionarioId, mascarado, desde }: { funcionarioId: string; mascarado: string | null; desde: string | null }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoFuncionario>(salvarWhatsapp, {});
  const [aceite, setAceite] = useState(false);
  const [acao, setAcao] = useState<"salvar" | "sair">("salvar");
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {estado.sucesso && <Aviso tipo="sucesso">{estado.sucesso}</Aviso>}
      <input type="hidden" name="funcionario" value={funcionarioId} />
      <input type="hidden" name="acao" value={acao} />
      {mascarado && (
        <p className="text-sm">
          Recebe mensagens em <strong className="tabular-nums">{mascarado}</strong>
          {desde ? ` · autorizou em ${desde}` : ""}.
        </p>
      )}
      <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
        {mascarado ? "Trocar número (DDD + número)" : "Número do WhatsApp (DDD + número)"}
        <input name="numero" inputMode="tel" placeholder="(85) 99999-9999" maxLength={20} className="min-h-11 rounded-lg border border-border bg-card px-3 text-base font-normal" />
      </label>
      <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-border px-3 py-2.5">
        <input type="checkbox" name="aceite" value="sim" checked={aceite} onChange={(e) => setAceite(e.target.checked)} className="mt-1 size-5 shrink-0 accent-[var(--marca)]" />
        <span className="text-sm">
          <span className="block font-semibold">O funcionário autorizou receber mensagens do ponto pelo WhatsApp</span>
          <span className="block text-muted-foreground">Comprovante das batidas, próxima folga e saldo de horas. Ele pode pedir para sair a qualquer momento (LGPD).</span>
        </span>
      </label>
      <div className="flex flex-wrap gap-2">
        <Botao type="submit" carregando={pendente && acao === "salvar"} textoCarregando="Salvando…" onClick={() => setAcao("salvar")}>
          Salvar WhatsApp
        </Botao>
        {mascarado && (
          <Botao type="submit" variante="fantasma" carregando={pendente && acao === "sair"} onClick={() => setAcao("sair")}>
            Funcionário pediu para sair
          </Botao>
        )}
      </div>
    </form>
  );
}
