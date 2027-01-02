"use client";

import { definirBatidaCelular, type EstadoBatidaCelular } from "@/app/painel/funcionarios/portal-actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";

export type ModoCelular = "area" | "externo";
export const ROTULO_MODO_CELULAR: Record<ModoCelular, string> = {
  area: "confere a área da filial",
  externo: "trabalho externo (só registra o local)",
};

/** Cartão "Batida pelo celular" no cadastro do funcionário. */
export function BatidaCelular({
  funcionarioId, liberada, modo, modoEmpresa, temAcesso, temArea,
}: { funcionarioId: string; liberada: boolean; modo: ModoCelular | null; modoEmpresa: ModoCelular; temAcesso: boolean; temArea: boolean }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoBatidaCelular>(definirBatidaCelular, {});
  const modoQueVale = modo ?? modoEmpresa;
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {estado.sucesso && <Aviso tipo="sucesso">{estado.sucesso}</Aviso>}
      <input type="hidden" name="funcionario" value={funcionarioId} />
      <p className="text-sm">
        {liberada ? (
          <>
            <strong>Liberada</strong>, {ROTULO_MODO_CELULAR[modoQueVale]}.
          </>
        ) : (
          <>
            <strong>Desligada.</strong> O funcionário bate o ponto só no tablet.
          </>
        )}
      </p>
      {!temAcesso && !liberada && <Aviso tipo="info">Para usar, o funcionário precisa ter acesso ao Meu ponto (veja acima).</Aviso>}
      {modoQueVale === "area" && !temArea && (
        <Aviso tipo="alerta">A filial dele ainda não tem a área do local de trabalho. Marque em Filiais para o sistema conferir onde a batida foi feita.</Aviso>
      )}
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Como funciona para este funcionário
        <select name="modo" defaultValue={modo ?? ""} className="min-h-11 rounded-lg border border-border bg-card px-3 text-base font-normal">
          <option value="">Igual à empresa ({ROTULO_MODO_CELULAR[modoEmpresa]})</option>
          <option value="area">Confere a área da filial (ex.: trabalha na loja)</option>
          <option value="externo">Trabalho externo: só registra o local (ex.: vendedor externo)</option>
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        {liberada ? (
          <>
            <Botao type="submit" name="acao" value="salvar" carregando={pendente}>
              Salvar
            </Botao>
            <Botao type="submit" name="acao" value="desligar" variante="secundario" disabled={pendente}>
              Desligar batida pelo celular
            </Botao>
          </>
        ) : (
          <Botao type="submit" name="acao" value="liberar" carregando={pendente}>
            Liberar batida pelo celular
          </Botao>
        )}
      </div>
    </form>
  );
}
