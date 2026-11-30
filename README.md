# Ponto.IA

Sistema de ponto eletrônico SaaS (REP-P — Portaria MTP 671/2021) com tablet quiosque, app do empregador e painel web.

- Plano completo: [PLANO-DESENVOLVIMENTO.md](PLANO-DESENVOLVIMENTO.md)
- Design system: [design-system/ponto-ia/MASTER.md](design-system/ponto-ia/MASTER.md)

## Estrutura

```
apps/web/        Painel Next.js 16 (login white-label, 2FA, painel)
apps/kiosk/      App Flutter do tablet (Etapa 1)
apps/mobile/     App Flutter do empregador (Etapa 1)
supabase/        Migrations SQL, RLS, testes pgTAP, seed de demonstração
design-system/   Tokens e regras visuais
docs/            Segurança, LGPD, guias
```

## Requisitos

- Node 20+ e pnpm 10+
- Docker Desktop (para o Supabase local)
- Flutter (somente a partir da Etapa 1)

## Rodando localmente

```bash
pnpm install
pnpm db:start            # sobe o Supabase local (Docker) e aplica migrations + seed
pnpm db:test             # testes de isolamento entre empresas, 2FA e imutabilidade
```

Crie `apps/web/.env.local` a partir de `apps/web/.env.example`, preenchendo com `pnpm exec supabase status -o env`
(`API_URL`, `PUBLISHABLE_KEY`, `SECRET_KEY`) e um `LOGIN_HASH_SECRET` aleatório:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

```bash
pnpm dev                 # http://localhost:3000
```

### Usuários de demonstração (somente local)

Senha de todos: `PontoIA-dev-2026`

| E-mail | Perfil | Observação |
|---|---|---|
| dono@aurora.demo | Dono — Padaria Aurora | 2FA obrigatório no primeiro acesso |
| gestor@aurora.demo | Gestor — Padaria Aurora | Vê só a filial "Matriz Centro"; sem 2FA obrigatório |
| dono@vida.demo | Dono — Clínica Vida | 2FA obrigatório |
| contador@demo.demo | RH nas duas empresas | Mostra a tela "Escolher empresa" |

Logins com a marca da empresa:

- http://localhost:3000/padaria-aurora
- http://clinica-vida.localhost:3000/login (subdomínio)
- http://localhost:3000/login (login neutro Ponto.IA)

### Testar o ponto (quiosque)

1. Entre como `dono@aurora.demo` e abra **Tablets → Conectar tablet** (filial Matriz Centro).
2. Em outra aba (ou no tablet, na mesma rede), abra http://localhost:3000/quiosque e digite o código.
3. Toque na tela e use um PIN de teste ou toque no nome:

| Funcionário (demo) | PIN | Filial |
|---|---|---|
| João Pereira da Silva | 246810 | Matriz Centro |
| Maria Aparecida Souza | 135790 | Matriz Centro |
| Carlos Eduardo Lima | 802461 | Matriz Centro |
| Fernanda Oliveira Costa | 975310 | Loja Bairro Novo |

4. Veja as batidas com foto em **Painel → Batidas**.

Os e-mails locais (link de redefinição de senha) chegam no Mailpit: http://127.0.0.1:54324

## Segurança — o que já está ativo

- Isolamento entre empresas com RLS em todas as tabelas, com testes automáticos (`pnpm db:test`).
- 2FA (TOTP) obrigatório para Dono, Admin e RH, exigido **no banco** (sem AAL2, o Postgres não devolve dados).
- Cadastro público desligado (contas só por convite); senha mínima de 10 caracteres com letras e números.
- Bloqueio após 5 tentativas erradas (por conta) e 20 (por IP); captcha Turnstile opcional após 3.
- E-mail nunca gravado nas tentativas de login (HMAC).
- Mensagens genéricas: não revelam se o e-mail ou a empresa existem.
- Auditoria e log de acesso a dados pessoais somente inserção (UPDATE/DELETE/TRUNCATE bloqueados).
- "Minhas sessões": listar e encerrar sessões; trocar a senha encerra todas.
- Equipe: convites por e-mail; só dono altera dono; ninguém altera o próprio acesso; acesso desativado vale na hora.
- Uploads (logo/fundo) validados pelos primeiros bytes do arquivo; SVG e arquivos disfarçados são recusados.
- E-mails de alerta: senha alterada, 2FA ativado e 2FA removido.
- CSP com nonce por requisição, HSTS, X-Frame-Options, Permissions-Policy, sem `X-Powered-By`.
- Chave secreta do Supabase só no servidor (`server-only`), nunca no navegador.
