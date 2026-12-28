"use client";

import { CameraOff, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { carregarMotor, lerRosto, mediaVetores } from "@/lib/facial/motor";
import { criarDetectorPiscada } from "@/lib/facial/piscada";

export type ResultadoFacial = {
  foto: Blob;
  /** Vetor do rosto (1024 números) ou null se nenhum rosto foi lido a tempo. */
  vetor: number[] | null;
  /** Piscou durante a leitura (prova de vida). */
  vivo: boolean;
  real: number | null;
  vida: number | null;
};

type Fase = "preparando" | "enquadrar" | "piscar" | "lendo";

const TEMPO_ROSTO_MS = 12_000; // sem rosto até aqui: segue sem leitura (a batida nunca é impedida)
const TEMPO_PISCAR_MS = 8_000; // sem piscar até aqui: segue marcando "sem prova de vida"
const TEMPO_DEPOIS_PISCAR_MS = 3_000; // piscou mas não deu para ler de novo: usa a leitura de antes
const LEITURAS_CADASTRO = 3;

const MENSAGEM: Record<Fase, string> = {
  preparando: "Preparando a câmera…",
  enquadrar: "Posicione o rosto dentro da moldura",
  piscar: "Agora feche e abra os olhos, devagar",
  lendo: "Lendo o rosto…",
};

/**
 * Câmera com leitura do rosto no próprio aparelho.
 * - "verificar" (tablet): pede uma piscada (prova de vida) e lê o rosto com os olhos abertos.
 * - "cadastrar" (painel): o RH acompanha; faz 3 leituras e tira a média.
 * Se a biblioteca não carregar (aparelho antigo), tira só a foto: vetor = null.
 */
export function CameraFacial({
  modo,
  grande = false,
  onConcluir,
  onFalha,
}: {
  modo: "verificar" | "cadastrar";
  grande?: boolean;
  onConcluir: (r: ResultadoFacial) => void;
  onFalha: (motivo: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [fase, setFase] = useState<Fase>("preparando");
  const [aviso, setAviso] = useState<string | null>(null);
  // Callbacks em ref: o pai re-renderiza a cada segundo (relógio) e isso não pode reiniciar a câmera.
  const cbConcluir = useRef(onConcluir);
  const cbFalha = useRef(onFalha);
  useEffect(() => {
    cbConcluir.current = onConcluir;
    cbFalha.current = onFalha;
  });

  useEffect(() => {
    let cancelado = false;
    let fluxo: MediaStream | null = null;

    const foto = (v: HTMLVideoElement) =>
      new Promise<Blob | null>((ok) => {
        const canvas = document.createElement("canvas");
        const escala = Math.min(1, 640 / (v.videoWidth || 640));
        canvas.width = Math.round((v.videoWidth || 640) * escala);
        canvas.height = Math.round((v.videoHeight || 480) * escala);
        canvas.getContext("2d")!.drawImage(v, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(ok, "image/jpeg", 0.8);
      });

    const concluir = async (v: HTMLVideoElement, dados: Omit<ResultadoFacial, "foto">) => {
      const b = await foto(v);
      fluxo?.getTracks().forEach((t) => t.stop());
      if (cancelado) return;
      if (!b) return cbFalha.current("Não foi possível tirar a foto.");
      cbConcluir.current({ foto: b, ...dados });
    };

    (async () => {
      try {
        fluxo = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
      } catch {
        if (!cancelado) cbFalha.current("Câmera indisponível. Verifique a permissão da câmera neste aparelho.");
        return;
      }
      const v = video.current;
      if (cancelado || !v) return fluxo.getTracks().forEach((t) => t.stop());
      v.srcObject = fluxo;
      await v.play().catch(() => undefined);

      let human;
      try {
        human = await carregarMotor();
      } catch {
        // Sem reconhecimento neste aparelho: segue só com a foto (contagem curta para enquadrar).
        if (cancelado) return;
        setFase("enquadrar");
        setAviso("Reconhecimento indisponível neste aparelho: só a foto será tirada.");
        await new Promise((r) => setTimeout(r, 2500));
        if (!cancelado) await concluir(v, { vetor: null, vivo: false, real: null, vida: null });
        return;
      }
      if (cancelado) return;
      setFase("enquadrar");

      // O tempo limite conta a partir da primeira leitura (a preparação do aparelho não conta).
      let inicio = 0;
      let inicioPiscar = 0;
      let piscouEm = 0;
      let vetorAntes: number[] | null = null;
      const piscada = criarDetectorPiscada();
      const vetores: number[][] = [];
      const reais: number[] = [];
      const vidas: number[] = [];
      const media = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

      while (!cancelado) {
        // Esperando a piscada: leitura rápida (só rosto e olhos) para pegar mais quadros por segundo.
        const rapida = modo === "verificar" && inicioPiscar > 0 && piscouEm === 0;
        const l = await lerRosto(human, v, rapida).catch(() => null);
        if (cancelado) return;
        const agora = performance.now();
        if (inicio === 0) inicio = agora;
        if (l?.real != null) reais.push(l.real);
        if (l?.vida != null) vidas.push(l.vida);

        if (!l || l.rostos === 0) setAviso(null);
        else if (l.rostos > 1) setAviso("Só uma pessoa na frente da câmera.");
        else if (!l.enquadrado) setAviso("Aproxime o rosto e centralize na moldura.");
        else setAviso(null);

        const umRosto = !!l && l.rostos === 1;
        const bom = umRosto && l.enquadrado && !!l.vetor;

        if (modo === "cadastrar") {
          if (bom && !l.olhosFechados) {
            vetores.push(l.vetor!);
            setFase("lendo");
            if (vetores.length >= LEITURAS_CADASTRO) {
              return void concluir(v, { vetor: mediaVetores(vetores), vivo: false, real: media(reais), vida: media(vidas) });
            }
            await new Promise((r) => setTimeout(r, 250));
          }
        } else {
          // A abertura dos olhos é acompanhada desde o início, para saber a abertura normal da pessoa.
          const fechouEAbriu = umRosto && l.abertura != null && piscada.registrar(l.abertura, l.olhosFechados);
          if (inicioPiscar === 0) {
            if (bom) {
              vetorAntes = l.vetor;
              inicioPiscar = agora;
              setFase("piscar");
            }
          } else if (piscouEm === 0) {
            if (fechouEAbriu) {
              piscouEm = agora;
              setFase("lendo");
            } else if (agora - inicioPiscar > TEMPO_PISCAR_MS) {
              return void concluir(v, { vetor: vetorAntes, vivo: false, real: media(reais), vida: media(vidas) });
            }
          } else {
            // Piscou: uma leitura completa com o olho aberto confirma que é o mesmo rosto.
            if (bom && !l.olhosFechados) return void concluir(v, { vetor: l.vetor, vivo: true, real: media(reais), vida: media(vidas) });
            if (agora - piscouEm > TEMPO_DEPOIS_PISCAR_MS) {
              return void concluir(v, { vetor: vetorAntes, vivo: true, real: media(reais), vida: media(vidas) });
            }
          }
        }

        if (inicioPiscar === 0 && agora - inicio > TEMPO_ROSTO_MS) {
          return void concluir(v, { vetor: null, vivo: false, real: media(reais), vida: media(vidas) });
        }
        if (!rapida) await new Promise((r) => setTimeout(r, 60));
      }
    })();

    return () => {
      cancelado = true;
      fluxo?.getTracks().forEach((t) => t.stop());
    };
  }, [modo]);

  const corMoldura = fase === "piscar" ? "border-amber-300" : fase === "lendo" ? "border-green-400" : "border-white/80";
  return (
    <div className="flex w-full flex-col items-center gap-3">
      <div className={`relative mx-auto aspect-[4/3] w-full overflow-hidden rounded-3xl bg-slate-900 ${grande ? "max-w-2xl" : "max-w-md"}`}>
        <video ref={video} playsInline muted className="size-full -scale-x-100 object-cover" />
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
          <div className={`h-3/4 w-1/2 rounded-[50%] border-4 shadow-[0_0_0_9999px_rgba(15,23,42,0.35)] transition-colors ${corMoldura}`} />
        </div>
        {fase === "preparando" && (
          <div className="absolute inset-0 flex items-center justify-center">
            <Loader2 className="size-14 animate-spin text-white" aria-hidden="true" />
          </div>
        )}
      </div>
      <p role="status" aria-live="polite" className={`text-center font-semibold ${grande ? "text-2xl sm:text-3xl" : "text-base"}`}>
        {MENSAGEM[fase]}
      </p>
      {aviso && (
        <p className={`flex items-center gap-2 text-center text-amber-700 ${grande ? "text-xl" : "text-sm"}`}>
          {aviso.startsWith("Reconhecimento") && <CameraOff className="size-5 shrink-0" aria-hidden="true" />}
          {aviso}
        </p>
      )}
    </div>
  );
}
