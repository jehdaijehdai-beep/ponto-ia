"use client";

import { AlertTriangle, CheckCircle2, Clock3, CloudUpload, Hash, KeyRound, List, Loader2, ScanFace, UserRound, WifiOff, X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useCallback, useEffect, useRef, useState } from "react";
import { gravarGeral, guardarNaFila, lerFila, lerGeral, removerDaFila, resumoFila, trancarPin } from "@/lib/quiosque/fila-offline";
import { avisoOffline, instanteOffline, proximaOffline, type BaseRelogio } from "@/lib/quiosque/offline-regras";
import { CameraFacial, type ResultadoFacial } from "@/components/facial/camera-facial";
import { CameraSelfie } from "./camera";
import { TecladoNumerico } from "./teclado";
import {
  ORDEM_TIPOS,
  saudacao,
  TIPOS,
  type Comprovante,
  type Contexto,
  type Funcionario,
  type TipoMarcacao,
} from "./tipos";

type Metodo = "pin" | "nome_foto";
type Envio = { func: Funcionario; metodo: Metodo; tipo: TipoMarcacao; pin?: string; foto: Blob | null; verificacao?: string; rosto?: ResultadoRosto };
/** Resultado da conferência do rosto (feita no servidor). */
type ResultadoRosto = "confere" | "nao_confere" | "sem_vida" | "sem_rosto" | "sem_cadastro";
const MAX_TENTATIVAS_ROSTO = 3;

type Tela =
  | { t: "carregando" }
  | { t: "parear" }
  | { t: "descanso" }
  | { t: "escolher" }
  | { t: "pin" }
  | { t: "lista" }
  | { t: "pinNome"; func: Funcionario }
  | { t: "confirmar"; func: Funcionario; metodo: Metodo; pin?: string }
  | { t: "tipo"; func: Funcionario; metodo: Metodo; proxima: TipoMarcacao; pin?: string; biometria?: boolean }
  | { t: "foto"; func: Funcionario; metodo: Metodo; tipo: TipoMarcacao; pin?: string; biometria?: boolean; tentativa?: number }
  | { t: "conferindo" }
  | { t: "rostoFalhou"; envio: Envio; tentativa: number; biometria: boolean }
  | { t: "enviando" }
  | { t: "recente"; segundos: number; envio: Envio }
  | { t: "sucesso"; comp: Comprovante; semFoto: boolean; rosto?: ResultadoRosto }
  | { t: "sucessoOffline"; nome: string; tipo: TipoMarcacao; instante: number }
  | { t: "erro"; mensagem: string };

const INATIVIDADE_MS = 30_000;
const SUCESSO_MS = 8_000;

async function api<T>(caminho: string, init?: RequestInit): Promise<{ ok: boolean; status: number; dados: T & { erro?: string; codigo?: string } }> {
  try {
    const res = await fetch(`/api/quiosque/${caminho}`, { cache: "no-store", ...init });
    const dados = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, dados };
  } catch {
    return { ok: false, status: 0, dados: { erro: "Sem conexão com a internet." } as T & { erro: string } };
  }
}

function postJson(caminho: string, corpo: unknown) {
  return api<Record<string, unknown>>(caminho, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corpo),
  });
}

function bip(sucesso = true) {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const ganho = ctx.createGain();
    osc.frequency.value = sucesso ? 880 : 220;
    ganho.gain.value = 0.15;
    osc.connect(ganho).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (sucesso ? 0.15 : 0.35));
    navigator.vibrate?.(sucesso ? 80 : [60, 60, 60]);
  } catch {
    /* sem áudio */
  }
}

