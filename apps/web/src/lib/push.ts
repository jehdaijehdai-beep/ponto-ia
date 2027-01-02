import "server-only";
import * as webpush from "web-push";
import { TIPOS, type TipoMarcacao } from "@/components/quiosque/tipos";
import { alertaDoCelular } from "@/lib/celular-conferencia";
import { publicEnv } from "@/lib/env";
import { serverEnv } from "@/lib/env.server";
import { criarClienteAdmin } from "@/lib/supabase/admin";

export function pushConfigurado(): boolean {
  return !!publicEnv.NEXT_PUBLIC_VAPID_PUBLIC_KEY && !!serverEnv.VAPID_PRIVATE_KEY;
}

let configurado = false;
function configurar() {
  if (configurado) return;
  webpush.setVapidDetails(serverEnv.VAPID_SUBJECT, publicEnv.NEXT_PUBLIC_VAPID_PUBLIC_KEY, serverEnv.VAPID_PRIVATE_KEY);
  configurado = true;
}

export type Mensagem = { titulo: string; corpo: string; url: string; tag: string };

type Destino = { inscricao_id: string; endpoint: string; p256dh: string; auth: string };

/** Envia para uma lista de aparelhos; remove inscrições que expiraram (404/410). */
async function enviar(destinos: Destino[], mensagem: Mensagem) {
  configurar();
  const admin = criarClienteAdmin();
  const resultados = await Promise.all(
    destinos.map(async (d) => {
      try {
        await webpush.sendNotification(
          { endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } },
          JSON.stringify(mensagem),
          { TTL: 60 * 60 * 6, urgency: "high", topic: mensagem.tag.slice(0, 32).replace(/[^A-Za-z0-9_-]/g, "") || undefined },
        );
        return { d, status: "enviado" as const };
      } catch (e) {
        const codigo = (e as { statusCode?: number }).statusCode;
        if (codigo === 404 || codigo === 410) {
          await admin.from("inscricoes_push").delete().eq("id", d.inscricao_id);
          return { d, status: "expirado" as const };
        }
        return { d, status: "falhou" as const };
      }
    }),
  );
  const enviados = resultados.filter((r) => r.status === "enviado").map((r) => r.d.inscricao_id);
  if (enviados.length) await admin.from("inscricoes_push").update({ ultimo_envio_em: new Date().toISOString() }).in("id", enviados);
  return resultados;
}

/**
 * Notifica os responsáveis sobre uma batida. Texto:
 *   "João Pereira — ENTRADA"
 *   "Segunda-feira, 30/11/2026 às 08:02 · Matriz Centro"
 * Nunca lança erro (não pode atrapalhar o registro do ponto).
 */
export async function notificarBatida(marcacaoId: string) {
  if (!pushConfigurado()) return;
  try {
    const admin = criarClienteAdmin();
    const [{ data: m }, { data: destinos }] = await Promise.all([
      admin
        .from("marcacoes")
        .select("id, empresa_id, funcionario_id, tipo, data_hora, fuso, metodo_identificacao, funcionarios(nome), filiais(nome), marcacoes_celular(situacao, distancia_m)")
        .eq("id", marcacaoId)
        .single<{
          id: string;
          empresa_id: string;
          funcionario_id: string;
          tipo: TipoMarcacao;
          data_hora: string;
          fuso: string;
          metodo_identificacao: string;
          funcionarios: { nome: string } | null;
          filiais: { nome: string } | null;
          marcacoes_celular: { situacao: string; distancia_m: number | null } | null;
        }>(),
      admin.rpc("destinatarios_batida", { p_marcacao: marcacaoId }),
    ]);
    if (!m || !destinos?.length) return;

    const quando = new Date(m.data_hora);
    const dia = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric", timeZone: m.fuso }).format(quando);
    const hora = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: m.fuso }).format(quando);
    const alerta = alertaDoCelular(m.marcacoes_celular);
    const tipo = `${TIPOS[m.tipo].rotulo.toUpperCase()}${alerta ? ` · ${alerta.titulo}` : ""}`;
    const corpo = `${dia.charAt(0).toUpperCase()}${dia.slice(1)} às ${hora} · ${m.filiais?.nome ?? ""}${
      m.metodo_identificacao === "nome_foto" ? " · foto para conferência" : ""
    }${alerta ? ` · ${alerta.corpo}` : ""}`;
    const url = `/painel/batidas/funcionario/${m.funcionario_id}`;
    const tag = `batida-${m.funcionario_id}`;

    const lista = destinos as (Destino & { usuario_id: string; ocultar_nome: boolean })[];
    const comNome = lista.filter((d) => !d.ocultar_nome);
    const semNome = lista.filter((d) => d.ocultar_nome);
    const resultados = [
      ...(comNome.length ? await enviar(comNome, { titulo: `${m.funcionarios?.nome ?? "Funcionário"} — ${tipo}`, corpo, url, tag }) : []),
      ...(semNome.length ? await enviar(semNome, { titulo: "Nova marcação registrada", corpo: `${tipo} · ${corpo}`, url, tag }) : []),
    ];

    await admin.from("notificacoes_log").insert(
      resultados.map((r) => ({
        empresa_id: m.empresa_id,
        usuario_id: lista.find((d) => d.inscricao_id === r.d.inscricao_id)?.usuario_id ?? null,
        marcacao_id: m.id,
        tipo: "batida",
        status: r.status,
      })),
    );
  } catch {
    // Falha de notificação nunca derruba o registro do ponto.
  }
}

