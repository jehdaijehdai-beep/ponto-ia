"use client";

import { browserSupportsWebAuthn, platformAuthenticatorIsAvailable, startRegistration } from "@simplewebauthn/browser";
import { Fingerprint, Smartphone, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { concluirCadastroDigital, desligarMinhaDigital, iniciarCadastroDigital } from "@/app/meu-ponto/(portal)/bater/digital-actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { Campo } from "@/components/ui/campo";

export type MinhaChave = { id: string; aparelho: string | null; criado_em: string; usado_em: string | null };

const data = (iso: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(iso));

/** Ativar a digital do próprio celular para bater o ponto, e desligar celulares antigos. A digital nunca sai do aparelho. */
export function AtivarDigital({ chaves }: { chaves: MinhaChave[] }) {
  const router = useRouter();
  const [suporte, setSuporte] = useState<"verificando" | "sim" | "nao">("verificando");
  const [aberto, setAberto] = useState(false);
  const [senha, setSenha] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);

  useEffect(() => {
    if (!browserSupportsWebAuthn()) {
      queueMicrotask(() => setSuporte("nao"));
      return;
    }
    platformAuthenticatorIsAvailable()
      .then((ok) => setSuporte(ok ? "sim" : "nao"))
      .catch(() => setSuporte("nao"));
  }, []);

  async function ativar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setSucesso(null);
    setEnviando(true);
    try {
      const pedido = await iniciarCadastroDigital(senha);
      if (!pedido.ok) return setErro(pedido.erro);
      let resposta;
      try {
        resposta = await startRegistration({ optionsJSON: pedido.opcoes });
      } catch (falha) {
        const nome = falha instanceof Error ? falha.name : "";
        return setErro(
          nome === "InvalidStateError"
            ? "A digital deste celular já está ativada."
            : nome === "NotAllowedError" || nome === "AbortError"
              ? "A digital não foi confirmada. Tente de novo e encoste o dedo quando o celular pedir."
              : "Não foi possível ativar a digital neste celular.",
        );
      }
      const r = await concluirCadastroDigital(resposta);
      if (!r.ok) return setErro(r.erro);
      setSenha("");
      setAberto(false);
      setSucesso("Digital ativada. Agora é só tocar em \u201cRegistrar com a digital\u201d.");
      router.refresh();
    } catch {
      setErro("Sem conexão. Confira a internet e tente de novo.");
    } finally {
      setEnviando(false);
    }
  }

  async function desligar(id: string) {
    setErro(null);
    setSucesso(null);
    const r = await desligarMinhaDigital(id).catch(() => ({ ok: false as const, erro: "Sem conexão. Tente de novo." }));
    if (!r.ok) return setErro(r.erro);
    setSucesso("Celular desligado.");
    router.refresh();
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4" aria-labelledby="titulo-digital">
      <h2 id="titulo-digital" className="flex items-center gap-2 font-semibold">
        <Fingerprint className="size-5 text-primary" aria-hidden="true" /> Bater com a digital
      </h2>
      <p className="text-sm text-muted-foreground">
        Use o leitor de digital (ou o rosto) do seu celular no lugar da senha e da selfie. A sua digital fica só no celular: o Ponto.IA nunca recebe nem guarda a digital.
      </p>

      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {sucesso && <Aviso tipo="sucesso">{sucesso}</Aviso>}

      {chaves.length > 0 && (
        <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
          {chaves.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 p-3">
              <div className="flex min-w-0 items-center gap-2">
                <Smartphone className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="truncate font-medium">{c.aparelho ?? "Celular"}</p>
                  <p className="text-xs text-muted-foreground">
                    Ativado em {data(c.criado_em)}
                    {c.usado_em ? ` · usado em ${data(c.usado_em)}` : ""}
                  </p>
                </div>
              </div>
              <Botao type="button" variante="fantasma" onClick={() => void desligar(c.id)} aria-label={`Desligar a digital de ${c.aparelho ?? "este celular"}`}>
                <Trash2 className="size-4" aria-hidden="true" /> Desligar
              </Botao>
            </li>
          ))}
        </ul>
      )}

      {suporte === "nao" && (
        <Aviso tipo="info">Este celular ou navegador não oferece a digital para sites. Continue usando a senha e a selfie.</Aviso>
      )}
      {suporte === "sim" &&
        (aberto ? (
          <form onSubmit={ativar} className="flex flex-col gap-3">
            <Campo rotulo="Senha do Meu ponto" type="password" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} required />
            <div className="flex flex-wrap gap-2">
              <Botao type="submit" carregando={enviando} textoCarregando="Aguardando a digital…" disabled={!senha}>
                <Fingerprint className="size-4" aria-hidden="true" /> Ativar neste celular
              </Botao>
              <Botao type="button" variante="fantasma" onClick={() => setAberto(false)}>
                Cancelar
              </Botao>
            </div>
          </form>
        ) : (
          <Botao type="button" variante="secundario" onClick={() => setAberto(true)} className="self-start">
            <Fingerprint className="size-4" aria-hidden="true" /> {chaves.length > 0 ? "Ativar também neste celular" : "Ativar a digital neste celular"}
          </Botao>
        ))}
    </section>
  );
}
