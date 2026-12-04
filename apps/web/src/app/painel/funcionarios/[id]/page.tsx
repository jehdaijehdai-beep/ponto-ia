import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AcessoPortal } from "@/components/funcionarios/acesso-portal";
import { FotoCadastro } from "@/components/funcionarios/foto-cadastro";
import { BotaoNovoPin, FormEditarFuncionario } from "@/components/funcionarios/forms";
import { FormSalario } from "@/components/funcionarios/form-salario";
import { FormWhatsapp } from "@/components/funcionarios/form-whatsapp";
import { FormJornada } from "@/components/jornada/form-jornada";
import { exigirPerfil } from "@/lib/auth/dal";
import { diaNoFuso } from "@/lib/batidas";
import { jornadaVigente, ROTULO_TIPO } from "@/lib/jornada/jornada";
import { formatarMinutos, formatarReais, salarioHora } from "@/lib/jornada/regras";
import { salarioVigente } from "@/lib/jornada/custos";
import { carregarJornadas, carregarRegras, carregarRemuneracoes } from "@/lib/jornada/servidor";

export const metadata: Metadata = { title: "Editar funcionário" };

export default async function PaginaEditarFuncionario({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, empresa, usuarioId } = await exigirPerfil(["dono", "admin", "rh"]);

  const [{ data: f }, { data: filiais }] = await Promise.all([
    supabase
      .from("funcionarios")
      .select("id, nome, cpf_mascarado, filial_id, cargo, departamento, data_admissao, ativo, consentimento_imagem_em, foto_cadastro_path, whatsapp_optin_em")
      .eq("id", id)
      .eq("empresa_id", empresa.empresa_id)
      .maybeSingle(),
    supabase.from("filiais").select("id, nome").eq("empresa_id", empresa.empresa_id).eq("ativo", true).order("nome"),
  ]);
  if (!f) notFound();

  const hoje = diaNoFuso(new Date());
  const [jornadas, regras, salarios] = await Promise.all([
    carregarJornadas(supabase, empresa.empresa_id, f.id),
    carregarRegras(supabase, empresa.empresa_id),
    carregarRemuneracoes(supabase, empresa.empresa_id, f.id),
  ]);
  const salarioAtual = salarioVigente(salarios, hoje);
  const [{ data: whatsappMascarado }, { data: portal }] = await Promise.all([
    supabase.rpc("whatsapp_funcionario_mascarado", { p_funcionario: f.id }),
    supabase
      .rpc("portal_situacao", { p_funcionario: f.id })
      .maybeSingle<{ tem_conta: boolean; ativo: boolean; ultimo_acesso_em: string | null; convite_expira_em: string | null }>(),
  ]);
  const dataHora = (iso: string | null) =>
    iso ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(iso)) : null;
  const vigenteHoje = jornadaVigente(jornadas, hoje);
  // O formulário abre com a última jornada salva (mesmo que comece no futuro), para a alteração não "sumir".
  const ultimaSalva = jornadas.reduce<(typeof jornadas)[number] | null>(
    // Empate (mesmo salvamento gera cópias nas datas agendadas): fica a de data mais cedo, que é a que o usuário escolheu.
    (m, j) => (!m || j.criado_em > m.criado_em || (j.criado_em === m.criado_em && j.vigente_desde < m.vigente_desde) ? j : m),
    null,
  );
  const atual = ultimaSalva ?? vigenteHoje;
  // Registro substituído: outro, salvo depois, já vale na mesma data ou antes.
  const substituida = (j: (typeof jornadas)[number]) => jornadas.some((o) => o.criado_em > j.criado_em && o.vigente_desde <= j.vigente_desde);
  const brData = (iso: string) => iso.split("-").reverse().join("/");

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
    <div className="max-w-2xl">
      <Link href="/painel/funcionarios" className="mb-4 inline-flex min-h-11 items-center gap-2 rounded text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Voltar para funcionários
      </Link>
      <h1 className="text-2xl font-bold tracking-tight">{f.nome}</h1>
      <p className="mt-1 mb-6 font-mono text-sm text-muted-foreground">CPF {f.cpf_mascarado}</p>
      <div className="flex flex-col gap-6">
        <section className="rounded-xl border border-border bg-card p-5">
          <FormEditarFuncionario filiais={filiais ?? []} funcionario={f} />
        </section>
        <section className="rounded-xl border border-border bg-card p-5" aria-labelledby="titulo-jornada">
          <h2 id="titulo-jornada" className="mb-1 font-semibold">Jornada de trabalho</h2>
          <p className="mb-4 text-sm text-muted-foreground">
            Base do cálculo de horas extras, atrasos e banco de horas. Mudar a jornada cria um novo registro a partir de uma data; o histórico é mantido.
          </p>
          {atual && atual.vigente_desde > hoje && (
            <p className="mb-4 rounded-lg bg-muted px-3 py-2 text-sm">
              A última jornada salva começa a valer em <strong>{brData(atual.vigente_desde)}</strong>.{" "}
              {vigenteHoje
                ? `Até lá vale a anterior (${ROTULO_TIPO[vigenteHoje.tipo]} · ${formatarMinutos(vigenteHoje.carga_semanal_min)}/semana).`
                : "Até lá o funcionário fica sem jornada cadastrada."}{" "}
              Para valer já, mude “Vale a partir de” para hoje e salve.
            </p>
          )}
          <FormJornada
            funcionarioId={f.id}
            inicial={atual ? { tipo: atual.tipo, dias: atual.dias } : null}
            regras={{ norma_coletiva_8h24: regras.norma_coletiva_8h24, regime_compensatorio_cct: regras.regime_compensatorio_cct }}
            hoje={hoje}
          />
          {jornadas.length > 0 && (
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer font-medium text-muted-foreground">Histórico de jornadas ({jornadas.length})</summary>
              <ul className="mt-2 space-y-1">
                {jornadas.map((j) => (
                  <li key={j.id} className={substituida(j) ? "text-muted-foreground/70 line-through" : "text-muted-foreground"}>
                    A partir de <strong className="text-foreground">{brData(j.vigente_desde)}</strong> — {ROTULO_TIPO[j.tipo]} · {formatarMinutos(j.carga_semanal_min)}/semana
                    {substituida(j) && <span className="no-underline"> (substituída)</span>}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
        <section className="rounded-xl border border-border bg-card p-5" aria-labelledby="titulo-salario">
          <h2 id="titulo-salario" className="mb-1 font-semibold">Salário</h2>
          <p className="mb-4 text-sm text-muted-foreground">
            Usado só para estimar o custo das horas extras. Só dono, administrador e RH veem este valor.
            {salarioAtual !== null && (
              <>
                {" "}
                Hoje: <strong className="text-foreground">{formatarReais(salarioAtual)}</strong> · hora{" "}
                <strong className="text-foreground">{formatarReais(salarioHora(salarioAtual, hoje, regras.divisor_convencao))}</strong>.
              </>
            )}
          </p>
          <FormSalario funcionarioId={f.id} hoje={hoje} atual={salarioAtual} />
          {salarios.length > 0 && (
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer font-medium text-muted-foreground">Histórico de salários ({salarios.length})</summary>
              <ul className="mt-2 space-y-1">
                {salarios.map((s) => (
                  <li key={s.criado_em} className="text-muted-foreground">
                    A partir de <strong className="text-foreground">{brData(s.vigente_desde)}</strong> — {formatarReais(s.salario_mensal)}
                    {s.observacao ? ` · ${s.observacao}` : ""}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
        <section className="rounded-xl border border-border bg-card p-5" aria-labelledby="titulo-whatsapp">
          <h2 id="titulo-whatsapp" className="mb-1 font-semibold">WhatsApp</h2>
          <p className="mb-4 text-sm text-muted-foreground">Só recebe mensagens quem autorizou. O número fica protegido e aparece mascarado.</p>
          <FormWhatsapp
            funcionarioId={f.id}
            mascarado={(whatsappMascarado as string | null) ?? null}
            desde={f.whatsapp_optin_em ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(f.whatsapp_optin_em)) : null}
          />
        </section>
        <section className="rounded-xl border border-border bg-card p-5" aria-labelledby="titulo-portal">
          <h2 id="titulo-portal" className="mb-1 font-semibold">Acesso ao Meu ponto</h2>
          <p className="mb-4 text-sm text-muted-foreground">
            Pelo celular, o funcionário vê as próprias batidas, os comprovantes, o banco de horas e as próximas folgas. Ele entra com o CPF e uma senha que ele mesmo cria pelo link.
          </p>
          {f.ativo ? (
            <AcessoPortal
              funcionarioId={f.id}
              temWhatsapp={!!whatsappMascarado && !!f.whatsapp_optin_em}
              situacao={{
                temConta: !!portal?.tem_conta,
                ativo: portal?.ativo ?? true,
                ultimoAcesso: dataHora(portal?.ultimo_acesso_em ?? null),
                linkValidoAte: dataHora(portal?.convite_expira_em ?? null),
              }}
            />
          ) : (
            <p className="text-sm">Funcionário inativo não acessa o portal.</p>
          )}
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
