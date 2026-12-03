-- =============================================================================
-- Ponto.IA — Migration 014: novo perfil "contador" (Fase 3 / Módulo F, Parte 2)
-- Em arquivo separado: o valor novo do tipo só pode ser usado depois de confirmado.
-- =============================================================================
alter type public.perfil_usuario add value if not exists 'contador';