export function Quiosque() {
  const [tela, setTela] = useState<Tela>({ t: "carregando" });
  const [ctx, setCtx] = useState<Contexto | null>(null);
  const [offline, setOffline] = useState(false);
  const [pendentes, setPendentes] = useState(0); // batidas guardadas sem internet, aguardando envio
  const [maisAntiga, setMaisAntiga] = useState<number | null>(null); // hora da batida guardada mais antiga
  const [ultimaConexao, setUltimaConexao] = useState<number | null>(null); // hora do servidor na última conexão
  const deslocamento = useRef(0); // relógio do servidor - relógio do tablet
  const base = useRef<BaseRelogio | null>(null); // hora do servidor na última conexão (para as batidas offline)
  const sincronizando = useRef(false);
  const [agora, setAgora] = useState(0); // definido ao receber a hora do servidor
  const ultimoToque = useRef(0); // momento do último toque (0 = ainda não tocou)

  const atualizarPendentes = useCallback(async () => {
    try {
      const r = await resumoFila();
      setPendentes(r.quantidade);
      setMaisAntiga(r.maisAntiga);
    } catch {
      /* IndexedDB indisponível */
    }
  }, []);

  /** Envia as batidas guardadas sem internet, uma por vez, na ordem em que foram feitas. */
  const sincronizar = useCallback(async () => {
    if (sincronizando.current) return;
    sincronizando.current = true;
    try {
      for (const item of await lerFila()) {
        const form = new FormData();
        form.set("id", item.id);
        form.set("funcionario", item.funcionario);
        form.set("tipo", item.tipo);
        form.set("instante", new Date(item.instante).toISOString());
        form.set("instante_dispositivo", new Date(item.instanteDispositivo).toISOString());
        form.set("pin", item.pinCifrado);
        form.set("foto", item.foto, "selfie.jpg");
        const r = await api<{ status?: string }>("sincronizar", { method: "POST", body: form });
        if (r.status === 401) {
          setTela({ t: "parear" });
          break;
        }
        if (r.status === 0) {
          setOffline(true);
          break;
        }
        if (r.ok && (r.dados.status === "ok" || r.dados.status === "recusada")) await removerDaFila(item.id);
        else if (r.status >= 500) break; // servidor com problema: tenta de novo depois
        // 400 (item com problema): fica na fila e segue para o próximo
      }
    } catch {
      /* tenta de novo na próxima volta */
    } finally {
      sincronizando.current = false;
      await atualizarPendentes();
    }
  }, [atualizarPendentes]);

  const carregarContexto = useCallback(async () => {
    const r = await api<Contexto>("contexto");
    if (r.status === 401) {
      setTela({ t: "parear" });
      return;
    }
    if (!r.ok) {
      setOffline(true);
      // Sem internet desde que o app abriu: usa o que ficou guardada na última conexão.
      if (!base.current) {
        const [salvo, b] = await Promise.all([lerGeral<Contexto>("contexto").catch(() => undefined), lerGeral<BaseRelogio>("base").catch(() => undefined)]);
        if (salvo && b) {
          base.current = { ...b, monotonico: null };
          setUltimaConexao(b.servidor);
          deslocamento.current = b.servidor - b.dispositivo;
          setAgora(Date.now() + deslocamento.current);
          setCtx(salvo);
          setTela((atual) => (atual.t === "carregando" ? { t: "descanso" } : atual));
        } else {
          setTela((atual) => (atual.t === "carregando" ? { t: "erro", mensagem: "Sem internet. Conecte este tablet à internet pelo menos uma vez para começar." } : atual));
        }
      }
      return;
    }
    setOffline(false);
    deslocamento.current = r.dados.agora - Date.now();
    base.current = { servidor: r.dados.agora, monotonico: performance.now(), dispositivo: Date.now() };
    setUltimaConexao(r.dados.agora);
    setAgora(r.dados.agora);
    setCtx(r.dados);
    setTela((atual) => (atual.t === "carregando" || atual.t === "parear" || (atual.t === "erro" && !ctxRef.current) ? { t: "descanso" } : atual));
    ctxRef.current = r.dados;
    // Guarda para funcionar sem internet: dados do tablet, relógio e a lista de nomes.
    void gravarGeral("contexto", r.dados).catch(() => undefined);
    void gravarGeral("base", { ...base.current, monotonico: null }).catch(() => undefined);
    void api<{ funcionarios: { id: string; nome_exibicao: string }[] }>("funcionarios").then((f) => {
      if (f.ok) void gravarGeral("funcionarios", f.dados.funcionarios ?? []).catch(() => undefined);
    });
    void sincronizar();
  }, [sincronizar]);
  const ctxRef = useRef<Contexto | null>(null);

  // Contexto inicial
  useEffect(() => {
    const inicial = setTimeout(() => {
      void carregarContexto();
      void atualizarPendentes();
    }, 0);
    return () => clearTimeout(inicial);
  }, [carregarContexto, atualizarPendentes]);

  // Heartbeat: a cada 5 min com internet; sem internet (ou com batidas para enviar), a cada 30 s.
  useEffect(() => {
    const id = setInterval(carregarContexto, offline || pendentes > 0 ? 30_000 : 5 * 60_000);
    const voltou = () => void carregarContexto();
    const caiu = () => setOffline(true);
    window.addEventListener("online", voltou);
    window.addEventListener("offline", caiu);
    return () => {
      clearInterval(id);
      window.removeEventListener("online", voltou);
      window.removeEventListener("offline", caiu);
    };
  }, [carregarContexto, offline, pendentes]);

  // Guarda o app no tablet (service worker) para abrir mesmo sem internet.
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    void navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then(() => navigator.serviceWorker.ready)
      .then((reg) => {
        const arquivos = performance
          .getEntriesByType("resource")
          .map((e) => e.name)
          .filter((u) => u.startsWith(`${location.origin}/_next/static/`));
        reg.active?.postMessage({ tipo: "guardar-quiosque", arquivos });
      })
      .catch(() => undefined);
  }, []);

  // Relógio (hora do servidor)
  useEffect(() => {
    const id = setInterval(() => setAgora(Date.now() + deslocamento.current), 1000);
    return () => clearInterval(id);
  }, []);

  // Tela sempre ligada
  useEffect(() => {
    let trava: { release: () => Promise<void> } | null = null;
    const pedir = async () => {
      try {
        trava = (await (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<typeof trava> } }).wakeLock?.request("screen")) ?? null;
      } catch {
        /* não suportado */
      }
    };
    void pedir();
    const aoVoltar = () => document.visibilityState === "visible" && void pedir();
    document.addEventListener("visibilitychange", aoVoltar);
    return () => {
      document.removeEventListener("visibilitychange", aoVoltar);
      void trava?.release();
    };
  }, []);

  // Volta ao descanso por inatividade
  useEffect(() => {
    const id = setInterval(() => {
      if (["descanso", "parear", "carregando", "enviando", "conferindo", "foto", "sucesso", "sucessoOffline"].includes(tela.t)) return;
      if (ultimoToque.current && Date.now() - ultimoToque.current > INATIVIDADE_MS) setTela({ t: "descanso" });
    }, 2000);
    return () => clearInterval(id);
  }, [tela.t]);

  useEffect(() => {
    if (tela.t !== "sucesso" && tela.t !== "sucessoOffline") return;
    const id = setTimeout(() => setTela({ t: "descanso" }), SUCESSO_MS);
    return () => clearTimeout(id);
  }, [tela]);

  const tratar401 = (r: { status: number; dados: { codigo?: string } }) => {
    if (r.status === 401 || r.dados.codigo === "nao_pareado") {
      setTela({ t: "parear" });
      return true;
    }
    return false;
  };

  /** Guarda a batida no tablet (sem internet). Exige PIN (vai trancado) e selfie. */
  async function guardarOffline(envio: Envio) {
    setTela({ t: "enviando" });
    try {
      if (!envio.pin || !envio.foto || !ctx?.chaveOffline || !base.current) throw new Error("incompleto");
      // Nunca bloqueia (Portaria 671): passou de 24 h / 7 dias, só avisa no topo da tela.
      const resumo = await resumoFila();
      const id = crypto.randomUUID();
      const { instante, fonte } = instanteOffline(base.current, performance.now(), Date.now(), resumo.ultima);
      await guardarNaFila({
        id,
        funcionario: envio.func.id,
        nome: envio.func.nome,
        tipo: envio.tipo,
        instante,
        instanteDispositivo: Date.now(),
        fonteRelogio: fonte,
        pinCifrado: await trancarPin(envio.pin, id, ctx.chaveOffline),
        foto: envio.foto,
      });
      await atualizarPendentes();
      bip(true);
      setTela({ t: "sucessoOffline", nome: envio.func.nome, tipo: envio.tipo, instante });
    } catch {
      bip(false);
      setTela({ t: "erro", mensagem: "Sem internet e não foi possível guardar a batida no tablet. Avise o responsável." });
    }
  }

  async function enviar(envio: Envio, confirmar = false) {
    setTela({ t: "enviando" });
    const form = new FormData();
    form.set("funcionario", envio.func.id);
    form.set("tipo", envio.tipo);
    form.set("metodo", envio.metodo);
    if (envio.pin) form.set("pin", envio.pin);
    if (confirmar) form.set("confirmar", "sim");
    if (envio.foto) form.set("foto", envio.foto, "selfie.jpg");
    if (envio.verificacao) form.set("verificacao", envio.verificacao);

    const r = await api<{ status?: string; segundos?: number } & Partial<Comprovante>>("registrar", { method: "POST", body: form });
    if (tratar401(r)) return;
    if (r.status === 0) {
      // A internet caiu no meio: com PIN e selfie, guarda no tablet; sem isso, pede para usar o nome + PIN.
      setOffline(true);
      if (envio.pin && envio.foto && ctx?.chaveOffline) return void guardarOffline(envio);
      bip(false);
      setTela({ t: "erro", mensagem: "Sem internet. Toque em Tentar novamente, escolha seu nome e digite seu PIN." });
      return;
    }
    if (!r.ok) {
      bip(false);
      setTela({ t: "erro", mensagem: r.dados.erro ?? "Não foi possível registrar. Tente novamente." });
      return;
    }
    if (r.dados.status === "recente") {
      bip(false);
      setTela({ t: "recente", segundos: r.dados.segundos ?? 0, envio });
      return;
    }
    bip(true);
    setTela({ t: "sucesso", comp: r.dados as Comprovante, semFoto: !envio.foto, rosto: envio.rosto });
  }

  /** Confere o rosto no servidor. Não confere: deixa tentar de novo ou registrar assim mesmo (vai para conferência). */
  async function conferirRosto(base: Omit<Envio, "foto">, leitura: ResultadoFacial, tentativa: number) {
    setTela({ t: "conferindo" });
    const envio: Envio = { ...base, foto: leitura.foto };
    const r = await postJson("rosto", { funcionario: base.func.id, vetor: leitura.vetor, vivo: leitura.vivo, real: leitura.real, vida: leitura.vida });
    if (tratar401(r)) return;
    // Sem resposta (internet oscilou): registra com a foto, como sempre.
    if (!r.ok) return void enviar(envio);
    const resultado = r.dados.resultado as ResultadoRosto;
    const comRosto: Envio = { ...envio, verificacao: r.dados.id as string, rosto: resultado };
    if (resultado === "confere" || resultado === "sem_cadastro") return void enviar(comRosto);
    bip(false);
    setTela({ t: "rostoFalhou", envio: comRosto, tentativa, biometria: true });
  }

  async function tocarParaRegistrar() {
    if (!ctx) return;
    if (!offline) return setTela(ctx.config.permitir_registro_por_nome ? { t: "escolher" } : { t: "pin" });
    // Sem internet: nome da lista + PIN + selfie (o PIN é conferido pelo servidor quando a internet voltar).
    if (!ctx.chaveOffline) return setTela({ t: "erro", mensagem: "Sem internet. Este tablet ainda não pode guardar batidas: conecte à internet uma vez." });
    setTela({ t: "lista" });
  }

  /** Sem internet: sugere a próxima batida pela última guardada hoje no tablet. */
  async function irParaTipoOffline(func: Funcionario, pin: string) {
    let ultima: TipoMarcacao | null = null;
    try {
      const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: fuso }).format(agora);
      const doDia = (await lerFila()).filter((i) => i.funcionario === func.id && new Intl.DateTimeFormat("en-CA", { timeZone: fuso }).format(i.instante) === hoje);
      ultima = doDia.at(-1)?.tipo ?? null;
    } catch {
      /* só sugestão */
    }
    setTela({ t: "tipo", func, metodo: "nome_foto", pin, proxima: proximaOffline(ultima) });
  }

  const fuso = ctx?.filial.fuso ?? "America/Sao_Paulo";
  // Tempo sem enviar: desde a batida guardada mais antiga ou desde a última conexão (a mais antiga das duas).
  const desde = offline ? Math.min(maisAntiga ?? Infinity, ultimaConexao ?? Infinity) : maisAntiga;
  const aviso = offline || pendentes > 0 ? avisoOffline(pendentes, desde === Infinity ? null : desde, agora) : { nivel: "ok" as const, texto: null };
  const hora = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: fuso }).format(agora);
  const data = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "2-digit", month: "long", year: "numeric", timeZone: fuso }).format(agora);
  const estiloMarca = {
    "--marca": ctx?.marca.cor ?? "#0b4d31",
    "--marca-texto": ctx?.marca.cor_texto ?? "#FFFFFF",
  } as React.CSSProperties;

  return (
    <div
      style={estiloMarca}
      className="flex min-h-dvh flex-col bg-slate-50 text-slate-900 select-none"
      onPointerDown={() => (ultimoToque.current = Date.now())}
    >
      {/* Barra superior */}
      {ctx && tela.t !== "parear" && (
        <header className="flex h-16 items-center gap-3 bg-primary px-4 text-on-primary sm:h-20 sm:gap-4 sm:px-6">
          {ctx.marca.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={ctx.marca.logoUrl} alt={ctx.empresa.nome} className="h-9 w-auto max-w-[160px] object-contain sm:h-12 sm:max-w-[220px]" />
          ) : (
            <span className="flex min-w-0 items-center gap-2 text-lg font-bold sm:gap-3 sm:text-2xl">
              <Clock3 className="size-6 shrink-0 sm:size-8" aria-hidden="true" /> <span className="truncate">{ctx.empresa.nome}</span>
            </span>
          )}
          <span className="ml-auto hidden text-xl opacity-90 sm:inline">{ctx.filial.nome}</span>
          {tela.t !== "descanso" && <span className="ml-auto text-2xl font-bold tabular-nums sm:ml-0 sm:text-3xl">{hora.slice(0, 5)}</span>}
          {offline && (
            <span className="flex items-center gap-2 rounded-full bg-black/25 px-3 py-1 text-base" role="status">
              <WifiOff className="size-5" aria-hidden="true" /> Sem internet
            </span>
          )}
          {pendentes > 0 && (
            <span className="flex items-center gap-2 rounded-full bg-black/25 px-3 py-1 text-base" role="status" title="Batidas guardadas no tablet, aguardando envio">
              <CloudUpload className="size-5" aria-hidden="true" /> {pendentes} {pendentes === 1 ? "batida aguardando envio" : "batidas aguardando envio"}
            </span>
          )}
        </header>
      )}

      {aviso.texto && tela.t === "descanso" && (
        <div
          role="alert"
          className={`flex items-center justify-center gap-3 px-4 py-3 text-center text-lg font-semibold sm:text-2xl ${aviso.nivel === "urgente" ? "bg-[#B91C1C] text-white" : "bg-amber-100 text-amber-950"}`}
        >
          <AlertTriangle className="size-7 shrink-0" aria-hidden="true" /> {aviso.texto}
        </div>
      )}

      <main className="flex flex-1 flex-col items-center justify-center p-4 sm:p-10">
        {tela.t === "carregando" && <Loader2 className="size-16 animate-spin text-slate-400" aria-label="Carregando" />}

        {tela.t === "parear" && <TelaParear onPareado={carregarContexto} />}

        {tela.t === "descanso" && ctx && (
          <button
            type="button"
            onClick={() => void tocarParaRegistrar()}
            className="flex size-full flex-1 cursor-pointer flex-col items-center justify-center gap-6 text-center"
          >
            <span className="text-[clamp(5rem,14vw,11rem)] leading-none font-bold tracking-tight tabular-nums">{hora}</span>
            <span className="text-xl text-slate-600 first-letter:uppercase sm:text-3xl">{data}</span>
            <span className="mt-8 flex items-center gap-4 rounded-full bg-primary px-8 py-5 text-center text-xl font-bold text-on-primary shadow-lg sm:mt-10 sm:px-12 sm:py-6 sm:text-3xl">
              Toque para registrar o ponto
            </span>
          </button>
        )}

        {tela.t === "escolher" && (
          <Etapa titulo="Como você quer se identificar?" onVoltar={() => setTela({ t: "descanso" })}>
            <div className="grid w-full max-w-3xl gap-4 sm:grid-cols-2 sm:gap-6">
              <BotaoGrande icone={KeyRound} rotulo="Digitar meu PIN" onClick={() => setTela({ t: "pin" })} />
              <BotaoGrande icone={List} rotulo="Tocar no meu nome" onClick={() => setTela({ t: "lista" })} />
            </div>
          </Etapa>
        )}

        {tela.t === "pin" && (
          <TelaPin
            onVoltar={() => setTela({ t: "descanso" })}
            onIdentificado={(func) => setTela({ t: "confirmar", func, metodo: "pin" })}
            on401={() => setTela({ t: "parear" })}
          />
        )}

        {tela.t === "lista" && (
          <TelaLista
            offline={offline}
            onVoltar={() => setTela({ t: "descanso" })}
            on401={() => setTela({ t: "parear" })}
            onEscolher={(func) =>
              setTela(offline || ctx?.config.exigir_pin_apos_nome ? { t: "pinNome", func } : { t: "confirmar", func, metodo: "nome_foto" })
            }
          />
        )}

        {tela.t === "pinNome" && (
          <Etapa titulo={`${tela.func.nome}, digite seu PIN`} onVoltar={() => setTela({ t: "descanso" })}>
            <PinSimples onCompleto={(pin) => (offline ? void irParaTipoOffline(tela.func, pin) : setTela({ t: "confirmar", func: tela.func, metodo: "nome_foto", pin }))} />
          </Etapa>
        )}

        {tela.t === "confirmar" && (
          <Etapa titulo="Confirme sua identidade" onVoltar={() => setTela({ t: "descanso" })}>
            <TelaConfirmar
              func={tela.func}
              onNaoSouEu={() => setTela({ t: "descanso" })}
              onSouEu={async () => {
                const r = await postJson("proxima", { funcionario: tela.func.id });
                if (tratar401(r)) return;
                // Com biometria: começa a carregar o reconhecimento enquanto o funcionário escolhe a marcação.
                if (r.dados.biometria === true) void import("@/lib/facial/motor").then((m) => m.carregarMotor()).catch(() => undefined);
                setTela({
                  t: "tipo",
                  func: tela.func,
                  metodo: tela.metodo,
                  pin: tela.pin,
                  proxima: (r.dados.proxima as TipoMarcacao) ?? "entrada",
                  biometria: r.dados.biometria === true,
                });
              }}
            />
          </Etapa>
        )}

        {tela.t === "tipo" && (
          <Etapa titulo={`${tela.func.nome}, o que você vai registrar?`} onVoltar={() => setTela({ t: "descanso" })}>
            <div className="grid w-full max-w-5xl grid-cols-2 gap-3 sm:gap-6">
              {ORDEM_TIPOS.map((tipo) => {
                const { rotulo, cor, icone: Icone } = TIPOS[tipo];
                const sugerido = tipo === tela.proxima;
                return (
                  <button
                    key={tipo}
                    type="button"
                    onClick={() => setTela({ t: "foto", func: tela.func, metodo: tela.metodo, pin: tela.pin, tipo, biometria: tela.biometria })}
                    style={{ backgroundColor: cor }}
                    className={`relative flex min-h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-3xl px-2 text-center text-xl leading-tight font-bold text-white uppercase shadow-md transition active:scale-95 sm:min-h-40 sm:gap-3 sm:text-4xl ${
                      sugerido ? "ring-4 ring-amber-300 ring-offset-2 sm:ring-8 sm:ring-offset-4" : "opacity-90"
                    }`}
                  >
                    <Icone className="size-10 sm:size-14" aria-hidden="true" />
                    {rotulo}
                    {sugerido && (
                      <span className="absolute top-2 right-2 rounded-full bg-white px-2 py-0.5 text-xs font-bold text-slate-900 normal-case sm:top-3 sm:right-4 sm:px-3 sm:py-1 sm:text-base">
                        Sugerido
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </Etapa>
        )}

        {tela.t === "foto" && tela.biometria && !offline && (
          <Etapa titulo="Olhe para a câmera" onVoltar={() => setTela({ t: "descanso" })}>
            <CameraFacial
              key={tela.tentativa ?? 1}
              modo="verificar"
              grande
              onConcluir={(leitura) =>
                void conferirRosto({ func: tela.func, metodo: tela.metodo, tipo: tela.tipo, pin: tela.pin }, leitura, tela.tentativa ?? 1)
              }
              onFalha={(motivo) =>
                tela.metodo === "pin"
                  ? void enviar({ func: tela.func, metodo: tela.metodo, tipo: tela.tipo, pin: tela.pin, foto: null })
                  : setTela({ t: "erro", mensagem: `${motivo} Para registrar pelo nome a foto é obrigatória: use seu PIN.` })
              }
            />
          </Etapa>
        )}

        {tela.t === "conferindo" && (
          <div className="flex flex-col items-center gap-6 text-2xl text-slate-600 sm:text-3xl" role="status">
            <ScanFace className="size-20 animate-pulse" aria-hidden="true" /> Conferindo o rosto…
          </div>
        )}

        {tela.t === "rostoFalhou" && (
          <Etapa titulo="Não confirmamos seu rosto" onVoltar={() => setTela({ t: "descanso" })}>
            <div className="flex max-w-2xl flex-col items-center gap-8 text-center">
              <ScanFace className="size-20 text-[#C2410C]" aria-hidden="true" />
              <p className="text-xl sm:text-3xl">
                {tela.envio.rosto === "sem_vida"
                  ? "Não conseguimos confirmar que é você ao vivo. Olhe para a câmera e, quando pedir, feche e abra os olhos devagar."
                  : tela.envio.rosto === "sem_rosto"
                    ? "Não encontramos seu rosto na câmera. Fique de frente, com o rosto dentro da moldura."
                    : "O rosto não conferiu com o seu cadastro. Tire óculos escuros ou boné e tente de novo."}
              </p>
              <div className="flex w-full flex-col gap-4 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-center sm:gap-6">
                {tela.tentativa < MAX_TENTATIVAS_ROSTO && (
                  <button
                    type="button"
                    onClick={() =>
                      setTela({ t: "foto", func: tela.envio.func, metodo: tela.envio.metodo, tipo: tela.envio.tipo, pin: tela.envio.pin, biometria: true, tentativa: tela.tentativa + 1 })
                    }
                    className="min-h-20 w-full cursor-pointer rounded-2xl bg-primary px-6 text-2xl font-bold text-on-primary active:scale-95 sm:min-h-24 sm:w-auto sm:min-w-72 sm:px-10 sm:text-3xl"
                  >
                    Tentar de novo
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void enviar(tela.envio)}
                  className="min-h-20 w-full cursor-pointer rounded-2xl bg-white px-6 text-2xl font-bold ring-2 ring-slate-300 active:scale-95 sm:min-h-24 sm:w-auto sm:min-w-72 sm:px-10 sm:text-3xl"
                >
                  Registrar assim mesmo
                </button>
              </div>
              <p className="text-lg text-slate-600">Se registrar assim, a batida vale normalmente e a foto vai para conferência do RH.</p>
            </div>
          </Etapa>
        )}

        {tela.t === "foto" && !(tela.biometria && !offline) && (
          <Etapa titulo="Olhe para a câmera" onVoltar={() => setTela({ t: "descanso" })}>
            <CameraSelfie
              onFoto={(foto) => {
                const envio = { func: tela.func, metodo: tela.metodo, tipo: tela.tipo, pin: tela.pin, foto };
                void (offline ? guardarOffline(envio) : enviar(envio));
              }}
              onFalha={(motivo) =>
                offline
                  ? setTela({ t: "erro", mensagem: `${motivo} Sem internet a foto é obrigatória.` })
                  : tela.metodo === "pin"
                  ? void enviar({ func: tela.func, metodo: tela.metodo, tipo: tela.tipo, pin: tela.pin, foto: null })
                  : setTela({ t: "erro", mensagem: `${motivo} Para registrar pelo nome a foto é obrigatória: use seu PIN.` })
              }
            />
          </Etapa>
        )}

        {tela.t === "enviando" && (
          <div className="flex flex-col items-center gap-6 text-2xl text-slate-600 sm:text-3xl" role="status">
            <Loader2 className="size-20 animate-spin" aria-hidden="true" /> Registrando…
          </div>
        )}

        {tela.t === "recente" && (
          <Etapa titulo="Você acabou de registrar" onVoltar={() => setTela({ t: "descanso" })}>
            <div className="flex max-w-2xl flex-col items-center gap-8 text-center">
              <AlertTriangle className="size-20 text-[#C2410C]" aria-hidden="true" />
              <p className="text-xl sm:text-3xl">
                Você registrou o ponto há <strong>{tela.segundos} segundos</strong>. Deseja registrar novamente?
              </p>
              <div className="flex w-full flex-col gap-4 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-center sm:gap-6">
                <button
                  type="button"
                  onClick={() => void enviar(tela.envio, true)}
                  className="min-h-20 w-full cursor-pointer rounded-2xl bg-primary px-6 text-2xl font-bold text-on-primary active:scale-95 sm:min-h-24 sm:w-auto sm:min-w-72 sm:px-10 sm:text-3xl"
                >
                  Registrar mesmo assim
                </button>
                <button
                  type="button"
                  onClick={() => setTela({ t: "descanso" })}
                  className="min-h-20 w-full cursor-pointer rounded-2xl bg-white px-6 text-2xl font-bold ring-2 ring-slate-300 active:scale-95 sm:min-h-24 sm:w-auto sm:min-w-72 sm:px-10 sm:text-3xl"
                >
                  Cancelar
                </button>
              </div>
            </div>
          </Etapa>
        )}

        {tela.t === "sucesso" && <TelaSucesso comp={tela.comp} semFoto={tela.semFoto} rosto={tela.rosto} onFechar={() => setTela({ t: "descanso" })} />}

        {tela.t === "sucessoOffline" && (
          <TelaSucessoOffline nome={tela.nome} tipo={tela.tipo} instante={tela.instante} fuso={fuso} onFechar={() => setTela({ t: "descanso" })} />
        )}

        {tela.t === "erro" && (
          <div className="flex max-w-2xl flex-col items-center gap-8 text-center" role="alert">
            <AlertTriangle className="size-24 text-[#B91C1C]" aria-hidden="true" />
            <p className="text-xl font-semibold sm:text-3xl">{tela.mensagem}</p>
            <button
              type="button"
              onClick={() => setTela({ t: "descanso" })}
              className="min-h-20 w-full cursor-pointer rounded-2xl bg-primary px-6 text-2xl font-bold text-on-primary active:scale-95 sm:min-h-24 sm:w-auto sm:min-w-80 sm:px-10 sm:text-3xl"
            >
              Tentar novamente
            </button>
          </div>
        )}
      </main>

      {ctx && tela.t === "descanso" && (
        <footer className="pb-4 text-center text-base text-slate-500">
          {ctx.dispositivo.nome} · Ponto eletrônico Ponto.IA (REP-P)
        </footer>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function Etapa({ titulo, onVoltar, children }: { titulo: string; onVoltar: () => void; children: React.ReactNode }) {
  return (
    <div className="flex w-full flex-1 flex-col items-center gap-6 sm:gap-10">
      <div className="flex w-full max-w-5xl items-center gap-3 sm:gap-4">
        <button
          type="button"
          onClick={onVoltar}
          className="flex min-h-14 shrink-0 cursor-pointer items-center gap-2 rounded-2xl bg-white px-4 text-lg font-semibold ring-1 ring-slate-300 active:scale-95 sm:min-h-20 sm:px-6 sm:text-2xl"
        >
          <X className="size-6 sm:size-7" aria-hidden="true" /> Cancelar
        </button>
        <h1 className="flex-1 text-center text-2xl leading-tight font-bold sm:text-4xl">{titulo}</h1>
        <span className="hidden min-w-40 sm:block" aria-hidden="true" />
      </div>
      <div className="flex w-full flex-1 flex-col items-center justify-center">{children}</div>
    </div>
  );
}

function BotaoGrande({ icone: Icone, rotulo, onClick }: { icone: typeof KeyRound; rotulo: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-40 cursor-pointer flex-col items-center justify-center gap-4 rounded-3xl bg-white text-2xl font-bold shadow-md ring-2 ring-slate-200 transition active:scale-95 active:bg-slate-100 sm:min-h-56 sm:gap-5 sm:text-4xl"
    >
      <Icone className="size-14 text-primary sm:size-20" aria-hidden="true" />
      {rotulo}
    </button>
  );
}

function PinSimples({ onCompleto, desabilitado }: { onCompleto: (pin: string) => void; desabilitado?: boolean }) {
  const [pin, setPin] = useState("");
  return (
    <TecladoNumerico
      valor={pin}
      desabilitado={desabilitado}
      onChange={(v) => {
        setPin(v);
        if (v.length === 6) {
          onCompleto(v);
          setTimeout(() => setPin(""), 300);
        }
      }}
    />
  );
}

function TelaPin({
  onVoltar,
  onIdentificado,
  on401,
}: {
  onVoltar: () => void;
  onIdentificado: (f: Funcionario) => void;
  on401: () => void;
}) {
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  return (
    <Etapa titulo="Digite seu PIN" onVoltar={onVoltar}>
      <div className="flex w-full max-w-md flex-col items-center gap-6">
        <PinSimples
          desabilitado={enviando}
          onCompleto={async (pin) => {
            setEnviando(true);
            setErro(null);
            const r = await postJson("pin", { pin });
            setEnviando(false);
            if (r.status === 401) return on401();
            if (!r.ok) {
              bip(false);
              setErro(r.dados.erro ?? "PIN não encontrado.");
              return;
            }
            onIdentificado(r.dados.funcionario as Funcionario);
          }}
        />
        <p className="min-h-10 text-2xl font-semibold text-[#B91C1C]" role="alert">
          {erro}
        </p>
      </div>
    </Etapa>
  );
}

function TelaLista({
  offline,
  onVoltar,
  onEscolher,
  on401,
}: {
  offline: boolean;
  onVoltar: () => void;
  onEscolher: (f: Funcionario) => void;
  on401: () => void;
}) {
  const [lista, setLista] = useState<{ id: string; nome_exibicao: string }[] | null>(null);
  const [letra, setLetra] = useState<string | null>(null);
  const cb401 = useRef(on401);
  useEffect(() => {
    cb401.current = on401;
  });

  useEffect(() => {
    void (async () => {
      const salva = async () => (await lerGeral<{ id: string; nome_exibicao: string }[]>("funcionarios").catch(() => undefined)) ?? [];
      if (offline) return setLista(await salva());
      const r = await api<{ funcionarios: { id: string; nome_exibicao: string }[] }>("funcionarios");
      if (r.status === 401) return cb401.current();
      // Sem internet: usa a lista guardada na última conexão.
      setLista(r.status === 0 ? await salva() : (r.dados.funcionarios ?? []));
    })();
  }, [offline]);

  const letras = [...new Set((lista ?? []).map((f) => f.nome_exibicao.charAt(0).toUpperCase()))].sort();
  const filtrada = (lista ?? []).filter((f) => !letra || f.nome_exibicao.toUpperCase().startsWith(letra));

  return (
    <Etapa titulo="Toque no seu nome" onVoltar={onVoltar}>
      {!lista ? (
        <Loader2 className="size-16 animate-spin text-slate-400" aria-label="Carregando" />
      ) : lista.length === 0 ? (
        <p className="text-center text-xl text-slate-600 sm:text-3xl">Nenhum funcionário cadastrado nesta filial.</p>
      ) : (
        <div className="flex w-full max-w-6xl flex-col gap-6">
          {letras.length > 1 && (
            <div className="flex flex-wrap justify-center gap-3" role="group" aria-label="Filtrar pela primeira letra">
              <button
                type="button"
                onClick={() => setLetra(null)}
                aria-pressed={letra === null}
                className={`min-h-14 min-w-20 cursor-pointer rounded-2xl px-4 text-xl font-bold ring-1 ring-slate-300 sm:min-h-20 sm:min-w-24 sm:px-5 sm:text-2xl ${letra === null ? "bg-primary text-on-primary" : "bg-white"}`}
              >
                Todos
              </button>
              {letras.map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setLetra(l)}
                  aria-pressed={letra === l}
                  className={`size-14 cursor-pointer rounded-2xl text-2xl font-bold ring-1 ring-slate-300 sm:size-20 sm:text-3xl ${letra === l ? "bg-primary text-on-primary" : "bg-white"}`}
                >
                  {l}
                </button>
              ))}
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-5 md:grid-cols-3">
            {filtrada.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => onEscolher({ id: f.id, nome: f.nome_exibicao })}
                className="flex min-h-20 cursor-pointer items-center gap-4 rounded-2xl bg-white px-4 text-left text-2xl font-bold shadow-sm ring-1 ring-slate-200 active:scale-95 active:bg-slate-100 sm:min-h-28 sm:px-5 sm:text-3xl"
              >
                <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary sm:size-16">
                  <UserRound className="size-7 sm:size-9" aria-hidden="true" />
                </span>
                {f.nome_exibicao}
              </button>
            ))}
          </div>
        </div>
      )}
    </Etapa>
  );
}

/** Mostra a foto de cadastro (se houver consentimento) para conferir quem está batendo o ponto. */
function TelaConfirmar({ func, onSouEu, onNaoSouEu }: { func: Funcionario; onSouEu: () => void; onNaoSouEu: () => void }) {
  const [foto, setFoto] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let ativo = true;
    void postJson("foto-cadastro", { funcionario: func.id }).then((r) => ativo && setFoto((r.dados.url as string | null) ?? null));
    return () => {
      ativo = false;
    };
  }, [func.id]);

  return (
    <div className="flex flex-col items-center gap-8">
      <div className="flex size-44 items-center justify-center overflow-hidden rounded-3xl bg-primary text-6xl font-bold text-on-primary shadow-md sm:size-56 sm:text-7xl">
        {foto ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={foto} alt={`Foto de cadastro de ${func.nome}`} className="size-full object-cover" />
        ) : foto === undefined ? (
          <Loader2 className="size-14 animate-spin opacity-70" aria-label="Carregando foto" />
        ) : (
          func.nome.charAt(0)
        )}
      </div>
      <p className="text-center text-3xl font-bold sm:text-5xl">{func.nome}</p>
      <div className="flex w-full flex-col gap-4 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-center sm:gap-6">
        <button
          type="button"
          onClick={onSouEu}
          className="flex min-h-20 w-full cursor-pointer items-center justify-center gap-3 rounded-2xl bg-[#15803D] px-6 text-2xl font-bold text-white active:scale-95 sm:min-h-24 sm:w-auto sm:min-w-72 sm:px-10 sm:text-3xl"
        >
          <CheckCircle2 className="size-9" aria-hidden="true" /> Sou eu
        </button>
        <button
          type="button"
          onClick={onNaoSouEu}
          className="flex min-h-20 w-full cursor-pointer items-center justify-center gap-3 rounded-2xl bg-white px-6 text-2xl font-bold ring-2 ring-slate-300 active:scale-95 sm:min-h-24 sm:w-auto sm:min-w-72 sm:px-10 sm:text-3xl"
        >
          <X className="size-9" aria-hidden="true" /> Não sou eu
        </button>
      </div>
    </div>
  );
}

function TelaSucesso({ comp, semFoto, rosto, onFechar }: { comp: Comprovante; semFoto: boolean; rosto?: ResultadoRosto; onFechar: () => void }) {
  const { marcacao } = comp;
  const data = new Date(marcacao.data_hora);
  const hora = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: marcacao.fuso }).format(data);
  const dia = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: marcacao.fuso }).format(data);
  const horaNum = Number(new Intl.DateTimeFormat("pt-BR", { hour: "numeric", hourCycle: "h23", timeZone: marcacao.fuso }).format(data));
  const { rotulo, cor, icone: Icone } = TIPOS[marcacao.tipo];
  const url = typeof window !== "undefined" ? `${window.location.origin}/comprovante/${marcacao.hash}` : "";

  return (
    <button type="button" onClick={onFechar} className="flex w-full max-w-5xl cursor-pointer flex-col items-center gap-8" role="status" aria-live="polite">
      <div className="flex items-center gap-3 text-3xl font-bold text-[#15803D] sm:gap-4 sm:text-5xl">
        <CheckCircle2 className="size-12 sm:size-16" aria-hidden="true" /> Ponto registrado
      </div>
      <p className="text-center text-2xl sm:text-4xl">
        {saudacao(horaNum)}, <strong>{comp.funcionario.nome.split(" ")[0]}</strong>!
      </p>
      <div className="flex w-full flex-wrap items-center justify-center gap-6 rounded-3xl bg-white p-5 shadow-md ring-1 ring-slate-200 sm:gap-10 sm:p-8">
        <div className="flex flex-col items-center gap-4">
          <span style={{ backgroundColor: cor }} className="flex items-center gap-2 rounded-2xl px-5 py-3 text-2xl font-bold text-white uppercase sm:gap-3 sm:px-8 sm:py-4 sm:text-4xl">
            <Icone className="size-8 sm:size-12" aria-hidden="true" /> {rotulo}
          </span>
          <span className="text-6xl leading-none font-bold tabular-nums sm:text-[6rem]">{hora}</span>
          <span className="text-lg text-slate-600 sm:text-2xl">{dia}</span>
          <span className="flex items-center gap-2 text-lg text-slate-600 sm:text-2xl">
            <Hash className="size-5 sm:size-6" aria-hidden="true" /> NSR {marcacao.nsr}
          </span>
        </div>
        <div className="flex flex-col items-center gap-3">
          <div className="rounded-2xl bg-white p-3 ring-1 ring-slate-200">
            <QRCodeSVG value={url} size={180} level="M" />
          </div>
          <span className="max-w-60 text-center text-lg text-slate-600">Leia o QR Code para ver seu comprovante</span>
        </div>
      </div>
      {semFoto && <p className="text-xl text-[#C2410C]">Registrado sem foto (câmera indisponível).</p>}
      {rosto === "confere" && (
        <p className="flex items-center gap-2 text-xl font-semibold text-[#15803D]">
          <ScanFace className="size-6" aria-hidden="true" /> Rosto confirmado
        </p>
      )}
      {rosto && rosto !== "confere" && rosto !== "sem_cadastro" && (
        <p className="flex items-center gap-2 text-xl text-[#C2410C]">
          <ScanFace className="size-6" aria-hidden="true" /> Rosto não confirmado: a foto vai para conferência.
        </p>
      )}
      <span className="text-xl text-slate-500">Toque na tela para voltar</span>
    </button>
  );
}

