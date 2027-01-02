"use server";

import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { obterSessao } from "@/lib/auth/dal";
import { publicEnv } from "@/lib/env";
import { detectarTipoImagem } from "@/lib/imagem";
import { emailDoPortal } from "@/lib/portal/servidor";
import { notificarBatida } from "@/lib/push";
import { hashEmail, obterIp } from "@/lib/seguranca";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { enfileirarMensagensDaBatida } from "@/lib/whatsapp/mensagens";
import { processarFila } from "@/lib/whatsapp/servidor";

export type ContextoBatida = {
  funcionario_id: string;
  empresa_id: string;
  filial_id: string;
  nome: string;
  liberada: boolean;
  /** Trabalho externo: não confere área, só registra o local. */
  externa: boolean;
  proxima: "entrada" | "saida_almoco" | "volta_almoco" | "saida";
  filial: string;
  fuso: string;
  tem_area: boolean;
  raio_m: number;
};

export type ResultadoBatida =
  | { status: "ok"; hash: string; tipo: string; dataHora: string; fuso: string; nsr: number; area: "dentro" | "fora" | "sem_localizacao" | "sem_area" | "externo" }
  | { status: "recente"; segundos: number }
  | { status: "erro"; erro: string };

const TAMANHO_MAXIMO_FOTO = 600 * 1024;
const numero = (min: number, max: number) => z.coerce.number().min(min).max(max).optional();

const esquema = z.object({
  tipo: z.enum(["entrada", "saida_almoco", "volta_almoco", "saida"]),
  senha: z.string().min(1, "Digite a sua senha do Meu ponto.").max(200),
  latitude: numero(-90, 90),
  longitude: numero(-180, 180),
  precisao: numero(0, 100000),
  confirmar: z.enum(["sim", "nao"]).default("nao"),
});

/**
 * Batida pelo celular (Meu ponto). Confirmação da Fase 1: senha do Meu ponto + selfie.
 * Hora, NSR e hash vêm do banco; a localização só é enviada junto com a batida.
 */
export async function baterPontoCelular(formData: FormData): Promise<ResultadoBatida> {
  const sessao = await obterSessao();
  if (!sessao?.portal) redirect("/meu-ponto/entrar");

  const { data: ctxBruto } = await sessao.supabase.rpc("portal_batida_contexto");
  const ctx = ctxBruto as ContextoBatida | null;
  if (!ctx) return { status: "erro", erro: "O seu acesso está bloqueado. Fale com o RH." };
  if (!ctx.liberada) return { status: "erro", erro: "A batida pelo celular não está liberada para você. Fale com o RH." };

  const texto = (k: string) => {
    const v = formData.get(k);
    return typeof v === "string" && v !== "" ? v : undefined;
  };
  const v = esquema.safeParse({
    tipo: texto("tipo"), senha: texto("senha") ?? "", latitude: texto("latitude"), longitude: texto("longitude"),
    precisao: texto("precisao"), confirmar: texto("confirmar"),
  });
  if (!v.success) return { status: "erro", erro: v.error.issues[0]?.message ?? "Dados inválidos." };
  const d = v.data;

  // Senha: mesmo freio de tentativas do login, numa chave só da batida deste funcionário.
  const ip = await obterIp();
  const chave = hashEmail(`batida:${ctx.funcionario_id}`);
  const admin = criarClienteAdmin();
  const { data: status } = await admin
    .rpc("login_status", { p_email_hash: chave, p_ip: ip || null })
    .single<{ bloqueado: boolean }>();
  if (status?.bloqueado) return { status: "erro", erro: "Muitas tentativas com a senha errada. Aguarde 15 minutos." };
  const senhaOk = await conferirSenha(emailDoPortal(ctx.funcionario_id), d.senha);
  await admin.rpc("registrar_tentativa_login", { p_email_hash: chave, p_ip: ip || null, p_sucesso: senhaOk });
  if (!senhaOk) return { status: "erro", erro: "Senha incorreta. É a mesma senha que você usa para entrar no Meu ponto." };

  // Selfie obrigatória (JPG ou WEBP, conferida pelos bytes), na pasta da filial com o id do funcionário no nome.
  const foto = formData.get("foto");
  if (!foto || typeof foto === "string" || foto.size === 0) return { status: "erro", erro: "Tire a selfie para registrar." };
  if (foto.size > TAMANHO_MAXIMO_FOTO) return { status: "erro", erro: "Foto muito grande. Tente de novo." };
  const bytes = new Uint8Array(await foto.arrayBuffer());
  const tipo = detectarTipoImagem(bytes);
  if (!tipo || tipo.ext === "png") return { status: "erro", erro: "Foto inválida. Tente de novo." };
  const dia = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.fuso }).format(new Date());
  const caminho = `${ctx.empresa_id}/${ctx.filial_id}/${dia}/c${ctx.funcionario_id}-${randomUUID()}.${tipo.ext}`;
  const { error: erroFoto } = await admin.storage.from("selfies").upload(caminho, bytes, { contentType: tipo.contentType, upsert: false });
  if (erroFoto) return { status: "erro", erro: "Não foi possível salvar a foto. Tente de novo." };

  const temLocal = d.latitude !== undefined && d.longitude !== undefined;
  const { data, error } = await sessao.supabase.rpc("portal_registrar_batida", {
    p_tipo: d.tipo,
    p_foto_path: caminho,
    p_latitude: temLocal ? d.latitude : null,
    p_longitude: temLocal ? d.longitude : null,
    p_precisao_m: temLocal && d.precisao !== undefined ? Math.round(d.precisao) : null,
    p_ip: ip || null,
    p_aparelho: (await headers()).get("user-agent")?.slice(0, 300) ?? null,
    p_confirmar: d.confirmar === "sim",
  });
  const r = data as { status?: string; segundos?: number; area?: string; marcacao?: { id: string; hash: string; tipo: string; data_hora: string; fuso: string; nsr: number } } | null;
  if (error || r?.status !== "ok") await admin.storage.from("selfies").remove([caminho]); // não deixa foto sem batida
  if (error) {
    if (error.code === "P0001") return { status: "erro", erro: error.message };
    if (error.code === "42501") return { status: "erro", erro: "O seu acesso está bloqueado. Fale com o RH." };
    return { status: "erro", erro: "Não foi possível registrar agora. Tente de novo." };
  }
  if (r?.status === "recente") return { status: "recente", segundos: r.segundos ?? 0 };
  if (r?.status !== "ok" || !r.marcacao) return { status: "erro", erro: "Não foi possível registrar agora. Tente de novo." };

  const m = r.marcacao;
  const origem = `https://${(await headers()).get("host")}`;
  after(() => notificarBatida(m.id));
  after(async () => {
    await enfileirarMensagensDaBatida(m.id, origem);
    await processarFila().catch(() => undefined);
  });
  revalidatePath("/meu-ponto", "layout");
  return { status: "ok", hash: m.hash, tipo: m.tipo, dataHora: m.data_hora, fuso: m.fuso, nsr: m.nsr, area: r.area as "dentro" };
}

/** Confere a senha num cliente à parte (não mexe na sessão do navegador) e encerra só essa sessão de teste. */
async function conferirSenha(email: string, senha: string): Promise<boolean> {
  const cliente = createClient(publicEnv.NEXT_PUBLIC_SUPABASE_URL, publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await cliente.auth.signInWithPassword({ email, password: senha });
  if (error || !data.session) return false;
  await cliente.auth.signOut({ scope: "local" }).catch(() => undefined);
  return true;
}
