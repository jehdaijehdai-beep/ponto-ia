import "server-only";
import { z } from "zod";

// Segredos: SOMENTE no servidor. O import "server-only" quebra o build se
// algum componente do navegador tentar importar este arquivo.
const serverSchema = z.object({
  SUPABASE_SECRET_KEY: z.string().min(20),
  LOGIN_HASH_SECRET: z.string().regex(/^[0-9a-f]{64}$/, "Use 32 bytes aleatórios em hex"),
  TURNSTILE_SECRET_KEY: z.string().optional().default(""),
  // Notificações push: opcionais (sem elas, o sistema funciona sem notificações).
  VAPID_PRIVATE_KEY: z.string().optional().default(""),
  VAPID_SUBJECT: z.string().optional().default("mailto:suporte@pontoia.com.br"),
  // WhatsApp: servidores permitidos (sufixos separados por vírgula). Protege contra o painel ser
  // usado para chamar endereços internos (SSRF). Em desenvolvimento pode incluir "localhost:8444".
  WHATSAPP_HOSTS_PERMITIDOS: z.string().optional().default(".uazapi.com"),
});

export const serverEnv = serverSchema.parse({
  SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
  LOGIN_HASH_SECRET: process.env.LOGIN_HASH_SECRET,
  TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
  VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY,
  VAPID_SUBJECT: process.env.VAPID_SUBJECT,
  WHATSAPP_HOSTS_PERMITIDOS: process.env.WHATSAPP_HOSTS_PERMITIDOS,
});
