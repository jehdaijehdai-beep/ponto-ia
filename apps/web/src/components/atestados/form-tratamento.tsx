"use client";

import { Paperclip } from "lucide-react";
import { useState, useTransition, type FormEvent } from "react";
import { lancarTratamento, type EstadoTratamento } from "@/app/painel/atestados/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { AJUDA_TRATAMENTO, ROTULO_TRATAMENTO, type TipoTratamento } from "@/lib/jornada/calendario";

type Props = {
  funcionarios: { id: string; nome: string }[];
  inicial?: string;
  hoje: string;
  aprovaDireto: boolean;
};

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

export function FormTratamento(props: Props) {
  // Depois de salvar, recria o formulário limpo (mantendo a mensagem).
  const [versao, setVersao] = useState(0);
  const [mensagem, setMensagem] = useState<string>();
  return <Interno key={versao} {...props} mensagem={mensagem} aoSalvar={(m) => (setMensagem(m), setVersao((v) => v + 1))} />;
}

function Interno({ funcionarios, inicial, hoje, aprovaDireto, mensagem, aoSalvar }: Props & { mensagem?: string; aoSalvar: (m: string) => void }) {
  const [estado, setEstado] = useState<EstadoTratamento>({});
  const [tipo, setTipo] = useState<TipoTratamento>("atestado");
  const [duracao, setDuracao] = useState<"dia" | "horas">("dia");
  const [inicio, setInicio] = useState(hoje);
  const [fim, setFim] = useState(hoje);
  const [salvando, iniciar] = useTransition();

  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    iniciar(async () => {
      setEstado({});
      const arquivo = dados.get("anexo");
      if (arquivo instanceof File && arquivo.size > 0) {
        try {
          const pronto = await prepararAnexo(arquivo);
          dados.set("anexo", pronto, arquivo.type === "application/pdf" ? arquivo.name : "anexo.jpg");
        } catch {
          return setEstado({ erro: "Não foi possível ler o arquivo. Envie uma foto (JPG, PNG) ou PDF." });
        }
      }
      const r = await lancarTratamento({}, dados);
      if (r.sucesso) aoSalvar(r.sucesso);
      else setEstado(r);
    });
  }

  return (
    <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {mensagem && !estado.erro && <Aviso tipo="sucesso">{mensagem}</Aviso>}

      <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
        Funcionário
        <select name="funcionario" defaultValue={inicial ?? ""} required className={`${campo} font-normal`}>
          <option value="" disabled>
            Escolha…
          </option>
          {funcionarios.map((f) => (
            <option key={f.id} value={f.id}>
              {f.nome}
            </option>
          ))}
        </select>
      </label>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Tipo</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {(Object.keys(ROTULO_TRATAMENTO) as TipoTratamento[]).map((t) => (
            <label
              key={t}
              className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 ${tipo === t ? "border-primary bg-muted" : "border-border"}`}
            >
              <input
                type="radio"
                name="tipo"
                value={t}
                checked={tipo === t}
                onChange={() => {
                  setTipo(t);
                  if (t === "declaracao") setDuracao("horas");
                }}
                className="mt-1 size-4 shrink-0 accent-[var(--marca)]"
              />
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{ROTULO_TRATAMENTO[t]}</span>
                <span className="block text-xs text-muted-foreground">{AJUDA_TRATAMENTO[t]}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Duração</legend>
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["dia", "Dia(s) inteiro(s)"],
              ["horas", "Algumas horas"],
            ] as const
          ).map(([v, r]) => (
            <label key={v} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-medium ${duracao === v ? "border-primary bg-muted" : "border-border"}`}>
              <input
                type="radio"
                name="duracao"
                value={v}
                checked={duracao === v}
                onChange={() => {
                  setDuracao(v);
                  if (v === "horas") setFim(inicio);
                }}
                className="size-4 accent-[var(--marca)]"
              />
              {r}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid grid-cols-2 gap-3">
        <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
          {duracao === "dia" ? "De" : "Dia"}
          <input
            type="date"
            name="inicio"
            value={inicio}
            onChange={(e) => {
              setInicio(e.target.value);
              if (duracao === "horas" || fim < e.target.value) setFim(e.target.value);
            }}
            className={`${campo} font-normal`}
          />
        </label>
        {duracao === "dia" ? (
          <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
            Até
            <input type="date" name="fim" value={fim} min={inicio} onChange={(e) => setFim(e.target.value)} className={`${campo} font-normal`} />
          </label>
        ) : (
          <>
            <input type="hidden" name="fim" value={inicio} />
            <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
              Quantas horas
              <input type="time" name="horas" defaultValue="02:00" step={300} className={`${campo} font-normal tabular-nums`} />
            </label>
          </>
        )}
      </div>

      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Observação (opcional)
        <textarea name="motivo" maxLength={300} rows={2} className="min-h-11 rounded-lg border border-border bg-card px-3 py-2 text-base font-normal" />
        <span className="text-xs font-normal text-muted-foreground">Não escreva a doença nem o CID: são dados de saúde protegidos pela LGPD.</span>
      </label>

      <label className="flex flex-col gap-1.5 text-sm font-medium">
        <span className="inline-flex items-center gap-1.5">
          <Paperclip className="size-4" aria-hidden="true" /> Foto ou PDF do documento (opcional)
        </span>
        <input
          type="file"
          name="anexo"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          className="min-h-11 w-full min-w-0 rounded-lg border border-border bg-card px-3 py-2 text-sm font-normal file:mr-3 file:rounded file:border-0 file:bg-muted file:px-3 file:py-1.5 file:font-semibold"
        />
        <span className="text-xs font-normal text-muted-foreground">Até 2 MB. Só dono, administrador e RH conseguem abrir o arquivo.</span>
      </label>

      <Botao type="submit" carregando={salvando} textoCarregando="Salvando…" className="w-full sm:w-fit">
        {aprovaDireto ? "Lançar e aprovar" : "Enviar para aprovação"}
      </Botao>
    </form>
  );
}
