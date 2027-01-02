import { ArrowLeft, CalendarClock, FolderOpen, IdCard, KeyRound, MessageCircle, PiggyBank, ScanFace, Smartphone, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AcessoPortal } from "@/components/funcionarios/acesso-portal";
import { BatidaCelular, CelularesComDigital, type CelularComDigital, type ModoCelular } from "@/components/funcionarios/batida-celular";
import { BiometriaFacial } from "@/components/funcionarios/biometria-facial";
import { FotoCadastro } from "@/components/funcionarios/foto-cadastro";
import { BotaoNovoPin, FormEditarFuncionario } from "@/components/funcionarios/forms";
import { FormSalario } from "@/components/funcionarios/form-salario";
import { FormWhatsapp } from "@/components/funcionarios/form-whatsapp";
import { FormJornada } from "@/components/jornada/form-jornada";
import { Aviso } from "@/components/ui/aviso";
import { EsqueletoBloco } from "@/components/ui/esqueleto";
import { exigirPerfil } from "@/lib/auth/dal";
import { diaNoFuso } from "@/lib/batidas";
import { meuPlano } from "@/lib/plano";
import { jornadaVigente, ROTULO_TIPO } from "@/lib/jornada/jornada";
import { formatarMinutos, formatarReais, salarioHora } from "@/lib/jornada/regras";
import { salarioVigente } from "@/lib/jornada/custos";
import { carregarJornadas, carregarRegras, carregarRemuneracoes } from "@/lib/jornada/servidor";

export const metadata: Metadata = { title: "Funcionário" };

const ABAS = [
  { id: "dados", rotulo: "Dados", icone: IdCard },
  { id: "jornada", rotulo: "Jornada", icone: CalendarClock },
  { id: "salario", rotulo: "Salário", icone: Wallet },
  { id: "acesso", rotulo: "Meu ponto e WhatsApp", icone: Smartphone },
  { id: "foto", rotulo: "Foto e LGPD", icone: ScanFace },
  { id: "pin", rotulo: "PIN do tablet", icone: KeyRound },
] as const;
type Aba = (typeof ABAS)[number]["id"];

const caixa = "rounded-xl border border-border bg-card p-5";
const brData = (iso: string) => iso.split("-").reverse().join("/");
const dataHora = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(iso)) : null;

/**
 * Cadastro do funcionário em abas (pelo endereço: ?aba=jornada…). Cada aba carrega só o que mostra:
 * a foto do rosto (dado sensível) só é aberta, e registrada no log de acesso, na aba "Foto e LGPD".
 */