function TelaSucessoOffline({ nome, tipo, instante, fuso, onFechar }: { nome: string; tipo: TipoMarcacao; instante: number; fuso: string; onFechar: () => void }) {
  const hora = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: fuso }).format(instante);
  const dia = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: fuso }).format(instante);
  const horaNum = Number(new Intl.DateTimeFormat("pt-BR", { hour: "numeric", hourCycle: "h23", timeZone: fuso }).format(instante));
  const { rotulo, cor, icone: Icone } = TIPOS[tipo];
  return (
    <button type="button" onClick={onFechar} className="flex w-full max-w-4xl cursor-pointer flex-col items-center gap-8" role="status" aria-live="polite">
      <div className="flex items-center gap-3 text-3xl font-bold text-[#15803D] sm:gap-4 sm:text-5xl">
        <CheckCircle2 className="size-12 sm:size-16" aria-hidden="true" /> Ponto guardado
      </div>
      <p className="text-center text-2xl sm:text-4xl">
        {saudacao(horaNum)}, <strong>{nome.split(" ")[0]}</strong>!
      </p>
      <div className="flex flex-col items-center gap-4 rounded-3xl bg-white p-6 shadow-md ring-1 ring-slate-200 sm:p-8">
        <span style={{ backgroundColor: cor }} className="flex items-center gap-2 rounded-2xl px-5 py-3 text-2xl font-bold text-white uppercase sm:gap-3 sm:px-8 sm:py-4 sm:text-4xl">
          <Icone className="size-8 sm:size-12" aria-hidden="true" /> {rotulo}
        </span>
        <span className="text-6xl leading-none font-bold tabular-nums sm:text-[6rem]">{hora}</span>
        <span className="text-lg text-slate-600 sm:text-2xl">{dia}</span>
      </div>
      <p className="flex max-w-2xl items-start gap-3 text-left text-lg text-[#9A3412] sm:text-2xl">
        <WifiOff className="mt-1 size-7 shrink-0" aria-hidden="true" />
        Registrada sem internet. O tablet envia sozinho quando a conexão voltar, com esta hora. O comprovante chega depois no Meu ponto.
      </p>
      <span className="text-xl text-slate-500">Toque na tela para voltar</span>
    </button>
  );
}

