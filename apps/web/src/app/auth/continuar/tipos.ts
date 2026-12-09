import type { EmailOtpType } from "@supabase/supabase-js";

/** Tipos de link aceitos (convite, nova senha, confirmação e troca de e-mail). */
export const TIPOS_LINK: EmailOtpType[] = ["recovery", "invite", "email", "email_change"];

/** O token do link é um texto hexadecimal; qualquer outra coisa é recusada. */
export const tokenValido = (t: unknown): t is string => typeof t === "string" && /^[a-f0-9]{20,128}$/i.test(t);