/** Notificação de teste para os aparelhos do próprio usuário. */
export async function enviarTeste(inscricoes: Destino[]) {
  if (!pushConfigurado() || !inscricoes.length) return 0;
  const r = await enviar(inscricoes, {
    titulo: "Ponto.IA — notificações ativadas",
    corpo: "Você vai receber um aviso a cada batida de ponto da sua equipe.",
    url: "/painel/batidas",
    tag: "teste",
  });
  return r.filter((x) => x.status === "enviado").length;
}

type LinhaAlerta = Destino & {
  alerta_id: number;
  empresa_id: string;
  funcionario_id: string;
  nome: string;
  filial: string;
  fuso: string;
  limite_em: string;
  usuario_id: string;
  ocultar_nome: boolean;
};

/**
 * Envia os avisos de "30 min para o limite de 2h extras" que o agendador do banco detectou.
 *   "Atenção: limite de hora extra"
 *   "João Pereira chega ao limite de 2h extras às 19:00 · Matriz Centro"
 * Devolve quantos aparelhos receberam.
 */
export async function notificarAlertasExtra(): Promise<number> {
  const admin = criarClienteAdmin();
  const { data, error } = await admin.rpc("alertas_para_enviar");
  if (error || !data?.length || !pushConfigurado()) return 0;
  const linhas = data as LinhaAlerta[];

  let enviados = 0;
  const log: { empresa_id: string; usuario_id: string; tipo: string; status: string }[] = [];
  for (const alertaId of new Set(linhas.map((l) => l.alerta_id))) {
    const doAlerta = linhas.filter((l) => l.alerta_id === alertaId);
    const a = doAlerta[0];
    const hora = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: a.fuso }).format(new Date(a.limite_em));
    const base = { titulo: "Atenção: limite de hora extra", url: `/painel/batidas/funcionario/${a.funcionario_id}`, tag: `extra-${a.funcionario_id}` };
    const comNome = doAlerta.filter((d) => !d.ocultar_nome);
    const semNome = doAlerta.filter((d) => d.ocultar_nome);
    const resultados = [
      ...(comNome.length ? await enviar(comNome, { ...base, corpo: `${a.nome} chega ao limite de 2h extras às ${hora} · ${a.filial}` }) : []),
      ...(semNome.length ? await enviar(semNome, { ...base, corpo: `Um funcionário chega ao limite de 2h extras às ${hora} · ${a.filial}` }) : []),
    ];
    for (const r of resultados) {
      if (r.status === "enviado") enviados++;
      log.push({ empresa_id: a.empresa_id, usuario_id: doAlerta.find((d) => d.inscricao_id === r.d.inscricao_id)?.usuario_id ?? a.usuario_id, tipo: "limite_extra", status: r.status });
    }
  }
  if (log.length) await admin.from("notificacoes_log").insert(log);
  return enviados;
}

/**
 * Avisa dono/admin/RH que veem o funcionário (atestado enviado pelo Meu ponto, espelho contestado).
 * Quem pediu "ocultar nome" recebe o texto sem o nome. Nunca lança erro.
 */
export async function notificarRh(funcionarioId: string, tipo: "atestado_portal" | "espelho_contestado" | "ajuste_portal" | "offline_recusada", m: { titulo: string; tituloSemNome: string; corpo: string; url: string }) {
  if (!pushConfigurado()) return;
  try {
    const admin = criarClienteAdmin();
    const { data } = await admin.rpc("destinatarios_rh", { p_funcionario: funcionarioId });
    const lista = (data ?? []) as (Destino & { usuario_id: string; ocultar_nome: boolean })[];
    if (!lista.length) return;
    const tag = `${tipo}-${funcionarioId}`;
    const comNome = lista.filter((d) => !d.ocultar_nome);
    const semNome = lista.filter((d) => d.ocultar_nome);
    const resultados = [
      ...(comNome.length ? await enviar(comNome, { titulo: m.titulo, corpo: m.corpo, url: m.url, tag }) : []),
      ...(semNome.length ? await enviar(semNome, { titulo: m.tituloSemNome, corpo: m.corpo, url: m.url, tag }) : []),
    ];
    const { data: f } = await admin.from("funcionarios").select("empresa_id").eq("id", funcionarioId).single();
    if (f)
      await admin.from("notificacoes_log").insert(
        resultados.map((r) => ({ empresa_id: f.empresa_id, usuario_id: lista.find((d) => d.inscricao_id === r.d.inscricao_id)?.usuario_id ?? null, tipo, status: r.status })),
      );
  } catch {
    // aviso nunca atrapalha o envio do funcionário
  }
}
