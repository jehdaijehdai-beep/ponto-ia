"use client";

import { Clock3, ImagePlus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { salvarAparencia, type EstadoAparencia } from "@/app/painel/aparencia/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";
import { contraste, corTextoSobre, HEX_COR } from "@/lib/cor";
import { detectarTipoImagem, TAMANHO_MAXIMO_IMAGEM } from "@/lib/imagem";
import { reduzirImagem } from "@/lib/imagem-navegador";

type Props = {
  nome: string;
  slug: string;
  corInicial: string;
  mensagemInicial: string;
  logoUrl: string | null;
  fundoUrl: string | null;
  linkLogin: string;
};

function useImagem(inicial: string | null, ladoMaximo: number) {
  const [url, setUrl] = useState<string | null>(inicial);
  const [remover, setRemover] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [preparando, setPreparando] = useState(false);

  useEffect(() => () => { if (url?.startsWith("blob:")) URL.revokeObjectURL(url); }, [url]);

  async function aoEscolher(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const original = input.files?.[0];
    setErro(null);
    setAviso(null);
    if (!original) return;
    // Mesma checagem de "magic bytes" do servidor, para avisar antes de salvar.
    const inicio = new Uint8Array(await original.slice(0, 12).arrayBuffer());
    if (!detectarTipoImagem(inicio)) {
      setErro("Formato não aceito. Envie PNG, JPG ou WEBP.");
      input.value = "";
      return;
    }
    // Foto grande (ex.: de celular): reduz aqui mesmo para caber no limite, sem a pessoa precisar editar.
    let arquivo = original;
    setPreparando(true);
    try {
      arquivo = await reduzirImagem(original, { ladoMaximo, tamanhoMaximo: Math.floor(TAMANHO_MAXIMO_IMAGEM * 0.9) });
    } catch {
      arquivo = original;
    } finally {
      setPreparando(false);
    }
    if (arquivo.size > TAMANHO_MAXIMO_IMAGEM) {
      setErro("Não conseguimos reduzir esta imagem para 1 MB. Escolha outra.");
      input.value = "";
      return;
    }
    if (arquivo !== original) {
      // Troca o arquivo do campo pelo reduzido (é ele que vai no envio).
      const dt = new DataTransfer();
      dt.items.add(arquivo);
      input.files = dt.files;
      setAviso(`Imagem reduzida automaticamente (${Math.round(original.size / 1024)} KB → ${Math.round(arquivo.size / 1024)} KB).`);
    }
    setUrl(URL.createObjectURL(arquivo));
    setRemover(false);
  }
  return { url: remover ? null : url, remover, setRemover, erro, aviso, preparando, aoEscolher };
}

export function FormAparencia({ nome, slug, corInicial, mensagemInicial, logoUrl, fundoUrl, linkLogin }: Props) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoAparencia>(salvarAparencia, {});
  const [cor, setCor] = useState(corInicial);
  const [mensagem, setMensagem] = useState(mensagemInicial);
  const logo = useImagem(logoUrl, 1000);
  const fundo = useImagem(fundoUrl, 1920);

  const corValida = HEX_COR.test(cor) ? cor : corInicial;
  const corTexto = corTextoSobre(corValida);
  const contrasteFundo = contraste(corValida, "#FFFFFF");

  return (
    <div className="grid gap-8 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
      <form onSubmit={onSubmit} className="flex flex-col gap-6" noValidate>
        {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
        {estado.sucesso && <Aviso tipo="sucesso">{estado.sucesso}</Aviso>}

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">Cor da marca</legend>
          <div className="flex items-center gap-3">
            <input
              type="color"
              value={corValida}
              onChange={(e) => setCor(e.target.value.toUpperCase())}
              aria-label="Escolher cor no seletor"
              className="size-11 cursor-pointer rounded-lg border border-border bg-card p-1"
            />
            <input
              name="cor"
              value={cor}
              onChange={(e) => setCor(e.target.value.toUpperCase())}
              aria-label="Código da cor (hexadecimal)"
              maxLength={7}
              className="min-h-11 w-32 rounded-lg border border-border bg-card px-3 font-mono uppercase"
            />
          </div>
          <p className="text-sm text-muted-foreground">
            O texto dos botões fica {corTexto === "#FFFFFF" ? "branco" : "escuro"} automaticamente para garantir leitura.
          </p>
          {contrasteFundo < 3 && (
            <Aviso tipo="alerta">Cor muito clara: links e destaques podem ficar difíceis de ler sobre o fundo branco.</Aviso>
          )}
        </fieldset>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="mensagem" className="text-sm font-medium">
            Mensagem de boas-vindas
          </label>
          <textarea
            id="mensagem"
            name="mensagem"
            value={mensagem}
            onChange={(e) => setMensagem(e.target.value)}
            maxLength={160}
            rows={3}
            className="rounded-lg border border-border bg-card px-3 py-2 text-base"
          />
          <p className="text-right text-xs text-muted-foreground">{mensagem.length}/160</p>
        </div>

        <CampoImagem rotulo="Logo" nome="logo" ajuda="PNG, JPG ou WEBP. Fundo transparente fica melhor. Imagem grande é reduzida sozinha." imagem={logo} />
        <CampoImagem rotulo="Imagem de fundo (opcional)" nome="fundo" ajuda="Aparece atrás da marca no computador. Pode ser foto do celular: é reduzida sozinha." imagem={fundo} />

        <Botao type="submit" carregando={pendente || logo.preparando || fundo.preparando} textoCarregando={pendente ? "Salvando…" : "Preparando a imagem…"}>
          Salvar aparência
        </Botao>
        <p className="text-sm text-muted-foreground">
          Endereço do login da empresa:{" "}
          <a href={linkLogin} target="_blank" rel="noopener" className="font-medium break-all text-primary underline-offset-4 hover:underline">
            {linkLogin.replace(/^https?:\/\//, "")}
          </a>
          <span className="sr-only"> (abre em nova aba)</span>
        </p>
      </form>

      {/* Prévia ao vivo */}
      <section aria-label="Prévia da tela de login" className="xl:sticky xl:top-24 xl:h-fit">
        <p className="mb-2 text-sm font-medium text-muted-foreground">Prévia</p>
        <div
          className="grid overflow-hidden rounded-xl border border-border bg-background shadow-sm sm:grid-cols-[5fr_6fr]"
          style={{ "--marca": corValida, "--marca-texto": corTexto } as React.CSSProperties}
          aria-hidden="true"
          data-slug={slug}
        >
          <div className="relative flex min-h-64 flex-col justify-between overflow-hidden bg-primary p-6 text-on-primary">
            {fundo.url && (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={fundo.url} alt="" className="absolute inset-0 size-full object-cover" />
                <div className="absolute inset-0 bg-primary/80" />
              </>
            )}
            <div className="relative">
              {logo.url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logo.url} alt="" className="h-10 w-auto max-w-[160px] object-contain" />
              ) : (
                <span className="flex items-center gap-2 text-lg font-bold">
                  <Clock3 className="size-6" /> {nome}
                </span>
              )}
            </div>
            <p className="relative text-lg leading-snug font-semibold">{mensagem || "Ponto eletrônico inteligente, seguro e dentro da lei."}</p>
          </div>
          <div className="flex flex-col justify-center gap-3 p-6">
            <p className="text-lg font-bold">Entrar</p>
            <div className="h-9 rounded-md border border-border bg-card" />
            <div className="h-9 rounded-md border border-border bg-card" />
            <div className="flex h-9 items-center justify-center rounded-md bg-primary text-sm font-semibold text-on-primary">Entrar</div>
          </div>
        </div>
      </section>
    </div>
  );
}

function CampoImagem({
  rotulo,
  nome,
  ajuda,
  imagem,
}: {
  rotulo: string;
  nome: string;
  ajuda: string;
  imagem: ReturnType<typeof useImagem>;
}) {
  const id = `campo-${nome}`;
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium" id={`${id}-rotulo`}>
        {rotulo}
      </span>
      <input type="hidden" name={`remover_${nome}`} value={imagem.remover ? "sim" : "nao"} />
      <div className="flex flex-wrap items-center gap-3">
        <label
          htmlFor={id}
          className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-semibold hover:bg-muted"
        >
          <ImagePlus className="size-4" aria-hidden="true" /> {imagem.url ? "Trocar imagem" : "Escolher imagem"}
        </label>
        <input
          id={id}
          name={nome}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={imagem.aoEscolher}
          aria-labelledby={`${id}-rotulo`}
          aria-describedby={`${id}-ajuda`}
          className="sr-only"
        />
        {imagem.url && (
          <button
            type="button"
            onClick={() => imagem.setRemover(true)}
            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 text-sm font-medium text-destructive hover:bg-red-50"
          >
            <Trash2 className="size-4" aria-hidden="true" /> Remover
          </button>
        )}
      </div>
      <p id={`${id}-ajuda`} className="text-sm text-muted-foreground">
        {ajuda}
      </p>
      {imagem.preparando && <p className="text-sm text-muted-foreground">Preparando a imagem…</p>}
      {imagem.aviso && <p className="text-sm text-green-800">{imagem.aviso}</p>}
      {imagem.erro && (
        <p className="text-sm font-medium text-destructive" role="alert">
          {imagem.erro}
        </p>
      )}
    </div>
  );
}
