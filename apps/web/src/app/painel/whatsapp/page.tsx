import { AlertTriangle, MessageCircle } from "lucide-react";
import type { Metadata } from "next";
import { ForaDoPlano } from "@/components/painel/fora-do-plano";
import { Aviso } from "@/components/ui/aviso";
import { Conexao, EnviarTeste, FormOpcoes } from "@/components/whatsapp/painel";
import { exigirPerfil, PODE_GERENCIAR } from "@/lib/auth/dal";
import { meuPlano } from "@/lib/plano";
import { mascararNumero } from "@/lib/whatsapp/provedor";

export const metadata: Metadata = { title: "WhatsApp" };

const STATUS: Record<string, { rotulo: string; classe: string }> = {
  pendente: { rotulo: "Na fila", classe: "bg-muted text-muted-foreground" },
  enviando: { rotulo: "Enviando", classe: "bg-muted text-muted-foreground" },
  enviado: { rotulo: "Enviado", classe: "bg-blue-50 text-blue-800" },
  entregue: { rotulo: "Entregue", classe: "bg-green-50 text-green-800" },
  lido: { rotulo: "Lido", classe: "bg-green-100 text-green-900" },
  falhou: { rotulo: "Falhou", classe: "bg-red-50 text-red-800" },
  cancelado: { rotulo: "Cancelado", classe: "bg-muted text-muted-foreground" },
};
const ROTULO_TIPO: Record<string, string> = {
  teste: "Teste",
  batida: "Cartão da batida",
  folga_amanha: "Lembrete de folga",
  folga_trabalhada: "Batida em dia de folga",
  alerta_extra: "Limite de hora extra",
  batida_dono: "Batida (aviso ao responsável)",
};
const quando = (iso: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(iso));

/**
 * WhatsApp da empresa: a Evolution cria a instância (servidor e token ficam com ela); aqui o cliente
 * conecta o número pelo QR Code, faz o teste, escolhe as mensagens automáticas e vê o histórico.
 */
export default async function PaginaWhatsApp() {
  const { supabase, empresa } = await exigirPerfil(PODE_GERENCIAR);
  const plano = await meuPlano(empresa.empresa_id);
  if (plano && !plano.whatsapp) {
    return (
      <div className="flex max-w-3xl flex-col gap-5">
        <h1 className="text-2xl font-bold tracking-tight">WhatsApp</h1>
        <ForaDoPlano recurso="O WhatsApp" plano={plano.nome_plano} />
      </div>
    );
  }
  const [{ data: cfg }, { data: msgs }] = await Promise.all([
    supabase.from("whatsapp_config").select("servidor_url, status, numero, cartao_funcionario, lembrete_folga, aviso_folga").eq("empresa_id", empresa.empresa_id).maybeSingle(),
    supabase.from("whatsapp_mensagens").select("id, destino, tipo, status, tentativas, erro, criado_em").eq("empresa_id", empresa.empresa_id).order("id", { ascending: false }).limit(50),
  ]);

  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <div className="flex items-center gap-3">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-muted text-primary">
          <MessageCircle className="size-6" aria-hidden="true" />
        </span>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">WhatsApp</h1>
          <p className="text-muted-foreground">Avisos do ponto pelo WhatsApp da empresa (opcional). O push do app continua funcionando junto.</p>
        </div>
      </div>

      <div className="flex items-start gap-3 rounded-xl border border-orange-700/30 bg-orange-50 px-4 py-3 text-sm text-orange-900" role="note">
        <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <p>
          A UAZAPI <strong>não é a API oficial do WhatsApp (Meta)</strong>: existe risco de o número ser bloqueado. Use um número dedicado da empresa. O sistema envia devagar (no máximo
          10 mensagens por minuto) e só para funcionários que autorizaram. A API oficial pode ser ligada no futuro sem refazer nada.
        </p>
      </div>

      {!cfg && (
        <Aviso tipo="info">
          O WhatsApp da sua empresa ainda não foi ativado. A equipe da Evolution Automation prepara a conexão; depois é só ler o QR Code com o celular da
          empresa aqui nesta tela.
        </Aviso>
      )}

      {cfg && (
        <section aria-labelledby="t-conexao" className="rounded-xl border border-border bg-card p-5">
          <h2 id="t-conexao" className="mb-4 text-lg font-semibold">
            1. Conexão do número
          </h2>
          <Conexao statusInicial={cfg.status} numeroInicial={cfg.numero} />
        </section>
      )}

      {cfg?.status === "conectado" && (
        <section aria-labelledby="t-teste" className="rounded-xl border border-border bg-card p-5">
          <h2 id="t-teste" className="mb-4 text-lg font-semibold">
            2. Mensagem de teste
          </h2>
          <EnviarTeste />
        </section>
      )}

      {cfg && (
        <section aria-labelledby="t-opcoes" className="rounded-xl border border-border bg-card p-5">
          <h2 id="t-opcoes" className="mb-4 text-lg font-semibold">
            {cfg.status === "conectado" ? "3" : "2"}. Mensagens automáticas
          </h2>
          <FormOpcoes cartao={cfg.cartao_funcionario} lembrete={cfg.lembrete_folga} aviso={cfg.aviso_folga} />
        </section>
      )}

      <section aria-labelledby="t-hist" className="rounded-xl border border-border bg-card">
        <h2 id="t-hist" className="border-b border-border px-4 py-3 font-semibold">
          Histórico de envios
        </h2>
        {(msgs ?? []).length ? (
          <ul className="divide-y divide-border text-sm">
            {(msgs ?? []).map((m) => {
              const s = STATUS[m.status] ?? STATUS.pendente;
              return (
                <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
                  <span className="w-28 shrink-0 tabular-nums text-muted-foreground">{quando(m.criado_em)}</span>
                  <span className="min-w-0 flex-1">
                    {ROTULO_TIPO[m.tipo] ?? m.tipo} · <span className="tabular-nums">{mascararNumero(m.destino)}</span>
                    {m.erro && <span className="block text-xs text-red-800">{m.erro}{m.tentativas > 1 ? ` (tentativa ${m.tentativas})` : ""}</span>}
                  </span>
                  <span className={`rounded px-2 py-0.5 text-xs font-semibold ${s.classe}`}>{s.rotulo}</span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-4 py-6 text-center text-muted-foreground">Nenhuma mensagem enviada ainda.</p>
        )}
      </section>
    </div>
  );
}