export default async function PaginaFuncionario({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ aba?: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { aba: abaParam } = await searchParams;
  const aba: Aba = ABAS.some((a) => a.id === abaParam) ? (abaParam as Aba) : "dados";
  const { supabase, empresa, usuarioId } = await exigirPerfil(["dono", "admin", "rh"]);

  const { data: f } = await supabase
    .from("funcionarios")
    .select("id, nome, cpf_mascarado, filial_id, cargo, departamento, data_admissao, ativo, consentimento_imagem_em, foto_cadastro_path, biometria_cadastrada, whatsapp_optin_em, batida_celular, batida_celular_modo, filiais(nome)")
    .eq("id", id)
    .eq("empresa_id", empresa.empresa_id)
    .maybeSingle<{
      id: string; nome: string; cpf_mascarado: string; filial_id: string; cargo: string | null; departamento: string | null; data_admissao: string | null;
      ativo: boolean; consentimento_imagem_em: string | null; foto_cadastro_path: string | null; biometria_cadastrada: boolean; whatsapp_optin_em: string | null; batida_celular: boolean; batida_celular_modo: ModoCelular | null; filiais: { nome: string } | null;
    }>();
  if (!f) notFound();
  const hoje = diaNoFuso(new Date());

  return (
    <div className="flex flex-col gap-5">
      <Link href="/painel/funcionarios" className="inline-flex min-h-11 w-fit items-center gap-2 rounded text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Voltar para funcionários
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold tracking-tight">
            {f.nome}
            {!f.ativo && <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">Desligado</span>}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {[f.cargo, f.departamento, f.filiais?.nome].filter(Boolean).join(" · ")}
            {f.data_admissao ? ` · admitido em ${brData(f.data_admissao)}` : ""} · <span className="font-mono">CPF {f.cpf_mascarado}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/painel/batidas/funcionario/${f.id}`} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold hover:bg-muted">
            <FolderOpen className="size-4" aria-hidden="true" /> Batidas do mês
          </Link>
          <Link href={`/painel/banco-horas/${f.id}`} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold hover:bg-muted">
            <PiggyBank className="size-4" aria-hidden="true" /> Banco de horas
          </Link>
        </div>
      </div>

      <nav aria-label="Seções do cadastro" className="-mx-4 overflow-x-auto border-b border-border px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
        <ul className="flex gap-1">
          {ABAS.map(({ id: a, rotulo, icone: Icone }) => (
            <li key={a} className="shrink-0">
              <Link
                href={a === "dados" ? `/painel/funcionarios/${f.id}` : `/painel/funcionarios/${f.id}?aba=${a}`}
                aria-current={aba === a ? "page" : undefined}
                className={`-mb-px flex min-h-11 items-center gap-2 border-b-2 px-3 text-sm font-medium whitespace-nowrap ${
                  aba === a ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:border-border hover:text-foreground"
                }`}
              >
                <Icone className="size-4" aria-hidden="true" /> {rotulo}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {/* key: ao trocar de aba o cabeçalho aparece na hora e só o conteúdo da aba espera os dados. */}
      <Suspense key={aba} fallback={<EsqueletoBloco />}>
        <div className="max-w-3xl">
        {aba === "dados" && <AbaDados supabase={supabase} empresaId={empresa.empresa_id} f={f} />}
        {aba === "jornada" && <AbaJornada supabase={supabase} empresaId={empresa.empresa_id} funcionarioId={f.id} admissao={f.data_admissao} hoje={hoje} />}
        {aba === "salario" && <AbaSalario supabase={supabase} empresaId={empresa.empresa_id} funcionarioId={f.id} hoje={hoje} />}
        {aba === "acesso" && <AbaAcesso supabase={supabase} empresaId={empresa.empresa_id} f={f} />}
        {aba === "foto" && <AbaFoto supabase={supabase} empresaId={empresa.empresa_id} usuarioId={usuarioId} f={f} />}
        {aba === "pin" && (
          <section className={caixa} aria-labelledby="titulo-pin">
            <h2 id="titulo-pin" className="mb-1 font-semibold">PIN do tablet</h2>
            <p className="mb-4 text-sm text-muted-foreground">Esqueceu o PIN? Gere um novo e entregue ao funcionário. O PIN antigo deixa de funcionar na hora.</p>
            <BotaoNovoPin funcionarioId={f.id} nome={f.nome} />
          </section>
        )}
        </div>
      </Suspense>
    </div>
  );
}

type Supa = Awaited<ReturnType<typeof exigirPerfil>>["supabase"];
type Func = { id: string; nome: string; cpf_mascarado: string; filial_id: string; cargo: string | null; departamento: string | null; data_admissao: string | null; ativo: boolean; consentimento_imagem_em: string | null; foto_cadastro_path: string | null; biometria_cadastrada: boolean; whatsapp_optin_em: string | null; batida_celular: boolean; batida_celular_modo: ModoCelular | null };

async function AbaDados({ supabase, empresaId, f }: { supabase: Supa; empresaId: string; f: Func }) {
  const { data: filiais } = await supabase.from("filiais").select("id, nome").eq("empresa_id", empresaId).eq("ativo", true).order("nome");
  return (
    <section className={caixa} aria-label="Dados do funcionário">
      <FormEditarFuncionario filiais={filiais ?? []} funcionario={f} />
    </section>
  );
}

async function AbaJornada({ supabase, empresaId, funcionarioId, admissao, hoje }: { supabase: Supa; empresaId: string; funcionarioId: string; admissao: string | null; hoje: string }) {
  const [jornadas, regras, { data: fechados }] = await Promise.all([
    carregarJornadas(supabase, empresaId, funcionarioId),
    carregarRegras(supabase, empresaId),
    supabase.from("fechamentos_mensais").select("competencia").eq("empresa_id", empresaId).eq("status", "fechado"),
  ]);
  const mesesFechados = (fechados ?? []).map((x) => String(x.competencia).slice(0, 7));
  const vigenteHoje = jornadaVigente(jornadas, hoje);
  // O formulário abre com a última jornada salva (mesmo que comece no futuro), para a alteração não "sumir".
  const ultimaSalva = jornadas.reduce<(typeof jornadas)[number] | null>(
    // Empate (mesmo salvamento gera cópias nas datas agendadas): fica a de data mais cedo, que é a que o usuário escolheu.
    (m, j) => (!m || j.criado_em > m.criado_em || (j.criado_em === m.criado_em && j.vigente_desde < m.vigente_desde) ? j : m),
    null,
  );
  const atual = ultimaSalva ?? vigenteHoje;
  // Sem jornada valendo hoje: a nova já vale desde o início do cálculo (ou da admissão, se for depois),
  // para os dias que já passaram entrarem nas horas do mês e no banco de horas.
  const inicioCalculo = regras.inicio_apuracao ? [regras.inicio_apuracao, admissao].filter((d): d is string => !!d).sort().at(-1)! : null;
  // Mês fechado não aceita jornada nova: pula para o 1º dia do mês seguinte.
  let inicioAberto = inicioCalculo;
  while (inicioAberto && inicioAberto < hoje && mesesFechados.includes(inicioAberto.slice(0, 7))) {
    const [a, m] = inicioAberto.slice(0, 7).split("-").map(Number);
    inicioAberto = `${m === 12 ? a + 1 : a}-${String((m % 12) + 1).padStart(2, "0")}-01`;
  }
  const inicioSugerido = !vigenteHoje && inicioAberto && inicioAberto < hoje ? inicioAberto : hoje;
  // Registro substituído: outro, salvo depois, já vale na mesma data ou antes.
  const substituida = (j: (typeof jornadas)[number]) => jornadas.some((o) => o.criado_em > j.criado_em && o.vigente_desde <= j.vigente_desde);
  return (
    <section className={caixa} aria-labelledby="titulo-jornada">
      <h2 id="titulo-jornada" className="mb-1 font-semibold">Jornada de trabalho</h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Base do cálculo de horas extras, atrasos e banco de horas. Mudar a jornada cria um novo registro a partir de uma data; o histórico é mantido.
      </p>
      {!atual && (
        <p className="mb-4 rounded-lg border border-orange-700/30 bg-orange-50 px-3 py-2 text-sm text-orange-900">
          Sem jornada cadastrada: este funcionário ainda não entra no cálculo de horas. Preencha os horários abaixo e salve.
        </p>
      )}
      {atual && atual.vigente_desde > hoje && (
        <p className="mb-4 rounded-lg bg-muted px-3 py-2 text-sm">
          A última jornada salva começa a valer em <strong>{brData(atual.vigente_desde)}</strong>.{" "}
          {vigenteHoje
            ? `Até lá vale a anterior (${ROTULO_TIPO[vigenteHoje.tipo]} · ${formatarMinutos(vigenteHoje.carga_semanal_min)}/semana).`
            : "Até lá o funcionário fica sem jornada: os dias antes disso não entram nas horas do mês nem no banco de horas."}{" "}
          {inicioSugerido < hoje
            ? `Para calcular desde o início (${brData(inicioSugerido)}), salve com “Vale a partir de” nessa data (já preenchida abaixo).`
            : "Para valer já, mude “Vale a partir de” para hoje e salve."}
        </p>
      )}
      <FormJornada
        funcionarioId={funcionarioId}
        inicial={atual ? { tipo: atual.tipo, dias: atual.dias } : null}
        regras={{ norma_coletiva_8h24: regras.norma_coletiva_8h24, regime_compensatorio_cct: regras.regime_compensatorio_cct }}
        hoje={hoje}
        inicioSugerido={inicioSugerido}
        mesesFechados={mesesFechados}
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
  );
}

async function AbaSalario({ supabase, empresaId, funcionarioId, hoje }: { supabase: Supa; empresaId: string; funcionarioId: string; hoje: string }) {
  const [regras, salarios] = await Promise.all([carregarRegras(supabase, empresaId), carregarRemuneracoes(supabase, empresaId, funcionarioId)]);
  const salarioAtual = salarioVigente(salarios, hoje);
  return (
    <section className={caixa} aria-labelledby="titulo-salario">
      <h2 id="titulo-salario" className="mb-1 font-semibold">Salário</h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Usado só para estimar o custo das horas extras. Só dono, administrador e RH veem este valor.
        {salarioAtual !== null ? (
          <>
            {" "}
            Hoje: <strong className="text-foreground">{formatarReais(salarioAtual)}</strong> · hora{" "}
            <strong className="text-foreground">{formatarReais(salarioHora(salarioAtual, hoje, regras.divisor_convencao))}</strong>.
          </>
        ) : (
          " Sem salário cadastrado: as horas extras dele aparecem sem valor em reais."
        )}
      </p>
      <FormSalario funcionarioId={funcionarioId} hoje={hoje} atual={salarioAtual} />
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
  );
}

async function AbaAcesso({ supabase, empresaId, f }: { supabase: Supa; empresaId: string; f: Func }) {
  const [{ data: whatsappMascarado }, { data: portal }, { data: filial }, { data: regras }, { data: celulares }] = await Promise.all([
    supabase.rpc("whatsapp_funcionario_mascarado", { p_funcionario: f.id }),
    supabase
      .rpc("portal_situacao", { p_funcionario: f.id })
      .maybeSingle<{ tem_conta: boolean; ativo: boolean; ultimo_acesso_em: string | null; convite_expira_em: string | null }>(),
    supabase.from("filiais").select("geo_lat, geo_lng").eq("id", f.filial_id).maybeSingle<{ geo_lat: number | null; geo_lng: number | null }>(),
    supabase.from("regras_empresa").select("batida_celular_modo").eq("empresa_id", empresaId).maybeSingle<{ batida_celular_modo: ModoCelular }>(),
    supabase.from("chaves_acesso").select("id, aparelho, criado_em, usado_em").eq("funcionario_id", f.id).is("desligada_em", null).order("criado_em").returns<CelularComDigital[]>(),
  ]);
  return (
    <div className="flex flex-col gap-5">
      <section className={caixa} aria-labelledby="titulo-portal">
        <h2 id="titulo-portal" className="mb-1 font-semibold">Acesso ao Meu ponto</h2>
        <p className="mb-4 text-sm text-muted-foreground">
          Pelo celular, o funcionário vê as próprias batidas, os comprovantes, o banco de horas e as próximas folgas, e pede correção de batida. Ele entra com o CPF e uma senha que ele mesmo cria pelo link.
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
          <p className="text-sm">Funcionário desligado não acessa o portal.</p>
        )}
      </section>
      {f.ativo && (
        <section className={caixa} aria-labelledby="titulo-celular">
          <h2 id="titulo-celular" className="mb-1 flex items-center gap-2 font-semibold">
            <Smartphone className="size-4 text-primary" aria-hidden="true" /> Batida pelo celular
          </h2>
          <p className="mb-4 text-sm text-muted-foreground">
            A batida pede a digital do celular (ou senha e selfie) e grava onde foi feita, só naquele momento. Quem trabalha na loja confere a área da filial (fora dela a batida vale e fica marcada para conferir); quem trabalha externo só registra o local. O padrão é a regra da empresa, em Filiais.
          </p>
          <BatidaCelular
            funcionarioId={f.id}
            liberada={f.batida_celular}
            modo={f.batida_celular_modo}
            modoEmpresa={regras?.batida_celular_modo ?? "area"}
            temAcesso={!!portal?.tem_conta && (portal?.ativo ?? true)}
            temArea={filial?.geo_lat != null && filial?.geo_lng != null}
          />
          {(f.batida_celular || (celulares ?? []).length > 0) && (
            <div className="mt-4 border-t border-border pt-4">
              <CelularesComDigital funcionarioId={f.id} celulares={celulares ?? []} />
            </div>
          )}
        </section>
      )}
      <section className={caixa} aria-labelledby="titulo-whatsapp">
        <h2 id="titulo-whatsapp" className="mb-1 flex items-center gap-2 font-semibold">
          <MessageCircle className="size-4 text-primary" aria-hidden="true" /> WhatsApp
        </h2>
        <p className="mb-4 text-sm text-muted-foreground">Só recebe mensagens quem autorizou. O número fica protegido e aparece mascarado.</p>
        <FormWhatsapp
          funcionarioId={f.id}
          mascarado={(whatsappMascarado as string | null) ?? null}
          desde={f.whatsapp_optin_em ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(f.whatsapp_optin_em)) : null}
        />
      </section>
    </div>
  );
}

async function AbaFoto({ supabase, empresaId, usuarioId, f }: { supabase: Supa; empresaId: string; usuarioId: string; f: Func }) {
  const plano = await meuPlano(empresaId);
  const { data: historico } = await supabase.from("consentimentos").select("forma, criado_em").eq("funcionario_id", f.id).order("criado_em", { ascending: false }).limit(10);
  // Foto de cadastro: link temporário + registro de acesso (LGPD).
  let fotoUrl: string | null = null;
  if (f.foto_cadastro_path) {
    const { data } = await supabase.storage.from("fotos-cadastro").createSignedUrl(f.foto_cadastro_path, 300);
    fotoUrl = data?.signedUrl ?? null;
    if (fotoUrl) {
      await supabase.from("log_acesso_dados").insert({
        empresa_id: empresaId,
        usuario_id: usuarioId,
        entidade: "funcionarios.foto_cadastro",
        entidade_id: f.id,
        motivo: "Cadastro do funcionário no painel",
      });
    }
  }
  return (
    <section className={caixa} aria-labelledby="titulo-foto">
      <h2 id="titulo-foto" className="mb-1 font-semibold">Foto de cadastro e consentimento (LGPD)</h2>
      <p className="mb-4 text-sm text-muted-foreground">A foto do rosto é dado sensível: só é cadastrada com o termo assinado pelo funcionário. Cada vez que esta aba é aberta, o acesso fica registrado.</p>
      <FotoCadastro funcionarioId={f.id} nome={f.nome} consentimentoEm={f.consentimento_imagem_em} fotoUrl={fotoUrl} historico={historico ?? []} />
      <div className="mt-6 border-t border-border pt-5">
        <h3 className="mb-1 flex items-center gap-2 font-semibold">
          <ScanFace className="size-5 text-muted-foreground" aria-hidden="true" /> Biometria facial
        </h3>
        <p className="mb-3 text-sm text-muted-foreground">
          Guarda só uma assinatura numérica do rosto, cifrada, que nunca sai do servidor. Ela é apagada se o termo for revogado ou o funcionário for desligado.
        </p>
        {plano && !plano.biometria ? (
          <Aviso tipo="info">
            A biometria facial não faz parte do plano da empresa: o tablet tira só a selfie, sem conferir o rosto. Para contratar, fale com a Evolution Automation.
            {f.biometria_cadastrada && " O cadastro feito antes continua guardado e volta a valer se o módulo for liberado."}
          </Aviso>
        ) : (
          <BiometriaFacial funcionarioId={f.id} consentimento={!!f.consentimento_imagem_em} cadastrada={f.biometria_cadastrada} ativo={f.ativo} />
        )}
      </div>
    </section>
  );
}
