import { Archive, ArrowLeft, History, Layers, MessageCircle, ShieldCheck, ShieldOff, UserPlus, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AcoesSituacao, FormConvidarDono, FormExcluirCliente } from "@/components/evolution/acoes-cliente";
import { BotaoAtivarWhatsapp, FormPlanoCliente } from "@/components/evolution/planos";
import { EVO, formatarCnpj, formatarData, formatarQuando, MensagemEvo, SeloSituacao } from "@/components/evolution/ui";
import { exigirEvolution } from "@/lib/auth/dal";
import { diaNoFuso } from "@/lib/batidas";
import { resumoPlano } from "@/lib/evolution/planos";
import { nomeCliente, type ClienteFicha, type PlanoCatalogo } from "@/lib/evolution/tipos";

export const metadata: Metadata = { title: "Cliente" };

const ROTULO_PERFIL: Record<string, string> = { dono: "Dono", admin: "Administrador", rh: "RH", gestor: "Gestor", contador: "Contador" };
const ROTULO_ACAO: Record<string, string> = { cadastro: "Cadastro", liberar: "Liberado", suspender: "Suspenso", reativar: "Reativado", teste: "Teste alterado", plano: "Plano alterado", cancelar: "Cancelado" };
const ROTULO_WHATSAPP = { desconectado: "criado, aguardando o cliente ler o QR Code", conectando: "conectando", conectado: "conectado" } as const;

