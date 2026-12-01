import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FotoCadastro } from "@/components/funcionarios/foto-cadastro";
import { BotaoNovoPin, FormEditarFuncionario } from "@/components/funcionarios/forms";
import { exigirPerfil } from "@/lib/auth/dal";

export const metadata: Metadata = { title: "Editar funcionário" };

export default async function PaginaEditarFuncionario({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, empresa, usuarioId } = await exigirPerfil(["dono", "admin", "rh"]);

  const [{ data: f }, { data: filiais }] = await Promise.all([
    supabase
      .from("funcionarios")
      .select("id, nome, cpf_mascarado, filial_id, cargo, departamento, data_admissao, ativo, consentimento_imagem_em, foto_cadastro_path")
      .eq("id", id)
      .eq("empresa_id", empresa.empresa_id)
      .maybeSingle(),
    supabase.from("filiais").select("id, nome").eq("empresa_id", empresa.empresa_id).eq("ativo", true).order("nome"),
  ]);
  if (!f) notFound();

  const { data: historico } = await supabase
    .from("consentimentos")
    .select("forma, criado_em")
    .eq("funcionario_id", f.id)
    .order("criado_em", { ascending: false })
    .limit(10);

  // Foto de cadastro: link temporário + registro de acesso (LGPD).
  let fotoUrl: string | null = null;
  if (f.foto_cadastro_path) {
    const { data } = await supabase.storage.from("fotos-cadastro").createSignedUrl(f.foto_cadastro_path, 300);
    fotoUrl = data?.signedUrl ?? null;
    if (fotoUrl) {
      await supabase.from("log_acesso_dados").insert({
        empresa_id: empresa.empresa_id,
        usuario_id: usuarioId,
        entidade: "funcionarios.foto_cadastro",
        entidade_id: f.id,
        motivo: "Cadastro do funcionário no painel",
      });
    }
  }

  return (
    <div className="max-w-xl">
      <Link href="/painel/funcionarios" className="mb-4 inline-flex min-h-11 items-center gap-2 rounded text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Voltar para funcionários
      </Link>
      <h1 className="text-2xl font-bold tracking-tight">{f.nome}</h1>
      <p className="mt-1 mb-6 font-mono text-sm text-muted-foreground">CPF {f.cpf_mascarado}</p>
      <div className="flex flex-col gap-6">
        <section className="rounded-xl border border-border bg-card p-5">
          <FormEditarFuncionario filiais={filiais ?? []} funcionario={f} />
        </section>
        <section className="rounded-xl border border-border bg-card p-5" aria-labelledby="titulo-foto">
          <h2 id="titulo-foto" className="mb-1 font-semibold">Foto de cadastro e consentimento (LGPD)</h2>
          <p className="mb-4 text-sm text-muted-foreground">A foto do rosto é dado sensível: só é cadastrada com o termo assinado pelo funcionário.</p>
          <FotoCadastro
            funcionarioId={f.id}
            nome={f.nome}
            consentimentoEm={f.consentimento_imagem_em}
            fotoUrl={fotoUrl}
            historico={historico ?? []}
          />
        </section>
        <section className="rounded-xl border border-border bg-card p-5" aria-labelledby="titulo-pin">
          <h2 id="titulo-pin" className="mb-1 font-semibold">PIN do tablet</h2>
          <p className="mb-4 text-sm text-muted-foreground">Esqueceu o PIN? Gere um novo e entregue ao funcionário.</p>
          <BotaoNovoPin funcionarioId={f.id} nome={f.nome} />
        </section>
      </div>
    </div>
  );
}
