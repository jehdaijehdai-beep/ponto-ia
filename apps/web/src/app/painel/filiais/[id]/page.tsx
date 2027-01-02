import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormAreaFilial } from "@/components/filiais/form-area";
import { FormFilial } from "@/components/filiais/form-filial";
import { FormHorarioFilial } from "@/components/filiais/form-horario";
import { exigirPerfil, PODE_GERENCIAR } from "@/lib/auth/dal";
import type { Endereco } from "@/lib/filiais";
import type { HorarioFuncionamento } from "@/lib/jornada/calendario";

export const metadata: Metadata = { title: "Editar filial" };

export default async function PaginaEditarFilial({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, empresa } = await exigirPerfil(PODE_GERENCIAR);

  const [{ data: f }, { count }] = await Promise.all([
    supabase.from("filiais").select("id, nome, cnpj, fuso, endereco, ativo, horario_funcionamento, geo_lat, geo_lng, raio_m").eq("id", id).eq("empresa_id", empresa.empresa_id).maybeSingle(),
    supabase.from("funcionarios").select("id", { count: "exact", head: true }).eq("filial_id", id).eq("ativo", true),
  ]);
  if (!f) notFound();

  return (
    <div className="max-w-xl">
      <Link href="/painel/filiais" className="mb-4 inline-flex min-h-11 items-center gap-2 rounded text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Voltar para filiais
      </Link>
      <h1 className="mb-6 text-2xl font-bold tracking-tight">{f.nome}</h1>
      <div className="rounded-xl border border-border bg-card p-5">
        <FormFilial filial={{ ...f, endereco: f.endereco as Endereco }} funcionariosAtivos={count ?? 0} />
      </div>
      <section aria-labelledby="t-horario" className="mt-6 rounded-xl border border-border bg-card p-5">
        <h2 id="t-horario" className="text-lg font-semibold">
          Horário de funcionamento
        </h2>
        <p className="mb-4 text-sm text-muted-foreground">Batidas fora deste horário aparecem como alerta na pasta do funcionário.</p>
        <FormHorarioFilial filialId={f.id} inicial={f.horario_funcionamento as HorarioFuncionamento} />
      </section>
      <section aria-labelledby="t-area" className="mt-6 rounded-xl border border-border bg-card p-5">
        <h2 id="t-area" className="text-lg font-semibold">
          Área do local de trabalho
        </h2>
        <p className="mb-4 text-sm text-muted-foreground">
          Usada na batida pelo celular: o sistema confere se o funcionário estava dentro desta área. Fora dela a batida vale do mesmo jeito e fica marcada para conferir.
        </p>
        <FormAreaFilial filialId={f.id} latitude={f.geo_lat == null ? null : Number(f.geo_lat)} longitude={f.geo_lng == null ? null : Number(f.geo_lng)} raio={f.raio_m} />
      </section>
    </div>
  );
}
