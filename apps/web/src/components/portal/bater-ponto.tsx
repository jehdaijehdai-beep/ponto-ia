"use client";

import { browserSupportsWebAuthn, startAuthentication } from "@simplewebauthn/browser";
import { Camera, CheckCircle2, FileCheck2, Fingerprint, KeyRound, MapPin, MapPinOff, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { baterPontoCelular, iniciarBatidaDigital, type ResultadoBatida } from "@/app/meu-ponto/(portal)/bater/actions";
import { ORDEM_TIPOS, TIPOS, type TipoMarcacao } from "@/components/quiosque/tipos";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { Campo } from "@/components/ui/campo";

type Local = { estado: "buscando" } | { estado: "ok"; latitude: number; longitude: number; precisao: number } | { estado: "sem"; motivo: string };

/** Localização só no momento da batida (nunca acompanha a pessoa). */
function useLocalizacao() {
  const [local, setLocal] = useState<Local>({ estado: "buscando" });
  const [tentativa, setTentativa] = useState(0);
  useEffect(() => {
    if (!("geolocation" in navigator)) {
      queueMicrotask(() => setLocal({ estado: "sem", motivo: "Este celular não informa a localização." }));
      return;
    }
    let ativo = true;
    navigator.geolocation.getCurrentPosition(
      (p) => ativo && setLocal({ estado: "ok", latitude: p.coords.latitude, longitude: p.coords.longitude, precisao: Math.round(p.coords.accuracy) }),
      (e) =>
        ativo &&
        setLocal({
          estado: "sem",
          motivo: e.code === e.PERMISSION_DENIED ? "Você não permitiu a localização." : "Não foi possível achar a localização agora.",
        }),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 },
    );
    return () => {
      ativo = false;
    };
  }, [tentativa]);
  return {
    local,
    tentarDeNovo: () => {
      setLocal({ estado: "buscando" });
      setTentativa((t) => t + 1);
    },
  };
}

/** Câmera frontal com botão para tirar a selfie (JPEG ~640 px). */
function Selfie({ foto, onFoto }: { foto: Blob | null; onFoto: (b: Blob | null) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [pronta, setPronta] = useState(false);
  const previa = useRef<string | null>(null);
  const [urlPrevia, setUrlPrevia] = useState<string | null>(null);
  const [abertura, setAbertura] = useState(0);

  useEffect(() => {
    if (foto) return;
    let fluxo: MediaStream | null = null;
    let cancelado = false;
    (async () => {
      // A câmera pode estar presa por um instante pela tela anterior: tenta de novo antes de desistir.
      for (let tentativa = 1; tentativa <= 3 && !cancelado; tentativa++) {
        try {
          fluxo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
          if (cancelado || !video.current) return fluxo.getTracks().forEach((t) => t.stop());
          video.current.srcObject = fluxo;
          await video.current.play().catch(() => undefined);
          setErro(null);
          setPronta(true);
          return;
        } catch (e) {
          const negada = e instanceof DOMException && e.name === "NotAllowedError";
          if (negada || tentativa === 3) {
            if (!cancelado) setErro(negada ? "Você não permitiu a câmera. Libere a câmera para este site nas configurações do navegador." : "Não foi possível abrir a câmera. Feche outros aplicativos que usam a câmera e tente de novo.");
            return;
          }
          await new Promise((r) => setTimeout(r, 800));
        }
      }
    })();
    return () => {
      cancelado = true;
      setPronta(false);
      fluxo?.getTracks().forEach((t) => t.stop());
    };
  }, [foto, abertura]);

  useEffect(() => {
    if (previa.current) URL.revokeObjectURL(previa.current);
    previa.current = foto ? URL.createObjectURL(foto) : null;
    setUrlPrevia(previa.current);
  }, [foto]);

  function tirar() {
    const v = video.current;
    if (!v) return;
    const canvas = document.createElement("canvas");
    const escala = Math.min(1, 640 / (v.videoWidth || 640));
    canvas.width = Math.round((v.videoWidth || 640) * escala);
    canvas.height = Math.round((v.videoHeight || 480) * escala);
    canvas.getContext("2d")!.drawImage(v, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((b) => (b ? onFoto(b) : setErro("Não foi possível tirar a foto.")), "image/jpeg", 0.8);
  }

  if (erro)
    return (
      <div className="flex flex-col gap-3">
        <Aviso tipo="erro">{erro}</Aviso>
        <Botao
          type="button"
          variante="secundario"
          onClick={() => {
            setErro(null);
            setAbertura((n) => n + 1);
          }}
          className="self-start"
        >
          <RefreshCw className="size-4" aria-hidden="true" /> Tentar de novo
        </Botao>
      </div>
    );
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-slate-900">
        {urlPrevia ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={urlPrevia} alt="A sua selfie" className="size-full -scale-x-100 object-cover" />
        ) : (
          <video ref={video} playsInline muted className="size-full -scale-x-100 object-cover" />
        )}
      </div>
      {foto ? (
        <Botao type="button" variante="secundario" onClick={() => onFoto(null)} className="w-full">
          <RefreshCw className="size-4" aria-hidden="true" /> Tirar outra
        </Botao>
      ) : (
        <Botao type="button" variante="secundario" onClick={tirar} disabled={!pronta} className="w-full">
          <Camera className="size-4" aria-hidden="true" /> Tirar selfie
        </Botao>
      )}
    </div>
  );
}

