import { Clock, MailCheck, Pencil, UserX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FormConvite } from "@/components/equipe/form-convite";
import { Aviso } from "@/components/ui/aviso";
import { exigirPerfil, PODE_GERENCIAR } from "@/lib/auth/dal";
import { DESCRICAO_PERFIL } from "@/lib/perfis";
import { reenviarConvite } from "./actions";
import { carregarEquipe } from "./dados";

export const metadata: Metadata = { title: "Equipe" };

const formatoData = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

export default async function PaginaEquipe() {
  const { supabase, empresa, usuarioId } = await exigirPerfil(PODE_GERENCIAR);
  const { membros, filiais, erro } = await carregarEquipe(supabase, empresa.empresa_id);
  const nomeFilial = new Map(filiais.map((f) => [f.id, f.nome]));

  return (
    <div className="grid gap-8 [&>*]:min-w-0 lg:grid-cols-[minmax(0,1fr)_380px]">
      <section aria-labelledby="titulo-equipe" className="flex flex-col gap-4">
        <div>
          <h1 id="titulo-equipe" className="text-2xl font-bold tracking-tight">
            Equipe
          </h1>
          <p className="mt-1 text-muted-foreground">Quem acessa o painel da {empresa.nome_exibicao}.</p>
        </div>
        {erro && <Aviso tipo="erro">Não foi possível carregar a equipe.</Aviso>}

        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {membros.map((m) => {
            const eu = m.usuario_id === usuarioId;
            const filiaisTexto =
              m.perfil === "dono" || m.perfil === "admin" || !m.filiais_permitidas
                ? "Todas as filiais"
                : m.filiais_permitidas.map((id) => nomeFilial.get(id) ?? "Filial inativa").join(", ");
            return (
              <li key={m.usuario_id} className={`flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:gap-4 sm:px-5 ${m.ativo ? "" : "opacity-60"}`}>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-semibold break-words">
                    {m.nome || m.email}
                    {eu && <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold">Você</span>}
                    <span className="rounded-full border border-border px-2 py-0.5 text-xs font-semibold">
                      {DESCRICAO_PERFIL[m.perfil].rotulo}
                    </span>
                    {!m.ativo && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-semibold">
                        <UserX className="size-3" aria-hidden="true" /> Desativado
                      </span>
                    )}
                    {m.ativo && m.convite_pendente && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2 py-0.5 text-xs font-semibold text-orange-900">
                        <Clock className="size-3" aria-hidden="true" /> Convite pendente
                      </span>
                    )}
                  </p>
                  <p className="text-sm break-all text-muted-foreground">{m.email}</p>
                  <p className="text-sm text-muted-foreground">
                    {filiaisTexto}
                    {m.ultimo_acesso_em && ` · último acesso ${formatoData.format(new Date(m.ultimo_acesso_em))}`}
                  </p>
                </div>
                {!eu && (
                  <div className="flex gap-2 [&>*]:flex-1 sm:[&>*]:flex-none">
                    {m.ativo && m.convite_pendente && (
                      <form action={reenviarConvite}>
                        <input type="hidden" name="usuarioId" value={m.usuario_id} />
                        <button
                          type="submit"
                          className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted"
                        >
                          <MailCheck className="size-4" aria-hidden="true" /> Reenviar
                        </button>
                      </form>
                    )}
                    <Link
                      href={`/painel/equipe/${m.usuario_id}`}
                      className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted"
                    >
                      <Pencil className="size-4" aria-hidden="true" /> Editar
                    </Link>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <aside aria-labelledby="titulo-convite" className="h-fit rounded-xl border border-border bg-card p-5">
        <h2 id="titulo-convite" className="mb-4 text-lg font-semibold">
          Convidar pessoa
        </h2>
        <FormConvite meuPerfil={empresa.perfil} filiais={filiais} />
      </aside>
    </div>
  );
}
