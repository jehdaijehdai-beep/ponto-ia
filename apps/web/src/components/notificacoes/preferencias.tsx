"use client";

import { useState } from "react";
import { salvarPreferencias, type EstadoNotificacao } from "@/app/painel/notificacoes/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";

type Prefs = { batidas: boolean; alertas_extra: boolean; ocultar_nome: boolean; silencio_inicio: string | null; silencio_fim: string | null };

function Opcao({ nome, marcado, onChange, titulo, descricao }: { nome: string; marcado: boolean; onChange: (v: boolean) => void; titulo: string; descricao: string }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-border px-3 py-2.5">
      <input type="checkbox" checked={marcado} onChange={(e) => onChange(e.target.checked)} className="mt-1 size-5 shrink-0 accent-[var(--marca)]" />
      <input type="hidden" name={nome} value={marcado ? "sim" : "nao"} />
      <span>
        <span className="block text-sm font-semibold">{titulo}</span>
        <span className="block text-sm text-muted-foreground">{descricao}</span>
      </span>
    </label>
  );
}

export function PreferenciasNotificacao({ inicial }: { inicial: Prefs }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoNotificacao>(salvarPreferencias, {});
  const [batidas, setBatidas] = useState(inicial.batidas);
  const [ocultar, setOcultar] = useState(inicial.ocultar_nome);
  const [extra, setExtra] = useState(inicial.alertas_extra);
  const [silencio, setSilencio] = useState(!!inicial.silencio_inicio);

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3" noValidate>
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {estado.sucesso && <Aviso tipo="sucesso">{estado.sucesso}</Aviso>}
      <Opcao nome="batidas" marcado={batidas} onChange={setBatidas} titulo="Avisar a cada batida de ponto" descricao="Nome do funcionário, tipo da marcação, dia, data, horário e filial." />
      <Opcao
        nome="alertas_extra"
        marcado={extra}
        onChange={setExtra}
        titulo="Avisar 30 min antes do limite de hora extra"
        descricao="Quando um funcionário estiver perto de passar das 2h extras do dia (CLT art. 59)."
      />
      <Opcao
        nome="ocultar_nome"
        marcado={ocultar}
        onChange={setOcultar}
        titulo="Ocultar o nome do funcionário"
        descricao='Mostra só "Nova marcação registrada" — útil se outras pessoas veem a tela do seu celular.'
      />
      <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-border px-3 py-2.5">
        <input type="checkbox" checked={silencio} onChange={(e) => setSilencio(e.target.checked)} className="mt-1 size-5 shrink-0 accent-[var(--marca)]" />
        <span className="flex-1">
          <span className="block text-sm font-semibold">Horário de silêncio</span>
          <span className="block text-sm text-muted-foreground">Não avisa neste intervalo (no horário da filial).</span>
          {silencio && (
            <span className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              das
              <input type="time" name="silencio_inicio" defaultValue={inicial.silencio_inicio ?? "22:00"} aria-label="Início do silêncio" className="min-h-11 rounded-lg border border-border bg-background px-2" />
              às
              <input type="time" name="silencio_fim" defaultValue={inicial.silencio_fim ?? "06:00"} aria-label="Fim do silêncio" className="min-h-11 rounded-lg border border-border bg-background px-2" />
            </span>
          )}
        </span>
      </label>
      {!silencio && (
        <>
          <input type="hidden" name="silencio_inicio" value="" />
          <input type="hidden" name="silencio_fim" value="" />
        </>
      )}
      <Botao type="submit" carregando={pendente} textoCarregando="Salvando…" className="w-fit">
        Salvar preferências
      </Botao>
    </form>
  );
}
