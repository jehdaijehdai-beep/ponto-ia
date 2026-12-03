import "server-only";
import { diaNoFuso, horaNoFuso, somarDias } from "@/lib/batidas";
import { apurarDia } from "@/lib/jornada/apuracao";
import { estadoDoDia } from "@/lib/jornada/escala";
import { jornadaVigente, type JornadaRegistro } from "@/lib/jornada/jornada";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { alertaBatidaEmFolga, alertaLimiteExtra, cartaoBatida, emSilencio, linhaBatidaDono, type TipoBatida } from "./cartao";

/**
 * Mensagens automáticas do WhatsApp (Módulo G). Rodam no servidor DEPOIS de responder ao tablet
 * (não atrasam a batida) e nunca lançam erro. Tudo entra pela porta da fila `enfileirar_whatsapp`,
 * que confere se a empresa está conectada e evita duplicar (referência única).
 */

type Admin = ReturnType<typeof criarClienteAdmin>;

async function enfileirar(admin: Admin, empresa: string, destino: string, tipo: string, texto: string, referencia: string, funcionario?: string, usuario?: string) {
  await admin.rpc("enfileirar_whatsapp", { p_empresa: empresa, p_destino: destino, p_tipo: tipo, p_texto: texto, p_referencia: referencia, p_funcionario: funcionario ?? null, p_usuario: usuario ?? null });
}

/** Pessoas do painel que pediram alertas (ou cada batida) no próprio WhatsApp, fora do horário de silêncio. */
async function destinatariosDoPainel(admin: Admin, empresa: string, filial: string, fuso: string, tipo: "alertas" | "batidas") {
  const { data } = await admin
    .from("preferencias_notificacao")
    .select("usuario_id, whatsapp_numero, whatsapp_alertas, whatsapp_batidas, silencio_inicio, silencio_fim")
    .eq("empresa_id", empresa)
    .not("whatsapp_numero", "is", null);
  if (!data?.length) return [];
  const { data: vinculos } = await admin.from("usuarios_empresas").select("usuario_id, perfil, filiais_permitidas").eq("empresa_id", empresa).eq("ativo", true);
  const agora = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: fuso }).format(new Date());
  return data.filter((p) => {
    const v = (vinculos ?? []).find((x) => x.usuario_id === p.usuario_id);
    if (!v || v.perfil === "contador") return false;
    if (v.filiais_permitidas && !(v.filiais_permitidas as string[]).includes(filial)) return false;
    if (tipo === "alertas" ? !p.whatsapp_alertas : !p.whatsapp_batidas) return false;
    return !emSilencio(agora, p.silencio_inicio, p.silencio_fim);
  }) as { usuario_id: string; whatsapp_numero: string }[];
}

