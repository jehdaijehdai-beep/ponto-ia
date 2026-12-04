"use client";

import { Camera } from "lucide-react";
import { useState, useTransition, type FormEvent } from "react";
import { enviarAtestadoPortal, type EstadoAtestado } from "@/app/meu-ponto/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";

const campo = "min-h-11 w-full min-w-0 rounded-lg border border-border bg-card px-3 text-base";

/** Reduz fotos grandes do celular (até 1600 px, JPEG) para caber no limite de 2 MB. PDF vai como está. */
async function prepararAnexo(arquivo: File): Promise<Blob> {
  if (arquivo.type === "application/pdf" || arquivo.size < 900 * 1024) return arquivo;
  const bitmap = await createImageBitmap(arquivo);
  const escala = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * escala);
  canvas.height = Math.round(bitmap.height * escala);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((ok, falha) => canvas.toBlob((b) => (b ? ok(b) : falha(new Error("falha"))), "image/jpeg", 0.85));
}

export function FormAtestado({ hoje }: { hoje: string }) {
  const [versao, setVersao] = useState(0);
  const [mensagem, setMensagem] = useState<string>();
  return <Interno key={versao} hoje={hoje} mensagem={mensagem} aoEnviar={(m) => (setMensagem(m), setVersao((v) => v + 1))} />;
}

function Interno({ hoje, mensagem, aoEnviar }: { hoje: string; mensagem?: string; aoEnviar: (m: string) => void }) {
  const [estado, setEstado] = useState<EstadoAtestado>({});
  const [tipo, setTipo] = useState<"atestado" | "declaracao">("atestado");
  const [duracao, setDuracao] = useState<"dia" | "horas">("dia");
  const [inicio, setInicio] = useState(hoje);
  const [nomeArquivo, setNomeArquivo] = useState<string>();
  const [enviando, iniciar] = useTransition();

  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    iniciar(async () => {
      setEstado({});
      const arquivo = dados.get("anexo");
      if (arquivo instanceof File && arquivo.size > 0) {
        try {
          const pronto = await prepararAnexo(arquivo);
          dados.set("anexo", pronto, arquivo.type === "application/pdf" ? arquivo.name : "documento.jpg");
        } catch {
          return setEstado({ erro: "Não foi possível ler o arquivo. Envie uma foto (JPG, PNG) ou PDF." });
        }
      }
      if (duracao === "horas") dados.set("fim", String(dados.get("inicio")));
      const r = await enviarAtestadoPortal({}, dados);
      if (r.sucesso) aoEnviar(r.sucesso);
      else setEstado(r);
    });
  }

  return (
    <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
      {mensagem && !estado.erro && <Aviso tipo="sucesso">{mensagem}</Aviso>}
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      <input type="hidden" name="tipo" value={tipo} />
      <input type="hidden" name="duracao" value={duracao} />
      <div role="radiogroup" aria-label="Tipo do documento" className="grid grid-cols-2 gap-2">
        {([["atestado", "Atestado médico"], ["declaracao", "Declaração de horas"]] as const).map(([v, r]) => (
          <button key={v} type="button" role="radio" aria-checked={tipo === v} onClick={() => (setTipo(v), setDuracao(v === "declaracao" ? "horas" : "dia"))}
            className={`min-h-11 cursor-pointer rounded-lg border px-2 text-sm font-semibold ${tipo === v ? "border-primary bg-primary text-on-primary" : "border-border bg-card hover:bg-muted"}`}>
            {r}
          </button>
        ))}
      </div>
      <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border px-4 py-6 text-center hover:bg-muted">
        <Camera className="size-8 text-primary" aria-hidden="true" />
        <span className="font-semibold">{nomeArquivo ? "Foto escolhida — toque para trocar" : "Tirar foto do documento"}</span>
        <span className="text-xs text-muted-foreground">{nomeArquivo ?? "Ou escolha uma foto ou PDF do celular"}</span>
        <input type="file" name="anexo" accept="image/*,application/pdf" className="sr-only" onChange={(e) => setNomeArquivo(e.target.files?.[0]?.name)} />
      </label>
      {duracao === "dia" ? (
        <div className="grid grid-cols-2 gap-3">
          <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
            Primeiro dia
            <input type="date" name="inicio" value={inicio} onChange={(e) => setInicio(e.target.value)} className={campo} />
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
            Último dia
            <input type="date" name="fim" defaultValue={hoje} min={inicio} className={campo} />
          </label>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
            Dia
            <input type="date" name="inicio" value={inicio} onChange={(e) => setInicio(e.target.value)} className={campo} />
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
            Quantas horas
            <input type="time" name="horas" defaultValue="02:00" className={campo} />
          </label>
        </div>
      )}
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Observação (opcional)
        <input name="motivo" maxLength={300} placeholder="Ex.: consulta no posto de saúde" className={campo} />
      </label>
      <Botao type="submit" carregando={enviando} textoCarregando="Enviando…">
        Enviar para o RH
      </Botao>
      <p className="text-xs text-muted-foreground">Só o RH vê o documento. Ele entra no cálculo das horas depois que o RH aprovar.</p>
    </form>
  );
}
