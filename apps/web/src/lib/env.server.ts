import "server-only";
import { z } from "zod";

// Segredos: SOMENTE no servidor. O import "server-only" quebra o build se
// algum componente do navegador tentar importar este arquivo.
const serverSchema = z.object({
  SUPABASE_SECRET_KEY: z.string().min(20),
  LOGIN_HASH_SECRET: z.string().regex(/^[0-9a-f]{64}$/, "Use 32 bytes aleatórios em hex"),
  TURNSTILE_SECRET_KEY: z.string().optional().default(""),
});

export const serverEnv = serverSchema.parse({
  SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
  LOGIN_HASH_SECRET: process.env.LOGIN_HASH_SECRET,
  TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
});
