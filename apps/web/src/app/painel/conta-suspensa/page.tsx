import { CircleX, FileCheck2, Landmark, PauseCircle, Tablet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { exigirPainel, type PerfilUsuario } from "@/lib/auth/dal";

export const metadata: Metadata = { title: "Situação da conta" };

/** "2027-03-04" -> "04/03/2027" */
const dataBr = (iso: string) => iso.split("-").reverse().join("/");

const VEEM_DOCUMENTOS: PerfilUsuario[] = ["dono", "admin", "rh", "contador"];

/** Aviso de conta suspensa ou cancelada pela Evolution Automation (o que para e o que continua disponível). */
export default async function PaginaContaSuspensa() {
  const { empresa } = await exigirPainel({ permitirSuspensa: true });
  if (empresa.status === "ativa") redirect("/painel");
  const documentos = VEEM_DOCUMENTOS.includes(empresa.perfil);
  const cancelada = empresa.status === "cancelada";
  const Icone = cancelada ? CircleX : PauseCircle;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5">
      <div className="flex items-center gap-3">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-800">
          <Icone className="size-6" aria-hidden="true" />
        </span>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{cancelada ? "Conta cancelada" : "Conta suspensa"}</h1>
          <p className="text-muted-foreground">{empresa.nome_exibicao}</p>
        </div>
      </div>

      <div role="status" className="rounded-xl border border-destructive/30 bg-red-50 px-5 py-4 text-red-900">
        {cancelada ? (
          <>
            <p className="font-semibold">O contrato do Ponto.IA desta empresa foi encerrado.</p>
            <p className="mt-1">
              {empresa.consulta_ate
                ? `Você pode consultar e baixar os arquivos até ${dataBr(empresa.consulta_ate)}. Depois dessa data o acesso fecha.`
                : "O acesso para consulta é temporário."}{" "}
              Para voltar a usar, fale com a equipe da Evolution Automation.
            </p>
          </>
        ) : (
          <>
            <p className="font-semibold">O uso do Ponto.IA está suspenso para esta empresa.</p>
            <p className="mt-1">Para regularizar e voltar a usar, fale com a equipe da Evolution Automation.</p>
          </>
        )}
      </div>

      <section aria-labelledby="t-situacao" className="rounded-xl border border-border bg-card p-5">
        <h2 id="t-situacao" className="text-lg font-semibold">
          {cancelada ? "O que continua disponível" : "O que muda enquanto a conta está suspensa"}
        </h2>
        <ul className="mt-3 flex flex-col gap-3">
          <li className="flex gap-3">
            <Tablet className="mt-0.5 size-5 shrink-0 text-red-800" aria-hidden="true" />
            <span>Os tablets param de registrar o ponto.</span>
          </li>
          <li className="flex gap-3">
            <FileCheck2 className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
            <span>
              Os fechamentos já feitos continuam disponíveis para baixar
              {documentos && (
                <>
                  {" "}
                  em{" "}
                  <Link href="/painel/fechamento" className="font-semibold text-primary underline underline-offset-2">
                    Fechamento
                  </Link>
                </>
              )}
              .
            </span>
          </li>
          <li className="flex gap-3">
            <Landmark className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
            <span>
              Os arquivos da fiscalização (AFD e AEJ) continuam liberados, porque a empresa é obrigada a tê-los
              {documentos && (
                <>
                  {" "}
                  — veja em{" "}
                  <Link href="/painel/fiscalizacao" className="font-semibold text-primary underline underline-offset-2">
                    Fiscalização
                  </Link>
                </>
              )}
              .
            </span>
          </li>
        </ul>
        <p className="mt-4 text-sm text-muted-foreground">
          {cancelada
            ? "Baixe agora os fechamentos e os arquivos da fiscalização. Os registros de ponto ficam guardados pelo prazo legal de 5 anos."
            : "Nenhuma batida ou cadastro é apagado. Ao reativar a conta, tudo volta como estava."}
        </p>
      </section>
    </div>
  );
}