const TEXTO_AREA: Record<"fora" | "sem_localizacao" | "sem_area", string> = {
  fora: "Você estava fora da área do local de trabalho. A batida vale e o RH vai conferir.",
  sem_localizacao: "A batida foi registrada sem a localização. O RH vai conferir.",
  sem_area: "A empresa ainda não marcou a área do local de trabalho.",
};

/** Mensagem clara quando o celular não entrega a digital (cancelou, não tem a chave neste aparelho, tempo acabou). */
function erroDaDigital(e: unknown): string {
  const nome = e instanceof Error ? e.name : "";
  if (nome === "NotAllowedError" || nome === "AbortError")
    return "A digital não foi confirmada. Se este celular ainda não tem a sua digital ativada, ative lá embaixo ou use a senha e a selfie.";
  if (nome === "SecurityError") return "A digital só funciona no endereço oficial do Meu ponto. Abra o Meu ponto pelo link da empresa.";
  return "Não foi possível usar a digital neste celular. Use a senha e a selfie.";
}

export function BaterPonto({ proxima, temArea, temDigital }: { proxima: TipoMarcacao; temArea: boolean; temDigital: boolean }) {
  const [tipo, setTipo] = useState<TipoMarcacao>(proxima);
  const [modo, setModo] = useState<"digital" | "senha">(temDigital ? "digital" : "senha");
  const [foto, setFoto] = useState<Blob | null>(null);
  const [senha, setSenha] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<ResultadoBatida | null>(null);
  const { local, tentarDeNovo } = useLocalizacao();

  // Navegador sem suporte à digital em sites: vai direto para senha e selfie.
  useEffect(() => {
    if (temDigital && !browserSupportsWebAuthn()) queueMicrotask(() => setModo("senha"));
  }, [temDigital]);

  function formularioBase(confirmar: boolean) {
    const form = new FormData();
    form.set("tipo", tipo);
    if (local.estado === "ok") {
      form.set("latitude", String(local.latitude));
      form.set("longitude", String(local.longitude));
      form.set("precisao", String(local.precisao));
    }
    if (confirmar) form.set("confirmar", "sim");
    return form;
  }

  async function registrar(montar: () => Promise<FormData | null>) {
    if (!navigator.onLine) {
      setResultado({ status: "erro", erro: "Sem internet no celular. Conecte-se ou bata o ponto no tablet da empresa." });
      return;
    }
    setEnviando(true);
    try {
      const form = await montar();
      if (form) setResultado(await baterPontoCelular(form));
    } catch {
      setResultado({ status: "erro", erro: "Sem conexão. Confira a internet e tente de novo." });
    } finally {
      setEnviando(false);
    }
  }

  function enviarComSenha(confirmar = false) {
    if (!foto || !senha) return;
    return registrar(async () => {
      const form = formularioBase(confirmar);
      form.set("senha", senha);
      form.set("foto", foto, "selfie.jpg");
      return form;
    });
  }

  function enviarComDigital() {
    return registrar(async () => {
      const pedido = await iniciarBatidaDigital();
      if (!pedido.ok) {
        setResultado({ status: "erro", erro: pedido.erro });
        return null;
      }
      let assinatura;
      try {
        assinatura = await startAuthentication({ optionsJSON: pedido.opcoes });
      } catch (e) {
        setResultado({ status: "erro", erro: erroDaDigital(e) });
        return null;
      }
      const form = formularioBase(false);
      form.set("assinatura", JSON.stringify(assinatura));
      return form;
    });
  }

  /** "Registrar mesmo assim": com a digital reusa a confirmação (vale 2 minutos); com senha reenvia tudo. */
  function confirmarRecente() {
    if (resultado?.status === "recente" && resultado.confirmacao) {
      const confirmacao = resultado.confirmacao;
      return registrar(async () => {
        const form = formularioBase(true);
        form.set("confirmacao", confirmacao);
        return form;
      });
    }
    return enviarComSenha(true);
  }

  if (resultado?.status === "ok") {
    const hora = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: resultado.fuso }).format(new Date(resultado.dataHora));
    const dia = new Intl.DateTimeFormat("pt-BR", { dateStyle: "full", timeZone: resultado.fuso }).format(new Date(resultado.dataHora));
    const rotulo = TIPOS[resultado.tipo as TipoMarcacao]?.rotulo ?? resultado.tipo;
    return (
      <section className="flex flex-col items-center gap-4 rounded-xl border border-border bg-card p-6 text-center" aria-live="polite">
        <CheckCircle2 className="size-14 text-green-700" aria-hidden="true" />
        <div>
          <p className="text-lg font-semibold">{rotulo} registrada</p>
          <p className="text-4xl font-bold tabular-nums">{hora}</p>
          <p className="mt-1 text-sm text-muted-foreground first-letter:uppercase">{dia} · NSR {resultado.nsr}</p>
        </div>
        {resultado.area !== "dentro" && resultado.area !== "externo" && <Aviso tipo="alerta">{TEXTO_AREA[resultado.area]}</Aviso>}
        <Link href={`/comprovante/${resultado.hash}`} className="inline-flex min-h-11 items-center gap-2 rounded-lg font-semibold text-primary hover:underline">
          <FileCheck2 className="size-5" aria-hidden="true" /> Ver o comprovante
        </Link>
        <Link href="/meu-ponto" className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-border font-semibold hover:bg-muted">
          Voltar para o início
        </Link>
      </section>
    );
  }

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        void (modo === "digital" ? enviarComDigital() : enviarComSenha());
      }}
    >
      {resultado?.status === "erro" && <Aviso tipo="erro">{resultado.erro}</Aviso>}
      {resultado?.status === "recente" && (
        <Aviso tipo="alerta">
          <p>Você bateu o ponto há {resultado.segundos} segundos. Quer registrar outra batida mesmo assim?</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Botao type="button" onClick={() => void confirmarRecente()} carregando={enviando}>
              Registrar mesmo assim
            </Botao>
            <Link href="/meu-ponto" className="inline-flex min-h-11 items-center rounded-lg px-4 font-semibold hover:bg-muted">
              Cancelar
            </Link>
          </div>
        </Aviso>
      )}

      <fieldset className="rounded-xl border border-border bg-card p-4">
        <legend className="px-1 font-semibold">1. Qual batida?</legend>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {ORDEM_TIPOS.map((t) => {
            const { rotulo, icone: Icone, cor } = TIPOS[t];
            const marcado = t === tipo;
            return (
              <label
                key={t}
                className={`flex min-h-14 cursor-pointer items-center gap-2 rounded-lg border-2 px-3 font-semibold ${marcado ? "text-white" : "border-border bg-card"}`}
                style={marcado ? { backgroundColor: cor, borderColor: cor } : undefined}
              >
                <input type="radio" name="tipo" value={t} checked={marcado} onChange={() => setTipo(t)} className="sr-only" />
                <Icone className="size-5 shrink-0" aria-hidden="true" /> {rotulo}
              </label>
            );
          })}
        </div>
      </fieldset>

      <section className="rounded-xl border border-border bg-card p-4" aria-labelledby="titulo-local">
        <h2 id="titulo-local" className="mb-2 font-semibold">
          2. Localização
        </h2>
        {local.estado === "buscando" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <MapPin className="size-4 animate-pulse" aria-hidden="true" /> Buscando a sua localização…
          </p>
        )}
        {local.estado === "ok" && (
          <p className="flex items-center gap-2 text-sm" role="status">
            <MapPin className="size-4 text-green-700" aria-hidden="true" /> Localização encontrada (precisão de uns {local.precisao} m).
          </p>
        )}
        {local.estado === "sem" && (
          <div className="flex flex-col gap-2">
            <p className="flex items-center gap-2 text-sm" role="status">
              <MapPinOff className="size-4 text-orange-700" aria-hidden="true" /> {local.motivo} A batida vale, mas vai para conferência do RH.
            </p>
            <Botao type="button" variante="secundario" onClick={tentarDeNovo} className="self-start">
              <RefreshCw className="size-4" aria-hidden="true" /> Tentar de novo
            </Botao>
          </div>
        )}
        <p className="mt-2 text-xs text-muted-foreground">
          {temArea ? "A empresa confere se você está no local de trabalho." : "A localização fica registrada com a batida."} Ela é lida só agora, na hora da batida.
        </p>
      </section>

      {modo === "digital" ? (
        <>
          <Botao type="submit" carregando={enviando} textoCarregando="Confirmando…" disabled={local.estado === "buscando"} className="min-h-14 text-lg">
            <Fingerprint className="size-6" aria-hidden="true" /> Registrar {TIPOS[tipo].rotulo.toLowerCase()} com a digital
          </Botao>
          <p className="-mt-3 text-center text-sm text-muted-foreground">O celular vai pedir a sua digital (ou o rosto ou o PIN da tela).</p>
          <Botao type="button" variante="fantasma" onClick={() => { setResultado(null); setModo("senha"); }} className="self-center">
            <KeyRound className="size-4" aria-hidden="true" /> Usar senha e selfie
          </Botao>
        </>
      ) : (
        <>
          <section className="rounded-xl border border-border bg-card p-4" aria-labelledby="titulo-selfie">
            <h2 id="titulo-selfie" className="mb-2 font-semibold">
              3. Selfie
            </h2>
            <Selfie foto={foto} onFoto={setFoto} />
          </section>

          <section className="rounded-xl border border-border bg-card p-4" aria-labelledby="titulo-senha">
            <h2 id="titulo-senha" className="mb-2 font-semibold">
              4. Confirme com a sua senha
            </h2>
            <Campo rotulo="Senha do Meu ponto" type="password" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} required />
          </section>

          <Botao type="submit" carregando={enviando} textoCarregando="Registrando…" disabled={!foto || !senha || local.estado === "buscando"} className="min-h-14 text-lg">
            Registrar {TIPOS[tipo].rotulo.toLowerCase()}
          </Botao>
          {!foto && <p className="-mt-3 text-center text-sm text-muted-foreground">Tire a selfie para liberar o botão.</p>}
          {temDigital && (
            <Botao type="button" variante="fantasma" onClick={() => { setResultado(null); setModo("digital"); }} className="self-center">
              <Fingerprint className="size-4" aria-hidden="true" /> Usar a digital
            </Botao>
          )}
        </>
      )}
    </form>
  );
}
