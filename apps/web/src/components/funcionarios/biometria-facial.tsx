"use client";

import { ScanFace, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { removerBiometria, salvarBiometria, testarBiometria } from "@/app/painel/funcionarios/actions";
import { CameraFacial, type ResultadoFacial } from "@/components/facial/camera-facial";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";

type Modo = "parado" | "cadastrar" | "testar";
type Mensagem = { tipo: "erro" | "sucesso" | "alerta"; texto: string } | null;

/**
 * Cadastro da biometria facial pelo RH, com o funcionário na frente da câmera.
 * Guarda só o vetor do rosto (cifrado no banco). Exige o termo assinado.
 */
export function BiometriaFacial({ funcionarioId, consentimento, cadastrada, ativo }: { funcionarioId: string; consentimento: boolean; cadastrada: boolean; ativo: boolean }) {
  const [modo, setModo] = useState<Modo>("parado");
  const [msg, setMsg] = useState<Mensagem>(null);
  const [ocupado, iniciar] = useTransition();

  if (!ativo) return <p className="text-sm text-muted-foreground">Funcionário desligado: sem biometria.</p>;
  if (!consentimento)
    return <Aviso tipo="info">Registre o termo de consentimento (acima) antes de cadastrar a biometria facial. Quem não autorizar continua usando PIN ou nome com foto.</Aviso>;

  const aoLer = (r: ResultadoFacial) => {
    const atual = modo;
    setModo("parado");
    if (!r.vetor) return setMsg({ tipo: "erro", texto: "Não encontramos o rosto. Use um lugar bem iluminado, sem óculos escuros ou boné, e tente de novo." });
    const vetor = r.vetor;
    iniciar(async () => {
      if (atual === "cadastrar") {
        const res = await salvarBiometria(funcionarioId, vetor);
        setMsg(res.erro ? { tipo: "erro", texto: res.erro } : { tipo: "sucesso", texto: "Biometria facial cadastrada. Faça um teste para conferir." });
      } else {
        const res = await testarBiometria(funcionarioId, vetor);
        if (res.erro) return setMsg({ tipo: "erro", texto: res.erro });
        const pct = Math.round((res.similaridade ?? 0) * 100);
        const vida = r.vivo ? "Piscada percebida (prova de vida ok)." : "A piscada não foi percebida: no tablet, isso vai para conferência.";
        setMsg(
          res.confere
            ? { tipo: r.vivo ? "sucesso" : "alerta", texto: `Confere: semelhança de ${pct}%. ${vida}` }
            : { tipo: "erro", texto: `Não conferiu: semelhança de ${pct}% (precisa de 60% ou mais). Cadastre de novo com melhor luz.` },
        );
      }
    });
  };

  return (
    <div className="flex flex-col gap-4">
      {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
      {modo !== "parado" ? (
        <div className="flex flex-col items-center gap-3">
          <CameraFacial modo={modo === "cadastrar" ? "cadastrar" : "verificar"} onConcluir={aoLer} onFalha={(m) => (setModo("parado"), setMsg({ tipo: "erro", texto: m }))} />
          <Botao type="button" variante="secundario" onClick={() => setModo("parado")}>
            Cancelar
          </Botao>
        </div>
      ) : (
        <>
          <p className="text-sm">
            Situação: <strong>{cadastrada ? "cadastrada" : "não cadastrada"}</strong>.{" "}
            <span className="text-muted-foreground">
              {cadastrada
                ? "No tablet, depois do PIN ou do nome, a câmera confere o rosto e pede uma piscada."
                : "Com o funcionário na frente da câmera, em lugar bem iluminado."}
            </span>
          </p>
          <div className="flex flex-wrap gap-2">
            <Botao type="button" onClick={() => (setMsg(null), setModo("cadastrar"))} carregando={ocupado}>
              <ScanFace className="size-4" aria-hidden="true" /> {cadastrada ? "Cadastrar de novo" : "Cadastrar rosto"}
            </Botao>
            {cadastrada && (
              <>
                <Botao type="button" variante="secundario" onClick={() => (setMsg(null), setModo("testar"))} disabled={ocupado}>
                  Testar
                </Botao>
                <Botao
                  type="button"
                  variante="secundario"
                  disabled={ocupado}
                  onClick={() =>
                    iniciar(async () => {
                      const r = await removerBiometria(funcionarioId);
                      setMsg(r.erro ? { tipo: "erro", texto: r.erro } : { tipo: "sucesso", texto: "Biometria facial removida." });
                    })
                  }
                >
                  <Trash2 className="size-4" aria-hidden="true" /> Remover
                </Botao>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
