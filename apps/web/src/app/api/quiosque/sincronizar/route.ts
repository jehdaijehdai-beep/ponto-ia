import { randomUUID } from "node:crypto";
import { after, type NextRequest } from "next/server";
import { z } from "zod";
import { detectarTipoImagem } from "@/lib/imagem";
import { notificarBatida, notificarRh } from "@/lib/push";
import { abrirPinOffline } from "@/lib/quiosque/chave-offline";
import { contextoDoToken, erro, erroDoBanco, json, obterToken, origemValida } from "@/lib/quiosque/servidor";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { enfileirarMensagensDaBatida } from "@/lib/whatsapp/mensagens";
import { processarFila } from "@/lib/whatsapp/servidor";

const TAMANHO_MAXIMO_FOTO = 600 * 1024;

const esquema = z.object({
  id: z.uuid(),
  funcionario: z.uuid(),
  tipo: z.enum(["entrada", "saida_almoco", "volta_almoco", "saida"]),
  instante: z.iso.datetime(),
  instante_dispositivo: z.iso.datetime(),
  pin: z.string().regex(/^[A-Za-z0-9+/=]{300,400}$/),
});

/**
 * Recebe uma batida que o tablet guardou sem internet. Uma por vez, na ordem em que foram feitas.
 * O banco confere tudo (PIN, prazo de 7 dias, hora no futuro) e não duplica o mesmo item.
 * Resposta "ok" ou "recusada": o tablet tira o item da fila. Qualquer outro erro: tenta de novo depois.
 */
export async function POST(req: NextRequest) {
  if (!origemValida(req)) return erro("Origem inválida.", 403);
  const token = obterToken(req);
  const contexto = await contextoDoToken(token);
  if (!token || !contexto) return erro("Tablet não conectado.", 401, "nao_pareado");

  const form = await req.formData().catch(() => null);
  if (!form) return erro("Dados inválidos.");
  const dados = esquema.safeParse({
    id: form.get("id"),
    funcionario: form.get("funcionario"),
    tipo: form.get("tipo"),
    instante: form.get("instante"),
    instante_dispositivo: form.get("instante_dispositivo"),
    pin: form.get("pin"),
  });
  if (!dados.success) return erro("Dados inválidos.");
  const d = dados.data;

  let pin: string | null;
  try {
    pin = await abrirPinOffline(d.pin, d.id);
  } catch {
    return erro("Servidor indisponível. Tente mais tarde.", 503);
  }

  const admin = criarClienteAdmin();
  let caminho: string | null = null;
  const foto = form.get("foto");
  if (foto && typeof foto !== "string" && foto.size > 0) {
    if (foto.size > TAMANHO_MAXIMO_FOTO) return erro("Foto muito grande.");
    const bytes = new Uint8Array(await foto.arrayBuffer());
    const tipo = detectarTipoImagem(bytes);
    if (!tipo || tipo.ext === "png") return erro("Foto inválida.");
    const dia = new Intl.DateTimeFormat("en-CA", { timeZone: contexto.filial.fuso }).format(new Date(d.instante));
    caminho = `${contexto.empresa.id}/${contexto.filial.id}/${dia}/${randomUUID()}.${tipo.ext}`;
    const { error } = await admin.storage.from("selfies").upload(caminho, bytes, { contentType: tipo.contentType, upsert: false });
    if (error) return erro("Não foi possível salvar a foto. Tente novamente.", 500);
  }

  const { data, error } = await admin.rpc("quiosque_registrar_offline", {
    p_token: token,
    p_id_local: d.id,
    p_funcionario: d.funcionario,
    p_tipo: d.tipo,
    p_data_hora: d.instante,
    p_data_hora_dispositivo: d.instante_dispositivo,
    p_pin: pin,
    p_foto_path: caminho,
  });
  const r = data as { status?: string; repetida?: boolean; motivo?: string; marcacao?: { id?: string } } | null;
  // Não deixa foto sem batida (recusa, repetição ou erro).
  if (caminho && (error || r?.status !== "ok" || r.repetida)) await admin.storage.from("selfies").remove([caminho]);
  if (error) return erroDoBanco(error);

  const marcacaoId = r?.marcacao?.id;
  if (r?.status === "ok" && !r.repetida && marcacaoId) {
    after(() => notificarBatida(marcacaoId));
    const origem = req.nextUrl.origin;
    after(async () => {
      await enfileirarMensagensDaBatida(marcacaoId, origem);
      await processarFila().catch(() => undefined);
    });
  }
  if (r?.status === "recusada" && !r.repetida && r.motivo === "pin_incorreto") {
    after(() =>
      notificarRh(d.funcionario, "offline_recusada", {
        titulo: "Batida sem internet recusada",
        tituloSemNome: "Batida sem internet recusada",
        corpo: "Uma batida feita no tablet sem internet veio com o PIN errado e não foi gravada. Confira com o funcionário.",
        url: "/painel/tablets",
      }),
    );
  }
  return json({ status: r?.status, motivo: r?.motivo ?? null, repetida: !!r?.repetida });
}