function TelaParear({ onPareado }: { onPareado: () => void }) {
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  return (
    <form
      className="flex w-full max-w-xl flex-col items-center gap-8 text-center"
      onSubmit={async (e) => {
        e.preventDefault();
        setEnviando(true);
        setErro(null);
        const r = await postJson("parear", { codigo });
        setEnviando(false);
        if (!r.ok) return setErro(r.dados.erro ?? "Não foi possível conectar.");
        onPareado();
      }}
    >
      <Clock3 className="size-20 text-slate-400" aria-hidden="true" />
      <h1 className="text-3xl font-bold sm:text-4xl">Conectar este tablet</h1>
      <p className="text-lg text-slate-600 sm:text-2xl">
        No painel do Ponto.IA, abra <strong>Tablets → Conectar tablet</strong> e digite aqui o código de 8 caracteres.
      </p>
      <label htmlFor="codigo" className="sr-only">
        Código de conexão
      </label>
      <input
        id="codigo"
        value={codigo}
        onChange={(e) => setCodigo(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8))}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        className="h-20 w-full rounded-2xl border-2 border-slate-300 bg-white text-center font-mono text-3xl tracking-[0.2em] uppercase focus:border-slate-900 focus:outline-none sm:h-24 sm:text-5xl sm:tracking-[0.3em]"
        placeholder="ABCD2345"
      />
      {erro && (
        <p className="text-2xl font-semibold text-[#B91C1C]" role="alert">
          {erro}
        </p>
      )}
      <button
        type="submit"
        disabled={codigo.length !== 8 || enviando}
        className="min-h-20 w-full cursor-pointer rounded-2xl bg-slate-900 text-2xl font-bold text-white disabled:opacity-40 sm:min-h-24 sm:text-3xl"
      >
        {enviando ? "Conectando…" : "Conectar"}
      </button>
    </form>
  );
}
