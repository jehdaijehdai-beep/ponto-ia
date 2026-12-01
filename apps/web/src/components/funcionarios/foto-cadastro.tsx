"use client";

import { Camera, FileSignature, Loader2, Printer, ShieldCheck, ShieldOff, UserRound } from "lucide-react";
import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { enviarFotoCadastro, registrarConsentimento, type EstadoFuncionario } from "@/app/painel/funcionarios/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";

type Props = {
  funcionarioId: string;
  nome: string;
  consentimentoEm: string | null;
  fotoUrl: string | null;
  historico: { forma: string; criado_em: string }[];
};

const ROTULO_FORMA: Record<string, string> = {
  termo_assinado: "Termo assinado",
  recusa: "Recusou",
  revogacao: "Revogou",
};

const formato = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

/** Reduz a imagem para no máximo 720 px (JPEG ~85%) antes de enviar. */
async function reduzirImagem(arquivo: File): Promise<Blob> {
  const bitmap = await createImageBitmap(arquivo);
  const escala = Math.min(1, 720 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * escala);
  canvas.height = Math.round(bitmap.height * escala);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((ok, falha) => canvas.toBlob((b) => (b ? ok(b) : falha(new Error("falha"))), "image/jpeg", 0.85));
}

export function FotoCadastro({ funcionarioId, nome, consentimentoEm, fotoUrl, historico }: Props) {
  const [estado, setEstado] = useState<EstadoFuncionario>({});
  const [ocupado, iniciar] = useTransition();
  const [previa, setPrevia] = useState<string | null>(null);
  const [confirmarRevogar, setConfirmarRevogar] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const temConsentimento = !!consentimentoEm;
  const ultimaForma = historico[0]?.forma;

  const consentir = (forma: "termo_assinado" | "recusa" | "revogacao") =>
    iniciar(async () => {
      setEstado(await registrarConsentimento(funcionarioId, forma));
      setConfirmarRevogar(false);
    });

  async function aoEscolher(e: React.ChangeEvent<HTMLInputElement>) {
    const arquivo = e.target.files?.[0];
    e.target.value = "";
    if (!arquivo) return;
    setEstado({});
    try {
      const reduzida = await reduzirImagem(arquivo);
      setPrevia(URL.createObjectURL(reduzida));
      const dados = new FormData();
      dados.set("funcionario", funcionarioId);
      dados.set("foto", reduzida, "cadastro.jpg");
      iniciar(async () => {
        const r = await enviarFotoCadastro({}, dados);
        setEstado(r);
        if (r.erro) setPrevia(null);
      });
    } catch {
      setEstado({ erro: "Não foi possível ler esta imagem. Tente outra foto." });
    }
  }

  const foto = previa ?? fotoUrl;

  return (
    <div className="flex flex-col gap-4">
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {estado.sucesso && <Aviso tipo="sucesso">{estado.sucesso}</Aviso>}

      {/* Situação do consentimento */}
      <div className={`flex items-start gap-3 rounded-lg border px-4 py-3 ${temConsentimento ? "border-green-700/30 bg-green-50" : "border-border bg-muted/50"}`}>
        {temConsentimento ? (
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-green-800" aria-hidden="true" />
        ) : (
          <ShieldOff className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        )}
        <div className="text-sm">
          <p className="font-semibold">
            {temConsentimento
              ? `Consentimento ativo desde ${formato.format(new Date(consentimentoEm!))}`
              : ultimaForma === "recusa"
                ? "O funcionário recusou o uso da imagem"
                : ultimaForma === "revogacao"
                  ? "Consentimento revogado"
                  : "Consentimento ainda não registrado"}
          </p>
          <p className="text-muted-foreground">
            {temConsentimento
              ? "A foto de cadastro pode ser usada para conferir as batidas."
              : "Sem consentimento, o funcionário bate o ponto normalmente com PIN ou nome, sem foto de cadastro."}
          </p>
        </div>
      </div>

      {!temConsentimento && (
        <div className="flex flex-col gap-3">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            <li>Imprima o termo e peça para {nome.split(" ")[0]} ler e assinar.</li>
            <li>Guarde o termo assinado e registre aqui a decisão.</li>
          </ol>
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/painel/funcionarios/${funcionarioId}/termo`}
              target="_blank"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-4 text-[15px] font-semibold hover:bg-muted"
            >
              <Printer className="size-4" aria-hidden="true" /> Imprimir termo
            </Link>
            <Botao type="button" carregando={ocupado} onClick={() => consentir("termo_assinado")}>
              <FileSignature className="size-4" aria-hidden="true" /> Registrar termo assinado
            </Botao>
            <Botao type="button" variante="fantasma" disabled={ocupado} onClick={() => consentir("recusa")}>
              Registrar recusa
            </Botao>
          </div>
        </div>
      )}

      {temConsentimento && (
        <div className="flex flex-wrap items-center gap-5">
          <div className="relative flex size-36 items-center justify-center overflow-hidden rounded-xl bg-muted">
            {foto ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={foto} alt={`Foto de cadastro de ${nome}`} className="size-full object-cover" />
            ) : (
              <UserRound className="size-14 text-muted-foreground" aria-label="Sem foto de cadastro" />
            )}
            {ocupado && (
              <div className="absolute inset-0 flex items-center justify-center bg-white/70">
                <Loader2 className="size-8 animate-spin" aria-label="Enviando" />
              </div>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <input ref={input} type="file" accept="image/jpeg,image/webp,image/png,image/heic" capture="user" className="sr-only" onChange={aoEscolher} aria-label="Foto de cadastro" />
            <Botao type="button" onClick={() => input.current?.click()} disabled={ocupado}>
              <Camera className="size-4" aria-hidden="true" /> {foto ? "Trocar foto" : "Tirar ou enviar foto"}
            </Botao>
            <p className="max-w-64 text-xs text-muted-foreground">Rosto de frente, bem iluminado, sem boné ou óculos escuros.</p>
            {!confirmarRevogar ? (
              <button type="button" onClick={() => setConfirmarRevogar(true)} className="w-fit cursor-pointer rounded text-sm font-medium text-destructive hover:underline">
                Revogar consentimento
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span>A foto será apagada.</span>
                <Botao type="button" variante="perigo" carregando={ocupado} onClick={() => consentir("revogacao")}>
                  Confirmar revogação
                </Botao>
                <Botao type="button" variante="fantasma" onClick={() => setConfirmarRevogar(false)}>
                  Cancelar
                </Botao>
              </div>
            )}
          </div>
        </div>
      )}

      {historico.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium text-muted-foreground">Histórico do consentimento ({historico.length})</summary>
          <ul className="mt-2 space-y-1">
            {historico.map((h, i) => (
              <li key={i} className="text-muted-foreground">
                {formato.format(new Date(h.criado_em))} — {ROTULO_FORMA[h.forma] ?? h.forma}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