/** Cartão da batida (funcionário), aviso de batida em folga e linha da batida (dono), conforme as opções. */
export async function enfileirarMensagensDaBatida(marcacaoId: string, origem: string): Promise<void> {
  try {
    const admin = criarClienteAdmin();
    const { data: m } = await admin
      .from("marcacoes")
      .select("id, empresa_id, filial_id, funcionario_id, tipo, data_hora, fuso, nsr, hash, funcionarios(nome, whatsapp, whatsapp_optin_em), filiais(nome), dispositivos(nome)")
      .eq("id", marcacaoId)
      .single<{
        id: string; empresa_id: string; filial_id: string; funcionario_id: string; tipo: TipoBatida; data_hora: string; fuso: string; nsr: number; hash: string;
        funcionarios: { nome: string; whatsapp: string | null; whatsapp_optin_em: string | null } | null;
        filiais: { nome: string } | null;
        dispositivos: { nome: string } | null;
      }>();
    if (!m?.funcionarios) return;
    const { data: cfg } = await admin.from("whatsapp_config").select("ativo, status, cartao_funcionario, aviso_folga").eq("empresa_id", m.empresa_id).maybeSingle();
    if (!cfg?.ativo || cfg.status !== "conectado") return;

    const dia = diaNoFuso(m.data_hora, m.fuso);
    const hora = horaNoFuso(m.data_hora, m.fuso);
    const ate = somarDias(dia, 21);
    const [{ data: jornadas }, { data: escala }, { data: feriados }, { data: saldo }, { data: doDia }] = await Promise.all([
      admin.from("jornadas_funcionario").select("id, funcionario_id, vigente_desde, tipo, dias, carga_semanal_min, observacao, criado_em").eq("funcionario_id", m.funcionario_id),
      admin.from("escala_folgas").select("data").eq("funcionario_id", m.funcionario_id).gte("data", dia).lte("data", ate),
      admin.from("feriados").select("data, descricao, empresa_id, filial_id").eq("tipo", "feriado").gte("data", dia).lte("data", ate),
      admin.from("banco_horas_saldos").select("saldo_total_min").eq("funcionario_id", m.funcionario_id).maybeSingle(),
      admin
        .from("marcacoes")
        .select("tipo, data_hora, fuso")
        .eq("funcionario_id", m.funcionario_id)
        .gte("data_hora", new Date(Date.parse(m.data_hora) - 20 * 3600000).toISOString())
        .lte("data_hora", m.data_hora)
        .order("data_hora"),
    ]);
    const js = (jornadas ?? []) as JornadaRegistro[];
    const folgasEscala = new Set((escala ?? []).map((x) => x.data as string));
    const feriadoEm = (d: string) =>
      (feriados ?? []).find((f) => f.data === d && (!f.empresa_id || (f.empresa_id === m.empresa_id && (!f.filial_id || f.filial_id === m.filial_id))))?.descricao as string | undefined;
    const ehFolga = (d: string) => {
      const e = estadoDoDia(js, folgasEscala, d);
      return e === "folga_fixa" || e === "folga_escala" || !!feriadoEm(d);
    };
    const temJornada = !!jornadaVigente(js, dia);
    const folgaHoje = temJornada && ehFolga(dia);
    let proximaFolga: string | null = null;
    for (let d = somarDias(dia, 1); temJornada && d <= ate && !proximaFolga; d = somarDias(d, 1)) if (ehFolga(d)) proximaFolga = d;

    const batidasHoje = (doDia ?? []).filter((b) => diaNoFuso(b.data_hora, b.fuso) === dia);
    let resumoDia: { trabalhadoMin: number; saldoMin: number } | null = null;
    if (m.tipo === "saida" && temJornada) {
      const j = jornadaVigente(js, dia)!;
      const minutos = (b: { data_hora: string; fuso: string }) => {
        const [h, mi] = horaNoFuso(b.data_hora, b.fuso).split(":").map(Number);
        return h * 60 + mi;
      };
      const a = apurarDia({
        jornadaDia: folgasEscala.has(dia) ? null : j.dias[(new Date(`${dia}T12:00:00Z`).getUTCDay() + 6) % 7],
        marcacoes: batidasHoje.map((b) => ({ tipo: b.tipo as TipoBatida, minutos: minutos(b) })),
        ehFeriado: !!feriadoEm(dia),
        momento: "passado",
      });
      resumoDia = { trabalhadoMin: a.trabalhadoMin, saldoMin: a.saldoMin };
    }

    const f = m.funcionarios;
    const filial = m.filiais?.nome ?? "";
    if (cfg.cartao_funcionario && f.whatsapp && f.whatsapp_optin_em) {
      const texto = cartaoBatida({
        nome: f.nome, data: dia, hora, tipo: m.tipo, filial, dispositivo: m.dispositivos?.nome, nsr: m.nsr,
        linkComprovante: `${origem}/comprovante/${m.hash}`,
        folgaHoje, proximaFolga, bancoMin: (saldo?.saldo_total_min as number | undefined) ?? null, resumoDia,
      });
      await enfileirar(admin, m.empresa_id, f.whatsapp, "batida", texto, `batida-${m.id}`, m.funcionario_id);
    }

    // Dono/gestor: aviso de batida em folga (só a primeira do dia) e, se pediram, cada batida.
    const primeiraDoDia = batidasHoje.length <= 1;
    const { data: filialFuso } = await admin.from("filiais").select("fuso").eq("id", m.filial_id).single();
    const fuso = (filialFuso?.fuso as string) ?? m.fuso;
    if (folgaHoje && primeiraDoDia && cfg.aviso_folga) {
      for (const p of await destinatariosDoPainel(admin, m.empresa_id, m.filial_id, fuso, "alertas"))
        await enfileirar(admin, m.empresa_id, p.whatsapp_numero, "folga_trabalhada", alertaBatidaEmFolga({ nome: f.nome, data: dia, hora, filial, feriado: feriadoEm(dia) }), `folga-trab-${m.funcionario_id}-${dia}-${p.usuario_id}`, m.funcionario_id, p.usuario_id);
    }
    for (const p of await destinatariosDoPainel(admin, m.empresa_id, m.filial_id, fuso, "batidas"))
      await enfileirar(admin, m.empresa_id, p.whatsapp_numero, "batida_dono", linhaBatidaDono({ nome: f.nome, tipo: m.tipo, hora, filial }), `batida-dono-${m.id}-${p.usuario_id}`, m.funcionario_id, p.usuario_id);
  } catch {
    // Mensagem de WhatsApp nunca atrapalha o registro do ponto (o push continua indo).
  }
}

/** Alertas de limite de hora extra ainda não enviados → WhatsApp de quem pediu (o push sai pelo fluxo de sempre). */
export async function enfileirarAlertasExtraWhatsapp(): Promise<void> {
  try {
    const admin = criarClienteAdmin();
    const { data } = await admin
      .from("alertas_jornada")
      .select("id, empresa_id, funcionario_id, limite_em, criado_em, funcionarios(nome, filial_id, filiais(nome, fuso))")
      .is("enviado_em", null)
      .gte("criado_em", new Date(Date.now() - 2 * 3600000).toISOString());
    for (const a of (data ?? []) as unknown as {
      id: number; empresa_id: string; funcionario_id: string; limite_em: string;
      funcionarios: { nome: string; filial_id: string; filiais: { nome: string; fuso: string } | null } | null;
    }[]) {
      const f = a.funcionarios;
      if (!f?.filiais) continue;
      const texto = alertaLimiteExtra({ nome: f.nome, horaLimite: horaNoFuso(a.limite_em, f.filiais.fuso), filial: f.filiais.nome });
      for (const p of await destinatariosDoPainel(admin, a.empresa_id, f.filial_id, f.filiais.fuso, "alertas"))
        await enfileirar(admin, a.empresa_id, p.whatsapp_numero, "alerta_extra", texto, `extra-${a.id}-${p.usuario_id}`, a.funcionario_id, p.usuario_id);
    }
  } catch {
    // não atrapalha o push
  }
}