export default async function PaginaCliente({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ criado?: string; convite?: string }> }) {
  const { supabase } = await exigirEvolution();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const sp = await searchParams;
  const [{ data }, { data: dadosPlanos }] = await Promise.all([supabase.rpc("evolution_cliente", { p_empresa: id }), supabase.rpc("evolution_planos")]);
  if (!data) notFound();
  const c = data as ClienteFicha;
  const planos = (dadosPlanos ?? []) as PlanoCatalogo[];
  const r = c.recursos;
  const limite = (n: number | null, usado: number) => (n === null ? `${usado} (sem limite)` : `${usado} de ${n}`);
  const temDono = c.usuarios.some((u) => u.perfil === "dono" && u.ativo);

  const uso = [
    { rotulo: "Funcionários ativos", valor: limite(r.limite_funcionarios, c.uso.funcionarios) },
    { rotulo: "Filiais", valor: limite(r.limite_filiais, c.uso.filiais) },
    { rotulo: "Tablets", valor: limite(r.limite_tablets, c.uso.tablets) },
    { rotulo: "Batidas em 30 dias", valor: c.uso.batidas_30d },
  ];

  return (
    <div className="flex flex-col gap-5">
      <Link href="/evolution/clientes" className={`inline-flex min-h-11 w-fit items-center gap-2 text-sm ${EVO.suave} hover:text-[#e8eee9]`}>
        <ArrowLeft className="size-4" aria-hidden="true" /> Clientes
      </Link>

      {/* Mensagens fixas: o texto nunca vem da URL, só a escolha de qual mostrar. */}
      {sp.criado === "1" && <MensagemEvo tipo="sucesso">Cliente cadastrado e convite enviado ao dono.</MensagemEvo>}
      {sp.convite === "falhou" && <MensagemEvo tipo="erro">Cliente cadastrado, mas o e-mail de convite do dono não saiu (limite de e-mails). Abaixo, em “Convidar o dono”, use “Gerar link para mandar pelo WhatsApp”.</MensagemEvo>}

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">{nomeCliente(c)}</h1>
            <SeloSituacao status={c.status} testeAte={c.teste_ate} />
          </div>
          <p className={`mt-1 ${EVO.suave}`}>
            {c.razao_social} · CNPJ {formatarCnpj(c.cnpj)}
            {c.slug && <> · login em /{c.slug}</>} · cliente desde {formatarData(c.criado_em.slice(0, 10))}
          </p>
        </div>
      </div>

      <section aria-labelledby="t-situacao" className={`${EVO.cartao} p-5`}>
        <h2 id="t-situacao" className="mb-3 text-lg font-semibold">
          Situação
        </h2>
        {c.status === "cancelada" && c.consulta_ate && (
          <p className={`mb-3 text-sm ${EVO.suave}`}>
            Cancelado em {formatarData(c.cancelada_em!.slice(0, 10))}.{" "}
            {c.consulta_ate >= diaNoFuso(new Date())
              ? `O cliente consulta os arquivos até ${formatarData(c.consulta_ate)}.`
              : `A consulta do cliente terminou em ${formatarData(c.consulta_ate)}.`}{" "}
            Dados guardados até {formatarData(c.guardar_ate!)}.
          </p>
        )}
        <AcoesSituacao empresa={c.id} status={c.status} testeAte={c.teste_ate} hoje={diaNoFuso(new Date())} />
      </section>

      <section aria-label="Uso" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {uso.map((u) => (
          <div key={u.rotulo} className={`${EVO.cartao} p-4`}>
            <p className="text-2xl font-bold tabular-nums">{u.valor}</p>
            <p className={`text-sm ${EVO.suave}`}>{u.rotulo}</p>
          </div>
        ))}
      </section>
      <p className={`-mt-2 text-sm ${EVO.suave}`}>
        Última batida: {c.uso.ultima_batida ? formatarQuando(c.uso.ultima_batida) : "nenhuma ainda"}. A Evolution vê só números; os dados dos funcionários ficam
        com o cliente.
      </p>

      <section aria-labelledby="t-plano" className={`${EVO.cartao} p-5`}>
        <h2 id="t-plano" className="mb-1 flex items-center gap-2 text-lg font-semibold">
          <Layers className="size-5 text-[#9aa8a0]" aria-hidden="true" /> Plano e módulos
        </h2>
        <p className={`mb-4 text-sm ${EVO.suave}`}>
          {r.nome_plano}: {resumoPlano(r)}.
        </p>
        {c.status !== "cancelada" && <FormPlanoCliente empresa={c.id} recursos={r} planos={planos} />}
      </section>

      <section aria-labelledby="t-whatsapp" className={`${EVO.cartao} p-5`}>
        <h2 id="t-whatsapp" className="mb-1 flex items-center gap-2 text-lg font-semibold">
          <MessageCircle className="size-5 text-[#9aa8a0]" aria-hidden="true" /> WhatsApp
        </h2>
        {!r.whatsapp ? (
          <p className={`text-sm ${EVO.suave}`}>O plano deste cliente não inclui o WhatsApp.</p>
        ) : c.whatsapp ? (
          <p className="text-sm">
            Situação: {ROTULO_WHATSAPP[c.whatsapp.status]}
            <span className={EVO.suave}> · atualizado {formatarQuando(c.whatsapp.atualizado_em)}</span>
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            <p className={`text-sm ${EVO.suave}`}>Ainda não ativado. Ao ativar, a Evolution cria o WhatsApp do cliente na UAZAPI e ele só precisa ler o QR Code.</p>
            {c.status !== "cancelada" && <BotaoAtivarWhatsapp empresa={c.id} />}
          </div>
        )}
      </section>

      <section aria-labelledby="t-usuarios" className={`${EVO.cartao} min-w-0`}>
        <h2 id="t-usuarios" className="flex items-center gap-2 border-b border-white/10 px-4 py-3 font-semibold">
          <Users className="size-5 text-[#9aa8a0]" aria-hidden="true" /> Quem acessa o painel do cliente
        </h2>
        {c.usuarios.length === 0 ? (
          <p className={`px-4 py-4 ${EVO.suave}`}>Ninguém ainda.</p>
        ) : (
          <ul className="divide-y divide-white/10">
            {c.usuarios.map((u) => (
              <li key={u.email} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm">
                <span className="font-semibold">{u.nome || u.email}</span>
                <span className={EVO.suave}>{u.email}</span>
                <span className="rounded bg-white/5 px-2 py-0.5 text-xs">{ROTULO_PERFIL[u.perfil] ?? u.perfil}</span>
                {!u.ativo && <span className="text-xs text-red-300">sem acesso</span>}
                <span className={`ml-auto inline-flex items-center gap-1 text-xs ${u.tem_2fa ? "text-[#d4e36b]" : "text-amber-200"}`}>
                  {u.tem_2fa ? <ShieldCheck className="size-3.5" aria-hidden="true" /> : <ShieldOff className="size-3.5" aria-hidden="true" />}
                  {u.tem_2fa ? "2FA ativo" : "2FA pendente"}
                  {" · "}
                  {u.ultimo_acesso ? `último acesso ${formatarQuando(u.ultimo_acesso)}` : "nunca entrou"}
                </span>
              </li>
            ))}
          </ul>
        )}
        {c.status !== "cancelada" && (
          <div className="border-t border-white/10 p-4">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <UserPlus className="size-4 text-[#9aa8a0]" aria-hidden="true" /> {temDono ? "Convidar outro dono" : "Convidar o dono"}
            </h3>
            <FormConvidarDono empresa={c.id} />
          </div>
        )}
      </section>

      <section aria-labelledby="t-excluir" className={`${EVO.cartao} p-5`}>
        <h2 id="t-excluir" className="mb-1 flex items-center gap-2 text-lg font-semibold">
          <Archive className="size-5 text-[#9aa8a0]" aria-hidden="true" /> Excluir de vez
        </h2>
        {c.exclusao ? (
          <p className={`text-sm ${EVO.suave}`}>Não pode ser excluído. {c.exclusao} Para encerrar, use “Cancelar contrato” em Situação.</p>
        ) : (
          <div className="flex flex-col gap-3">
            <p className={`text-sm ${EVO.suave}`}>Conta de teste sem nenhuma batida: pode ser apagada por completo.</p>
            <FormExcluirCliente empresa={c.id} />
          </div>
        )}
      </section>

      <section aria-labelledby="t-hist" className={`${EVO.cartao} min-w-0`}>
        <h2 id="t-hist" className="flex items-center gap-2 border-b border-white/10 px-4 py-3 font-semibold">
          <History className="size-5 text-[#9aa8a0]" aria-hidden="true" /> Histórico
        </h2>
        <ul className="divide-y divide-white/10">
          {c.historico.map((h, i) => (
            <li key={i} className="flex flex-wrap gap-x-3 gap-y-1 px-4 py-3 text-sm">
              <span className="font-semibold">{ROTULO_ACAO[h.acao] ?? h.acao}</span>
              <span>{h.motivo}</span>
              {h.teste_ate && h.acao !== "liberar" && <span className={EVO.suave}>teste até {formatarData(h.teste_ate)}</span>}
              <span className={`ml-auto ${EVO.suave}`}>
                {formatarQuando(h.criado_em)}
                {h.autor ? ` · ${h.autor}` : ""}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
