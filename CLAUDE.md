# Ponto.IA — instruções para agentes

- Idioma: código, comentários, mensagens de UI e commits em português do Brasil.
- Plano e decisões: `PLANO-DESENVOLVIMENTO.md`. Design: `design-system/ponto-ia/MASTER.md` (ícones Lucide, nunca emoji).
- Next.js 16 em `apps/web`: leia `apps/web/AGENTS.md` e os guias em `apps/web/node_modules/next/dist/docs/` antes de usar APIs do Next. `middleware` agora se chama `proxy` (`src/proxy.ts`).
- Segurança (inegociável):
  - Toda tabela de negócio tem `empresa_id` + RLS. Toda migration nova vem com teste pgTAP em `supabase/tests/database/` provando o isolamento.
  - Perfis dono/admin/rh só acessam dados com sessão AAL2 (`private.pode_acessar_empresa` / `private.tem_perfil`).
  - Tabelas somente-inserção (auditoria, marcações) usam o trigger `private.bloquear_alteracao`.
  - `criarClienteAdmin()` (chave secreta, ignora RLS) só para o que o usuário não pode fazer; nunca para ler dados de negócio.
  - Páginas e ações protegidas passam por `exigirPainel()` / `exigirUsuario()` em `src/lib/auth/dal.ts`.
  - Nunca exibir texto vindo da URL; redirecionamentos só via `caminhoInterno()`.
- Verificação antes de concluir: `pnpm db:test`, `pnpm --filter web lint`, `pnpm --filter web typecheck`, `pnpm --filter web test`, `pnpm --filter web build`.
