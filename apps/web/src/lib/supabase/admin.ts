import "server-only";
import { createClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";
import { serverEnv } from "@/lib/env.server";

/**
 * Cliente com chave secreta (IGNORA RLS). Usar apenas para operações que o
 * próprio usuário não pode fazer: controle de tentativas de login, convites.
 * Nunca usar para ler dados de negócio em nome do usuário.
 */
export function criarClienteAdmin() {
  return createClient(publicEnv.NEXT_PUBLIC_SUPABASE_URL, serverEnv.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
