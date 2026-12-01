"use client";

import { Bell, BellOff, Send, Share, Smartphone, Trash2 } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { enviarNotificacaoTeste, removerInscricao, salvarInscricao, type EstadoNotificacao } from "@/app/painel/notificacoes/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";

type Aparelho = { id: string; descricao: string | null; endpoint: string; criado_em: string; ultimo_envio_em: string | null };

const formato = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

function chaveParaBytes(base64: string) {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const bruto = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bruto, (c) => c.charCodeAt(0));
}

function descreverAparelho() {
  const ua = navigator.userAgent;
  const sistema = /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : "Computador";
  const nav = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Navegador";
  return `${nav} · ${sistema}`;
}

type Situacao = "carregando" | "sem-suporte" | "ios-instalar" | "bloqueado" | "inativo" | "ativo";

export function AtivarNotificacoes({ chavePublica, aparelhos }: { chavePublica: string; aparelhos: Aparelho[] }) {
  const [situacao, setSituacao] = useState<Situacao>("carregando");
  const [meuEndpoint, setMeuEndpoint] = useState<string | null>(null);
  const [estado, setEstado] = useState<EstadoNotificacao>({});
  const [ocupado, iniciar] = useTransition();

  useEffect(() => {
    void (async () => {
      const ios = /iPhone|iPad/.test(navigator.userAgent);
      const instalado = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setSituacao(ios && !instalado ? "ios-instalar" : "sem-suporte");
        return;
      }
      if (Notification.permission === "denied") return setSituacao("bloqueado");
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      setMeuEndpoint(sub?.endpoint ?? null);
      setSituacao(sub ? "ativo" : "inativo");
    })();
  }, []);

  const esteAparelhoNaLista = !!meuEndpoint && aparelhos.some((a) => a.endpoint === meuEndpoint);

  function ativar() {
    setEstado({});
    iniciar(async () => {
      try {
        const permissao = await Notification.requestPermission();
        if (permissao !== "granted") {
          setSituacao(permissao === "denied" ? "bloqueado" : "inativo");
          return;
        }
        const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
        await navigator.serviceWorker.ready;
        const sub =
          (await reg.pushManager.getSubscription()) ??
          (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chaveParaBytes(chavePublica) }));
        const r = await salvarInscricao(sub.toJSON(), descreverAparelho());
        setEstado(r);
        if (!r.erro) {
          setMeuEndpoint(sub.endpoint);
          setSituacao("ativo");
        }
      } catch {
        setEstado({ erro: "Não foi possível ativar neste navegador." });
      }
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {estado.sucesso && <Aviso tipo="sucesso">{estado.sucesso}</Aviso>}

      {situacao === "ios-instalar" && (
        <Aviso tipo="info">
          <p className="font-semibold">No iPhone, instale o painel primeiro:</p>
          <ol className="mt-1 list-decimal pl-5">
            <li>
              No Safari, toque em <Share className="inline size-4" aria-label="Compartilhar" /> (Compartilhar).
            </li>
            <li>Escolha &quot;Adicionar à Tela de Início&quot;.</li>
            <li>Abra o Ponto.IA pelo ícone novo e volte a esta tela.</li>
          </ol>
        </Aviso>
      )}
      {situacao === "sem-suporte" && <Aviso tipo="alerta">Este navegador não aceita notificações. Use Chrome, Edge, Firefox ou Safari atualizados.</Aviso>}
      {situacao === "bloqueado" && (
        <Aviso tipo="alerta">
          As notificações estão bloqueadas para este site. Libere nas configurações do navegador (ícone de cadeado ao lado do endereço) e volte aqui.
        </Aviso>
      )}

      {(situacao === "inativo" || (situacao === "ativo" && !esteAparelhoNaLista)) && (
        <Botao type="button" onClick={ativar} carregando={ocupado} textoCarregando="Ativando…" className="w-fit">
          <Bell className="size-4" aria-hidden="true" /> Ativar notificações neste aparelho
        </Botao>
      )}
      {situacao === "ativo" && esteAparelhoNaLista && (
        <p className="flex items-center gap-2 text-sm font-semibold text-green-800">
          <Bell className="size-4" aria-hidden="true" /> Este aparelho recebe as notificações.
        </p>
      )}

      <div>
        <h3 className="mb-2 text-sm font-semibold">Aparelhos que recebem as suas notificações</h3>
        {aparelhos.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <BellOff className="size-4" aria-hidden="true" /> Nenhum aparelho ativado ainda.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {aparelhos.map((a) => (
              <li key={a.id} className="flex items-center gap-3 px-3 py-2">
                <Smartphone className="size-5 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium">
                    {a.descricao ?? "Aparelho"} {a.endpoint === meuEndpoint && <span className="text-muted-foreground">(este)</span>}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Ativado em {formato.format(new Date(a.criado_em))}
                    {a.ultimo_envio_em && ` · último aviso ${formato.format(new Date(a.ultimo_envio_em))}`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => iniciar(async () => setEstado(await removerInscricao(a.id)))}
                  className="flex size-11 cursor-pointer items-center justify-center rounded-lg text-destructive hover:bg-red-50"
                  aria-label={`Remover ${a.descricao ?? "aparelho"}`}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {aparelhos.length > 0 && (
        <Botao type="button" variante="secundario" disabled={ocupado} onClick={() => iniciar(async () => setEstado(await enviarNotificacaoTeste()))} className="w-fit">
          <Send className="size-4" aria-hidden="true" /> Enviar notificação de teste
        </Botao>
      )}
    </div>
  );
}
