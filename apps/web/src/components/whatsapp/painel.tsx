"use client";

import { Loader2, Plug, QrCode, Send, Unplug } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { conectar, consultarStatus, desconectar, enviarTeste, salvarConfiguracao, salvarOpcoes, type EstadoWhatsApp } from "@/app/painel/whatsapp/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { Campo } from "@/components/ui/campo";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";

export function FormConfiguracao({ servidor, temToken }: { servidor: string; temToken: boolean }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoWhatsApp>(salvarConfiguracao, {});
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {estado.sucesso && <Aviso tipo="sucesso">{estado.sucesso}</Aviso>}
      <Campo rotulo="Endereço do servidor UAZAPI" name="servidor" defaultValue={servidor} placeholder="https://minha-empresa.uazapi.com" autoComplete="off" required />
      <Campo
        rotulo={temToken ? "Token da instância (deixe em branco para manter o atual)" : "Token da instância"}
        name="token"
        type="password"
        autoComplete="off"
        ajuda="Fica guardado no cofre do banco de dados e nunca volta para a tela."
      />
      <Botao type="submit" carregando={pendente} textoCarregando="Salvando…" className="w-full sm:w-fit">
        Salvar
      </Botao>
    </form>
  );
}

export function Conexao({ statusInicial, numeroInicial }: { statusInicial: string; numeroInicial: string | null }) {
  const [estado, setEstado] = useState<EstadoWhatsApp>({ status: statusInicial, numero: numeroInicial });
  const [ocupado, iniciar] = useTransition();
  // "conectando" já basta: a UAZAPI costuma gerar o QR Code alguns segundos depois do pedido.
  const aguardando = estado.status === "conectando" && !estado.erro;

  // Enquanto conecta, confere a cada 4 s: busca o QR (que também se renova) e vê se o celular já leu.
  // Para depois de 3 minutos para não ficar consultando com a tela esquecida aberta.
  useEffect(() => {
    if (!aguardando) return;
    const inicio = Date.now();
    const t = setInterval(async () => {
      if (Date.now() - inicio > 180_000) {
        clearInterval(t);
        setEstado((a) => ({ ...a, status: "desconectado", qrcode: null, paircode: null, erro: "O QR Code expirou. Clique em Conectar para gerar outro." }));
        return;
      }
      const r = await consultarStatus();
      if (r.erro) {
        setEstado((a) => ({ ...a, erro: r.erro }));
        return;
      }
      setEstado((a) =>
        r.status === "desconectado" && a.status === "conectando"
          ? { ...a, ...r, erro: "A UAZAPI encerrou a tentativa sem gerar o QR Code. Clique em Conectar de novo." }
          : { ...a, ...r, qrcode: r.status === "conectado" ? null : (r.qrcode ?? a.qrcode), paircode: r.status === "conectado" ? null : (r.paircode ?? a.paircode) },
      );
    }, 4000);
    return () => clearInterval(t);
  }, [aguardando]);

  const conectado = estado.status === "conectado";
  return (
    <div className="flex flex-col gap-3">
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {estado.sucesso && <Aviso tipo="sucesso">{estado.sucesso}</Aviso>}
      <p className="flex items-center gap-2 text-sm" role="status">
        <span className={`size-2.5 rounded-full ${conectado ? "bg-green-600" : aguardando ? "bg-orange-500" : "bg-muted-foreground"}`} aria-hidden="true" />
        {conectado
          ? `Conectado${estado.numero ? ` ao número +${estado.numero}` : ""}`
          : aguardando
            ? estado.qrcode || estado.paircode
              ? "Aguardando a leitura do QR Code…"
              : "Gerando o QR Code… (pode levar alguns segundos)"
            : "Desconectado"}
      </p>
      {aguardando && !estado.qrcode && !estado.paircode && (
        <div className="flex size-56 items-center justify-center rounded-lg border border-dashed border-border" aria-hidden="true">
          <Loader2 className="size-8 animate-spin text-muted-foreground" />
        </div>
      )}
      {aguardando && !estado.qrcode && estado.paircode && (
        <p className="text-sm">
          No celular da empresa: WhatsApp → Aparelhos conectados → Conectar um aparelho → Conectar com número de telefone. Código: <strong className="font-mono">{estado.paircode}</strong>
        </p>
      )}
      {aguardando && estado.qrcode && (
        <div className="flex flex-col items-start gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={estado.qrcode} alt="QR Code para conectar o WhatsApp da empresa" className="size-56 rounded-lg border border-border bg-white p-2" />
          <p className="text-sm text-muted-foreground">No celular da empresa: WhatsApp → Aparelhos conectados → Conectar um aparelho → aponte para o QR Code.</p>
          {estado.paircode && <p className="text-sm">Ou use o código de pareamento: <strong className="font-mono">{estado.paircode}</strong></p>}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {!conectado && (
          <Botao type="button" carregando={ocupado} textoCarregando="Pedindo QR Code…" onClick={() => iniciar(async () => setEstado(await conectar()))}>
            <QrCode className="size-4" aria-hidden="true" /> {aguardando ? "Gerar novo QR Code" : "Conectar"}
          </Botao>
        )}
        <Botao type="button" variante="secundario" disabled={ocupado} onClick={() => iniciar(async () => setEstado(await consultarStatus()))}>
          {ocupado ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Plug className="size-4" aria-hidden="true" />} Conferir conexão
        </Botao>
        {conectado && (
          <Botao type="button" variante="fantasma" disabled={ocupado} onClick={() => iniciar(async () => setEstado(await desconectar()))}>
            <Unplug className="size-4" aria-hidden="true" /> Desconectar
          </Botao>
        )}
      </div>
    </div>
  );
}

export function EnviarTeste() {
  const [numero, setNumero] = useState("");
  const [estado, setEstado] = useState<EstadoWhatsApp>({});
  const [ocupado, iniciar] = useTransition();
  return (
    <div className="flex flex-col gap-2">
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {estado.sucesso && <Aviso tipo="sucesso">{estado.sucesso}</Aviso>}
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-medium">
          Número para o teste (DDD + número)
          <input value={numero} onChange={(e) => setNumero(e.target.value)} inputMode="tel" placeholder="(85) 99999-9999" maxLength={20} className="min-h-11 rounded-lg border border-border bg-card px-3 text-base font-normal" />
        </label>
        <Botao type="button" carregando={ocupado} onClick={() => iniciar(async () => setEstado(await enviarTeste(numero)))}>
          <Send className="size-4" aria-hidden="true" /> Enviar teste
        </Botao>
      </div>
    </div>
  );
}

export function FormOpcoes({ cartao, lembrete, aviso }: { cartao: boolean; lembrete: boolean; aviso: boolean }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoWhatsApp>(salvarOpcoes, {});
  const [v, setV] = useState({ cartao, lembrete, aviso });
  const opcoes = [
    ["cartao", "Cartão da batida para o funcionário", "A cada batida: horário, filial, próxima folga, saldo do banco de horas e link do comprovante. Na saída, o resumo do dia."],
    ["lembrete", "Lembrete na véspera da folga", "Às 18h do dia anterior: “Amanhã é sua folga”."],
    ["aviso", "Avisar quando alguém bater ponto em dia de folga", "Vai para quem cadastrou o WhatsApp em Notificações (e o funcionário vê o aviso no cartão)."],
  ] as const;
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3" noValidate>
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {estado.sucesso && <Aviso tipo="sucesso">{estado.sucesso}</Aviso>}
      {opcoes.map(([nome, titulo, descricao]) => (
        <label key={nome} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-border px-3 py-2.5">
          <input type="checkbox" checked={v[nome]} onChange={(e) => setV((a) => ({ ...a, [nome]: e.target.checked }))} className="mt-1 size-5 shrink-0 accent-[var(--marca)]" />
          <input type="hidden" name={nome} value={v[nome] ? "sim" : "nao"} />
          <span>
            <span className="block text-sm font-semibold">{titulo}</span>
            <span className="block text-sm text-muted-foreground">{descricao}</span>
          </span>
        </label>
      ))}
      <Botao type="submit" carregando={pendente} textoCarregando="Salvando…" className="w-full sm:w-fit">
        Salvar opções
      </Botao>
      <p className="text-xs text-muted-foreground">Só recebem mensagens os funcionários que autorizaram (no cadastro de cada um).</p>
    </form>
  );
}
