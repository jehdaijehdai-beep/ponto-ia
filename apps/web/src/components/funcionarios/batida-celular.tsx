"use client";

import { Smartphone } from "lucide-react";
import { definirBatidaCelular, desligarDigitalFuncionario, type EstadoBatidaCelular } from "@/app/painel/funcionarios/portal-actions";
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

export type CelularComDigital = { id: string; aparelho: string | null; criado_em: string; usado_em: string | null };

const quando = (iso: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(iso));

/** Celulares em que o funcionário ativou a digital; o RH desliga um a um. */
export function CelularesComDigital({ funcionarioId, celulares }: { funcionarioId: string; celulares: CelularComDigital[] }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoBatidaCelular>(desligarDigitalFuncionario, {});
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">Celulares com digital</h3>
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {estado.sucesso && <Aviso tipo="sucesso">{estado.sucesso}</Aviso>}
      {celulares.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum. O funcionário pode ativar a digital do próprio celular na tela &ldquo;Bater ponto&rdquo; do Meu ponto.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
          {celulares.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 p-3">
              <div className="flex min-w-0 items-center gap-2">
                <Smartphone className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{c.aparelho ?? "Celular"}</p>
                  <p className="text-xs text-muted-foreground">
                    Ativado em {quando(c.criado_em)}
                    {c.usado_em ? ` · último uso ${quando(c.usado_em)}` : ""}
                  </p>
                </div>
              </div>
              <form onSubmit={onSubmit}>
                <input type="hidden" name="funcionario" value={funcionarioId} />
                <input type="hidden" name="chave" value={c.id} />
                <Botao type="submit" variante="secundario" disabled={pendente}>
                  Desligar
                </Botao>
              </form>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
