"use client";

import { definirBatidaCelular, type EstadoBatidaCelular } from "@/app/painel/funcionarios/portal-actions";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { useAcaoFormulario } from "@/components/ui/use-acao-formulario";

/** Cartão "Batida pelo celular" no cadastro do funcionário. */
export function BatidaCelular({ funcionarioId, liberada, temAcesso, temArea }: { funcionarioId: string; liberada: boolean; temAcesso: boolean; temArea: boolean }) {
  const { estado, onSubmit, pendente } = useAcaoFormulario<EstadoBatidaCelular>(definirBatidaCelular, {});
  return (
    <div className="flex flex-col gap-3">
      {estado.erro && <Aviso tipo="erro">{estado.erro}</Aviso>}
      {estado.sucesso && <Aviso tipo="sucesso">{estado.sucesso}</Aviso>}
      <p className="text-sm">
        {liberada ? <strong>Liberada.</strong> : <strong>Desligada.</strong>}{" "}
        {liberada ? "O funcionário pode bater o ponto pelo próprio celular, com senha e selfie." : "O funcionário bate o ponto só no tablet."}
      </p>
      {!temAcesso && !liberada && <Aviso tipo="info">Para usar, o funcionário precisa ter acesso ao Meu ponto (veja acima).</Aviso>}
      {!temArea && <Aviso tipo="alerta">A filial dele ainda não tem a área do local de trabalho. Marque em Filiais para o sistema conferir onde a batida foi feita.</Aviso>}
      <form onSubmit={onSubmit}>
        <input type="hidden" name="funcionario" value={funcionarioId} />
        <input type="hidden" name="liberada" value={liberada ? "nao" : "sim"} />
        <Botao type="submit" carregando={pendente} variante={liberada ? "secundario" : "primario"}>{liberada ? "Desligar batida pelo celular" : "Liberar batida pelo celular"}</Botao>
      </form>
    </div>
  );
}
