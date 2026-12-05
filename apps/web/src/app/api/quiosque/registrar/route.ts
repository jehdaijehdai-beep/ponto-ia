import { randomUUID } from "node:crypto";
import { after, type NextRequest } from "next/server";
import { z } from "zod";
import { detectarTipoImagem } from "@/lib/imagem";
import { contextoDoToken, erro, erroDoBanco, json, obterToken, origemValida } from "@/lib/quiosque/servidor";
import { notificarBatida } from "@/lib/push";
import { enfileirarMensagensDaBatida } from "@/lib/whatsapp/mensagens";
import { processarFila } from "@/lib/whatsapp/servidor";
import { criarClienteAdmin } from "@/lib/supabase/admin";

const TAMANHO_MAXIMO_FOTO = 600 * 1024;

const esquema = z.object({
  funcionario: z.uuid(),
  tipo: z.enum(["entrada", "saida_almoco", "volta_almoco", "saida"]),
  metodo: z.enum(["pin", "nome_foto"]),
  pin: z.string().regex(/^\d{6}$/).optional(),
  confirmar: z.enum(["sim", "nao"]).default("nao"),
  verificacao: z.uuid().optional(),
});

/**
 * Registra a batida: guarda a selfie (bucket privado) e grava a marcação.
 * Hora, NSR e hash são definidos pelo banco — nada vem do relógio do tablet.
 */
export async function POST(req: NextRequest) {
  if (!origemValida(req)) return erro("Origem inválida.", 403);
  const token = obterToken(req);
  const contexto = await contextoDoToken(token);
  if (!token || !contexto) return erro("Tablet não conectado.", 401, "nao_pareado");

  const form = await req.formData().catch(() => null);
  if (!form) return erro("Dados inválidos.");
  const dados = esquema.safeParse({
    funcionario: form.get("funcionario"),
    tipo: form.get("tipo"),
    metodo: form.get("metodo"),
    pin: form.get("pin") || undefined,
    confirmar: form.get("confirmar") || undefined,
    verificacao: form.get("verificacao") || undefined,
  });
  if (!dados.success) return erro("Dados inválidos.");

  // Selfie de evidência: obrigatória no registro pelo nome; opcional no PIN (câmera pode falhar).
  const foto = form.get("foto");
  let caminho: string | null = null;
  const admin = criarClienteAdmin();

  if (foto && typeof foto !== "string" && foto.size > 0) {
    if (foto.size > TAMANHO_MAXIMO_FOTO) return erro("Foto muito grande.");
    const bytes = new Uint8Array(await foto.arrayBuffer());
    const tipo = detectarTipoImagem(bytes);
    if (!tipo || tipo.ext === "png") return erro("Foto inválida.");

    const dia = new Intl.DateTimeFormat("en-CA", { timeZone: contexto.filial.fuso }).format(new Date());
    caminho = `${contexto.empresa.id}/${contexto.filial.id}/${dia}/${randomUUID()}.${tipo.ext}`;
    const { error } = await admin.storage
      .from("selfies")
      .upload(caminho, bytes, { contentType: tipo.contentType, upsert: false });
    if (error) return erro("Não foi possível salvar a foto. Tente novamente.", 500);
  } else if (dados.data.metodo === "nome_foto") {
    return erro("A foto é obrigatória para registrar pelo nome.");
  }

  const { data, error } = await admin.rpc("quiosque_registrar", {
    p_token: token,
    p_funcionario: dados.data.funcionario,
    p_tipo: dados.data.tipo,
    p_metodo: dados.data.metodo,
    p_foto_path: caminho,
    p_pin: dados.data.pin ?? null,
    p_confirmar: dados.data.confirmar === "sim",
  });

  const resultado = data as { status?: string } | null;
  if (error || resultado?.status !== "ok") {
    // Não deixa foto sem marcação (erro ou pedido de confirmação).
    if (caminho) await admin.storage.from("selfies").remove([caminho]);
  }
  if (error) return erroDoBanco(error);

  // Notifica os responsáveis DEPOIS de responder ao tablet (não atrasa a batida).
  const marcacaoId = (resultado as { marcacao?: { id?: string } } | null)?.marcacao?.id;
  if (marcacaoId && dados.data.verificacao) {
    // Liga a conferência do rosto à batida (o banco confere tablet, funcionário e prazo).
    await admin.rpc("quiosque_vincular_rosto", { p_token: token, p_verificacao: dados.data.verificacao, p_marcacao: marcacaoId });
  }
  if (marcacaoId) {
    after(() => notificarBatida(marcacaoId));
    // WhatsApp (se a empresa conectou e o funcionário autorizou): entra na fila e já sai, respeitando o limite.
    const origem = req.nextUrl.origin;
    after(async () => {
      await enfileirarMensagensDaBatida(marcacaoId, origem);
      await processarFila().catch(() => undefined);
    });
  }
  return json(resultado);
}
