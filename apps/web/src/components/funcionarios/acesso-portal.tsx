"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { definirAcessoPortal, gerarLinkPortal, type EstadoLinkPortal } from "@/app/painel/funcionarios/portal-actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";

export type SituacaoPortal = {
  temConta: boolean;
  ativo: boolean;
  ultimoAcesso: string | null;
  linkValidoAte: string | null;
};

/** Cartão "Acesso ao Meu ponto" no cadastro do funcionário. */
export function AcessoPortal({ funcionarioId, situacao, temWhatsapp }: { funcionarioId: string; situacao: SituacaoPortal; temWhatsapp: boolean }) {
  const link = useAcaoFormulario<EstadoLinkPortal>(gerarLinkPortal, {});
  const bloqueio = useAcaoFormulario<EstadoLinkPortal>(definirAcessoPortal, {});
  const [whatsapp, setWhatsapp] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const estado = bloqueio.estado.erro || bloqueio.estado.sucesso ? bloqueio.estado : link.estado;

  async function copiar() {
    if (!link.estado.link) return;
    await navigator.clipboard.writeText(link.estado.link);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  }

  return (
    <div className="flex flex-col gap-4">
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {estado.sucesso && <Aviso tipo="sucesso">{estado.sucesso}</Aviso>}

      <p className="text-sm">
        {!situacao.ativo ? (
          <strong>Acesso bloqueado.</strong>
        ) : situacao.temConta ? (
          <>
            <strong>Acesso ativo.</strong> {situacao.ultimoAcesso ? `Último acesso em ${situacao.ultimoAcesso}.` : "Ainda não entrou depois de criar a senha."}
          </>
        ) : situacao.linkValidoAte ? (
          <>
            <strong>Link enviado</strong>, aguardando o funcionário criar a senha (vale até {situacao.linkValidoAte}).
          </>
        ) : (
          <strong>Ainda sem acesso.</strong>
        )}
      </p>

      {link.estado.link && (
        <div className="flex flex-col gap-3 rounded-lg border border-border p-3 sm:flex-row sm:items-center">
          {link.estado.qr && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={link.estado.qr} alt="QR Code do link de primeiro acesso" width={140} height={140} className="size-[140px] shrink-0 self-center rounded bg-white" />
          )}
          <div className="flex min-w-0 flex-col gap-2">
            <p className="text-sm text-muted-foreground">Peça para o funcionário ler o QR Code com o celular ou envie o link. Vale até {link.estado.expira}, uma única vez.</p>
            <input readOnly value={link.estado.link} aria-label="Link de primeiro acesso" onFocus={(e) => e.currentTarget.select()} className="min-h-11 w-full rounded-lg border border-border bg-muted px-3 font-mono text-xs" />
            <Botao type="button" variante="secundario" onClick={copiar} className="self-start">
              {copiado ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />} {copiado ? "Copiado" : "Copiar link"}
            </Botao>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {situacao.ativo && (
          <form onSubmit={link.onSubmit}>
            <input type="hidden" name="funcionario" value={funcionarioId} />
            <input type="hidden" name="whatsapp" value={whatsapp ? "sim" : "nao"} />
            <div className="flex flex-wrap gap-2">
              <Botao type="submit" carregando={link.pendente && !whatsapp} textoCarregando="Gerando…" onClick={() => setWhatsapp(false)}>
                {situacao.temConta ? "Gerar link para nova senha" : "Gerar link de acesso"}
              </Botao>
              {temWhatsapp && (
                <Botao type="submit" variante="secundario" carregando={link.pendente && whatsapp} textoCarregando="Enviando…" onClick={() => setWhatsapp(true)}>
                  Gerar e enviar no WhatsApp
                </Botao>
              )}
            </div>
          </form>
        )}
        {(situacao.temConta || !situacao.ativo) && (
          <form onSubmit={bloqueio.onSubmit}>
            <input type="hidden" name="funcionario" value={funcionarioId} />
            <input type="hidden" name="ativo" value={situacao.ativo ? "nao" : "sim"} />
            <Botao type="submit" variante={situacao.ativo ? "fantasma" : "secundario"} carregando={bloqueio.pendente}>
              {situacao.ativo ? "Bloquear acesso" : "Liberar acesso"}
            </Botao>
          </form>
        )}
      </div>
    </div>
  );
}
