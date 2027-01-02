"use client";

import { ExternalLink, LocateFixed } from "lucide-react";
import { useState } from "react";
import { salvarAreaFilial, type EstadoFilial } from "@/app/painel/filiais/actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { Campo } from "@/components/ui/campo";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";
import { lerCoordenadas } from "@/lib/filiais";

/** Área do local de trabalho (centro + raio) usada para conferir a batida pelo celular. */
export function FormAreaFilial({ filialId, latitude, longitude, raio }: { filialId: string; latitude: number | null; longitude: number | null; raio: number | null }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoFilial>(salvarAreaFilial, {});
  const [coordenadas, setCoordenadas] = useState(latitude != null && longitude != null ? `${latitude}, ${longitude}` : "");
  const [buscando, setBuscando] = useState(false);
  const [erroLocal, setErroLocal] = useState<string | null>(null);
  const ponto = lerCoordenadas(coordenadas);

  function usarEsteAparelho() {
    if (!("geolocation" in navigator)) return setErroLocal("Este aparelho não informa a localização.");
    setBuscando(true);
    setErroLocal(null);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setCoordenadas(`${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)}`);
        if (p.coords.accuracy > 100) setErroLocal(`A precisão foi baixa (uns ${Math.round(p.coords.accuracy)} m). Se puder, use o celular dentro do local, com o GPS ligado.`);
        setBuscando(false);
      },
      (e) => {
        setErroLocal(e.code === e.PERMISSION_DENIED ? "Você não permitiu a localização neste navegador." : "Não foi possível achar a localização agora.");
        setBuscando(false);
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {estado.sucesso && <Aviso tipo="sucesso">{estado.sucesso}</Aviso>}
      {erroLocal && <Aviso tipo="alerta">{erroLocal}</Aviso>}
      <input type="hidden" name="filial" value={filialId} />
      <Campo
        rotulo="Coordenadas do local"
        name="coordenadas"
        value={coordenadas}
        onChange={(e) => setCoordenadas(e.target.value)}
        placeholder="-23.550520, -46.633308"
        inputMode="decimal"
        ajuda="No Google Maps, toque e segure no local e copie os números que aparecem. Ou, estando no local, use o botão abaixo. Deixe vazio para remover a área."
      />
      <div className="flex flex-wrap gap-2">
        <Botao type="button" variante="secundario" onClick={usarEsteAparelho} carregando={buscando} textoCarregando="Buscando…">
          <LocateFixed className="size-4" aria-hidden="true" /> Usar a localização deste aparelho
        </Botao>
        {ponto && (
          <a
            href={`https://www.openstreetmap.org/?mlat=${ponto.latitude}&mlon=${ponto.longitude}#map=18/${ponto.latitude}/${ponto.longitude}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-primary hover:underline"
          >
            <ExternalLink className="size-4" aria-hidden="true" /> Conferir no mapa
          </a>
        )}
      </div>
      <Campo
        rotulo="Raio da área (metros)"
        name="raio"
        type="number"
        min={50}
        max={5000}
        step={10}
        defaultValue={raio ?? 200}
        ajuda="Distância máxima do ponto marcado. 200 m costuma bastar; aumente se o GPS da região for fraco."
      />
      <Botao type="submit" carregando={pendente} className="self-start">
        Salvar área
      </Botao>
    </form>
  );
}
