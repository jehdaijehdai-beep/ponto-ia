"use client";

import { CameraOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/**
 * Selfie de evidência com contagem regressiva de 3 s.
 * Chama onFoto(blob) com um JPEG ~640 px, ou onFalha() se não houver câmera.
 */
export function CameraSelfie({ onFoto, onFalha }: { onFoto: (foto: Blob) => void; onFalha: (motivo: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [contagem, setContagem] = useState(3);
  const [pronta, setPronta] = useState(false);
  const fluxo = useRef<MediaStream | null>(null);
  const concluido = useRef(false);
  // Callbacks em ref: o pai re-renderiza a cada segundo (relógio) e isso não pode reiniciar a câmera.
  const cbFoto = useRef(onFoto);
  const cbFalha = useRef(onFalha);
  useEffect(() => {
    cbFoto.current = onFoto;
    cbFalha.current = onFalha;
  });

  useEffect(() => {
    let cancelado = false;
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        if (cancelado) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        fluxo.current = stream;
        if (video.current) {
          video.current.srcObject = stream;
          await video.current.play();
          setPronta(true);
        }
      } catch {
        if (!cancelado) cbFalha.current("Câmera indisponível. Verifique a permissão da câmera neste tablet.");
      }
    })();
    return () => {
      cancelado = true;
      fluxo.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    if (!pronta) return;
    if (contagem === 0) {
      if (concluido.current) return;
      concluido.current = true;
      const v = video.current!;
      const canvas = document.createElement("canvas");
      const escala = Math.min(1, 640 / (v.videoWidth || 640));
      canvas.width = Math.round((v.videoWidth || 640) * escala);
      canvas.height = Math.round((v.videoHeight || 480) * escala);
      canvas.getContext("2d")!.drawImage(v, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((b) => (b ? cbFoto.current(b) : cbFalha.current("Não foi possível tirar a foto.")), "image/jpeg", 0.8);
      fluxo.current?.getTracks().forEach((t) => t.stop());
      return;
    }
    const t = setTimeout(() => setContagem((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [pronta, contagem]);

  return (
    <div className="relative mx-auto aspect-[4/3] w-full max-w-2xl overflow-hidden rounded-3xl bg-slate-900">
      <video ref={video} playsInline muted className="size-full -scale-x-100 object-cover" />
      {/* Moldura do rosto */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
        <div className="h-3/4 w-1/2 rounded-[50%] border-4 border-white/80 shadow-[0_0_0_9999px_rgba(15,23,42,0.35)]" />
      </div>
      {pronta && contagem > 0 && (
        <div className="absolute inset-0 flex items-center justify-center" role="status" aria-live="assertive">
          <span className="text-[10rem] leading-none font-bold text-white drop-shadow-lg">{contagem}</span>
        </div>
      )}
      {!pronta && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-2xl text-white">
          <CameraOff className="size-12 animate-pulse" aria-hidden="true" />
          Abrindo a câmera…
        </div>
      )}
    </div>
  );
}
