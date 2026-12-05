# Ponto.IA — Plano de Desenvolvimento

> Base: `PROMPT-ponto-eletronico.md` (REP-P / Portaria MTP 671/2021 + CLT + LGPD)
> Foco deste plano: **(1) análise do prompt**, **(2) login personalizado por empresa**, **(3) design system** (gerado com a skill `ui-ux-pro-max`) e **(4) segurança de dados de clientes e funcionários**.
> Data: 30/11/2026

---

## 1. Análise do prompt

O prompt é sólido e cobre bem o escopo legal e funcional. Abaixo estão os pontos fortes, as lacunas e os riscos que este plano corrige.

### 1.1 Pontos fortes (manter)
- Tabela de marcações imutável + NSR + hash encadeado: é exatamente o que dá valor probatório ao REP-P.
- Hora oficial no servidor, nunca no tablet; offline com relógio monotônico.
- Correções como "tratamento" separado, sem alterar a marcação original.
- Multi-tenant com `empresa_id` + RLS; chaves só no servidor.
- Etapas bem divididas (MVP → cálculo → facial/offline/AFD → cobrança).

### 1.2 Lacunas e ajustes necessários

| # | Ponto do prompt | Problema | Ajuste no plano |
|---|---|---|---|
| 1 | Login | Só "e-mail + senha, 2FA opcional". Não há login personalizado, recuperação de conta, gestão de sessões, nem login do funcionário. | Seção 3 inteira: login white-label por empresa, 2FA **obrigatório** para Admin/RH/Super Admin, sessões revogáveis. |
| 2 | Tablet grava marcação | Não diz *como* o tablet autentica. Se usar o client Supabase direto, a RLS fica frágil. | Tablet **nunca** fala com o banco: só com Edge Function `registrar-marcacao`, usando token de dispositivo. |
| 3 | NSR sequencial | `SEQUENCE` do Postgres gera buracos (rollback) — a Portaria exige sequência contínua. | Tabela `contadores_nsr` por empresa com `SELECT … FOR UPDATE` na mesma transação da inserção. |
| 4 | PIN de 4–6 dígitos | PIN curto é força-bruta fácil (10 mil combinações). | Rate limit por dispositivo + bloqueio do funcionário após 5 erros + selfie obrigatória como evidência + hash Argon2id com *pepper*. |
| 5 | Biometria por "consentimento" | Na relação de emprego o consentimento é frágil (desequilíbrio de poder). | Sempre oferecer alternativa sem biometria (PIN/QR). Base legal documentada no RIPD. |
| 6 | Ignorar batida repetida < 1 min | Descartar silenciosamente pode ser entendido como "restringir marcação". | Pedir confirmação ("Você registrou há 40 s. Registrar de novo?") em vez de descartar. |
| 7 | AFD/AEJ | Não menciona assinatura eletrônica dos arquivos. | Prever assinatura com certificado ICP-Brasil (arquivo `.p7s`). **Validar com advogado/contador.** |
| 8 | Modelo de dados | Faltam: branding/login, vínculos usuário↔empresa, contadores de NSR, consentimentos, sessões, pareamento, cargos/departamentos, log de acesso a dados pessoais. | Seção 6. |
| 9 | Emojis como ícones | Ícones com emoji renderizam diferente em cada Android e falham em acessibilidade. | Ícones SVG (Lucide) + cor + texto. |
| 10 | Segurança | Espalhada; sem modelo de ameaças, sem plano de incidente, sem pentest. | Seção 5 dedicada + Etapa 0 de fundação de segurança. |
| 11 | Papel LGPD | Não define quem é controlador/operador. | Empresa cliente = **controladora**; Ponto.IA = **operadora**. Contrato com DPA (acordo de tratamento de dados). |

### 1.3 Decisão de stack
Mantida a stack do prompt: **Next.js + TypeScript + Tailwind + shadcn/ui** (painel), **Flutter** (tablet e app), **Supabase** (Postgres, Auth, Storage, Realtime, Edge Functions), **FCM**, **Resend**.
O ambiente atual é XAMPP/PHP, mas ele **não** será usado neste projeto. Para desenvolver é preciso ter Node 20+, Flutter, Docker e Supabase CLI.

---

## 2. Arquitetura

```
                   ┌────────────────────────────── Supabase (região sa-east-1) ──────────────────────────────┐
 Tablet (Flutter) ─┤ HTTPS ► Edge Functions (device token)  ─► Postgres (RLS, triggers, NSR, hash)            │
  modo quiosque    │          registrar-marcacao, heartbeat,     Storage privado (selfies, anexos)            │
                   │          parear-dispositivo, sync-offline   Vault (segredos) · pg_cron (jobs)            │
 App Empregador ───┤ HTTPS ► Supabase Auth (JWT) + RLS + Realtime ("Agora")                                  │
 Painel Next.js ───┤ HTTPS ► Server Actions/Route Handlers (SSR, cookies httpOnly) ► Postgres                │
                   └──────────────┬───────────────────────────────────────────────────────────────────────┘
                                  ├─► FCM (push)   ├─► Resend (comprovantes)   └─► Gateway de pagamento (Etapa 4)
```

### 2.1 Estrutura do repositório (monorepo)
```
Ponto.IA/
├── apps/
│   ├── web/            # Next.js — painel admin + portal do funcionário + Super Admin
│   ├── kiosk/          # Flutter — tablet quiosque
│   └── mobile/         # Flutter — app empregador (e funcionário na Etapa 4)
├── packages/
│   ├── calc-engine/    # motor de jornada em TypeScript (roda nas Edge Functions) + testes
│   ├── legal-files/    # geradores AFD, AEJ, comprovante PDF
│   └── ui/             # tokens do design system compartilhados (web)
├── supabase/
│   ├── migrations/     # SQL versionado (tabelas, RLS, triggers)
│   ├── functions/      # Edge Functions (Deno)
│   └── tests/          # pgTAP: imutabilidade, isolamento entre empresas, NSR
├── design-system/ponto-ia/   # MASTER.md, tokens.css, tokens.json (já gerado)
└── docs/               # RIPD, modelo de ameaças, guia do quiosque, runbook de incidentes
```

### 2.2 Regras de arquitetura
- O cálculo de jornada roda **só no backend** (`calc-engine` executado nas Edge Functions e em jobs).
- A `service_role` key **nunca** sai das Edge Functions/servidor. O painel usa a `anon key` + sessão do usuário.
- Toda escrita sensível (marcação, tratamento, fechamento de espelho) passa por função `SECURITY DEFINER` ou Edge Function que valida o perfil e grava auditoria **na mesma transação**.

---

## 3. Estrutura de login personalizado

### 3.1 Visão geral — 5 portas de entrada

| Porta | Quem | URL / Canal | Método | 2FA |
|---|---|---|---|---|
| **Super Admin** | Equipe Ponto.IA | `admin.pontoia.com.br` (domínio separado) | E-mail + senha + **passkey ou TOTP** | Obrigatório + lista de IPs permitidos |
| **Painel da empresa** | Dono, Admin, RH/Gestor | `{empresa}.pontoia.com.br` ou `app.pontoia.com.br/{slug}` | E-mail + senha; magic link; Google (opcional) | **Obrigatório** para Dono/Admin/RH |
| **App Empregador** | Dono, Gestor | App Flutter | Mesmo login do painel + desbloqueio local por biometria do celular | Herdado da conta |
| **Portal do funcionário** (Etapa 4) | Funcionário | `{empresa}.pontoia.com.br/meu-ponto` | CPF + senha (primeiro acesso por link enviado pelo RH) | Opcional |
| **Tablet quiosque** | Dispositivo | App Flutter | **Código de pareamento** → token de dispositivo | N/A (dispositivo) |

### 3.2 Login white-label (personalizado por empresa)
1. O sistema identifica a empresa pelo subdomínio (`middleware.ts` do Next.js lê o host) ou pelo `slug` da rota.
2. Busca a marca em `empresa_branding` usando uma **view pública mínima**: só logo, cores, nome fantasia, imagem de fundo e mensagem. Nunca CNPJ nem dados internos.
3. A tela é montada com os tokens da empresa sobre o design system base:
   - Cor primária da empresa → o sistema **calcula automaticamente** a cor do texto sobre ela (contraste ≥ 4.5:1). Se a cor do cliente não passar no contraste, o sistema escurece o tom ou usa a cor padrão.
   - Logo em SVG/PNG (upload validado: tipo real do arquivo, tamanho máximo, sem SVG com script → sanitizar).
4. Slug inexistente → mostra o login neutro Ponto.IA (**sem** revelar se a empresa existe).
5. Configuração no painel: *Configurações → Aparência do login*, com prévia ao vivo.

**Layout da tela de login (desktop):** duas colunas. À esquerda, a marca da empresa (logo, imagem/cor, mensagem curta). À direita, o formulário. No celular vira uma coluna só, com o logo no topo.

**Formulário:**
- Rótulos visíveis (nunca só *placeholder*), `autocomplete="username"` / `"current-password"`, colar senha **permitido** (gerenciadores de senha, WCAG 2.2 "Accessible Authentication").
- Botão "mostrar senha" com `aria-label`.
- Erro genérico: "E-mail ou senha incorretos" (não revela se o e-mail existe).
- Estados: carregando (botão desabilitado + spinner), erro perto do campo, conta bloqueada (com orientação).
- Link "Esqueci minha senha" → resposta sempre igual: "Se o e-mail existir, enviaremos um link".

### 3.3 Fluxos de autenticação

**Login com senha + 2FA**
```
e-mail+senha ─► Supabase Auth ─► AAL1 ─► exige fator? ─sim─► TOTP/passkey ─► AAL2 ─► painel
                                                       └─não configurado (perfil obrigatório)─► tela de cadastro do 2FA
```
- Middleware e RLS checam `auth.jwt()->>'aal' = 'aal2'` para perfis administrativos. **Sem AAL2, sem dados.**
- Códigos de recuperação (10, uso único, guardados com hash).

**Convite de usuário:** o Admin convida → e-mail com link de uso único (validade 48 h) → a pessoa define senha + 2FA → o vínculo `usuarios_empresas` é criado.

**Pareamento do tablet**
1. O Admin gera um código de **8 caracteres** no painel (validade 10 min, uso único, ligado a uma filial).
2. O tablet envia o código → Edge Function `parear-dispositivo` → devolve `device_id` + `refresh_token` do dispositivo (guardado no **Android Keystore**).
3. Access token do dispositivo de 15 min, renovado com rotação. Se um refresh token for reutilizado, o dispositivo é revogado na hora (sinal de clonagem).
4. Revogar no painel → o tablet volta para a tela de pareamento no próximo heartbeat.

**Multi-empresa:** um usuário (ex.: contador, grupo econômico) pode ter vínculo com várias empresas → tela "Escolher empresa" após o login. O `empresa_id` ativo vai num claim/cookie assinado e é sempre conferido contra `usuarios_empresas` na RLS.

### 3.4 Proteções do login
- **Rate limit:** 5 tentativas/15 min por conta + limite por IP; atraso progressivo; **Cloudflare Turnstile** depois de 3 falhas.
- **Senhas:** mínimo de 10 caracteres, checagem contra senhas vazadas (HIBP k-anonymity: só o prefixo do hash sai do servidor), sem regras de "trocar a cada 90 dias".
- **Sessão:** cookies `httpOnly` + `Secure` + `SameSite=Lax` (via `@supabase/ssr`); JWT de 15 min; refresh rotativo; expiração por inatividade (painel: 30 min para RH/Admin).
- **Tela "Minhas sessões":** dispositivo, IP, cidade aproximada, último acesso, botão "Encerrar".
- **Alertas por e-mail:** login de novo dispositivo, 2FA desativado, senha alterada.
- **Impersonação pelo Super Admin** (suporte): só com permissão do cliente, tempo limitado, banner visível e registro em auditoria.

---

## 4. Design system (skill `ui-ux-pro-max`)

Arquivos gerados: `design-system/ponto-ia/MASTER.md`, `tokens.css`, `tokens.json`.

### 4.1 Direção visual
- **Estilo:** Minimalismo / Suíço — limpo, funcional, alto contraste, grade. É o indicado para SaaS B2B, dashboards e ferramentas profissionais.
- **Modo:** claro como padrão (escuro só como opção no painel; **não** no tablet).
- **Fonte:** Plus Jakarta Sans (300–700). Números do relógio e tabelas com `font-variant-numeric: tabular-nums`.
- **Ícones:** Lucide (SVG). Nenhum emoji como ícone.

### 4.2 Paleta base

| Papel | Hex | Uso |
|---|---|---|
| Primária | `#2563EB` | Botões principais, links, foco |
| Secundária | `#3B82F6` | Destaques, gráficos |
| Destaque/CTA | `#EA580C` | Chamadas de ação comerciais (texto preto por cima) |
| Fundo | `#F8FAFC` | Fundo das páginas |
| Texto | `#1E293B` | Texto principal |
| Texto suave | `#475569` | Legendas, ajuda |
| Borda | `#E2E8F0` | Divisórias, inputs |
| Erro | `#DC2626` | Validação, ações destrutivas |

**Cores semânticas do ponto** (sempre com ícone + texto, nunca só a cor):

| Marcação / status | Cor | Ícone Lucide |
|---|---|---|
| Entrada / Trabalhando | Verde `#15803D` | `LogIn` |
| Saída almoço / Em almoço | Laranja `#C2410C` | `Utensils` |
| Volta almoço | Azul `#1D4ED8` | `Undo2` |
| Saída / Saiu | Vermelho `#B91C1C` (status "saiu": cinza-escuro `#334155`) | `LogOut` |
| Ainda não chegou | Cinza `#64748B` | `Clock` |
| Atrasado / Ausente | Vermelho `#B91C1C` | `AlertTriangle` |

> As cores semânticas foram escurecidas para garantir contraste ≥ 4.5:1 com texto branco. Conferir na implementação com o validador de contraste.

### 4.3 Três perfis de densidade (mesmos tokens, escalas diferentes)

| Superfície | Densidade | Alvo de toque | Texto base | Observações |
|---|---|---|---|---|
| **Tablet quiosque** | Muito espaçosa | **≥ 80×80 px**, espaço ≥ 16 px | 24 px; relógio 96 px+ | Paisagem, sem hover, teclado numérico próprio, feedback visual + som + vibração, legível a 1 m |
| **App empregador** | Padrão mobile | 48 dp (Android) / 44 pt (iOS) | 16 px | Navegação inferior com ≤ 5 itens; áreas seguras (*safe area*) |
| **Painel web** | Densa (dashboard) | 24 px+ (WCAG) | 14–16 px | Tabelas densas, filtros, foco visível no teclado |

### 4.4 Regras de qualidade (checklist antes de entregar cada tela)
- Contraste 4.5:1 no texto; foco visível; navegação por teclado (painel).
- `prefers-reduced-motion` respeitado; transições de 150–250 ms.
- Responsivo em 375 / 768 / 1024 / 1440 px.
- Erros ao lado do campo; estados de carregando, vazio e erro em toda tela.
- Datas `dd/mm/aaaa`, hora 24h, tudo em pt-BR.
- Revisar `references/pro-rules.md` da skill antes de entregar telas Flutter.

### 4.5 Telas a desenhar (wireframes na Etapa 0/1)
- **Login:** login white-label, 2FA, cadastro do 2FA, esqueci a senha, convite, escolher empresa, minhas sessões, aparência do login (configuração).
- **Tablet:** descanso, PIN, lista de nomes (A–Z + busca), câmera automática, confirmação de identidade (foto de cadastro × câmera ao vivo), escolha da marcação, selfie, sucesso, erro, pareamento, saída do quiosque (PIN admin).
- **App:** "Agora", detalhe do funcionário, notificações, aprovações.
- **Painel:** dashboard, funcionários, escalas, dispositivos, conferência de fotos, espelho, tratamentos, relatórios, auditoria, configurações.

---

## 5. Segurança e proteção de dados (prioridade máxima)

Vamos guardar CPF, PIS, fotos, biometria facial, atestados médicos e jornada de trabalho. Vários desses são **dados sensíveis** pela LGPD (biometria e saúde). Meta: **OWASP ASVS nível 2**.

### 5.1 Modelo de ameaças (principais riscos)

| Ameaça | Exemplo | Controle |
|---|---|---|
| Vazamento entre empresas | Bug na RLS mostra funcionários de outro cliente | RLS em **todas** as tabelas + testes automáticos pgTAP de acesso cruzado no CI (build falha se a empresa A ler dado da B) |
| Fraude de ponto | Colega bate ponto pelo outro (PIN) | Selfie obrigatória + facial com prova de vida (Etapa 3) + alerta de padrão suspeito |
| Adulteração de registros | Alguém altera horário no banco | Triggers bloqueiam UPDATE/DELETE + hash encadeado + verificação diária da cadeia (job) com alerta |
| Roubo/clonagem do tablet | Extração do token | Keystore, rotação de token, detecção de reuso, revogação remota, modo quiosque, MDM |
| Roubo de conta administrativa | Phishing | 2FA obrigatório (passkey preferida), alertas de login, sessões revogáveis |
| Abuso interno (equipe Ponto.IA) | Acesso indevido a dados de cliente | Princípio do menor privilégio, acesso de suporte só com permissão e registrado, banco de produção sem acesso direto de desenvolvedores |
| Vazamento de chaves | `service_role` num commit | Segredos só no Vault/variáveis de ambiente, *secret scanning* (gitleaks) no CI e em hook de pre-commit |
| Injeção/XSS | Campo de nome com script | Consultas parametrizadas, validação com Zod, CSP rígida, sanitização de SVG/upload |

### 5.2 Controles técnicos

**Isolamento multi-tenant**
- `empresa_id NOT NULL` em todas as tabelas de negócio; RLS `ENABLE` + `FORCE`.
- Políticas baseadas em função `auth_empresa_ids()` que lê `usuarios_empresas` (não confiar só em claim do JWT).
- Perfil RH/Gestor limitado também por `filiais_permitidas`.

**Criptografia**
- Em trânsito: TLS 1.2+ em tudo, HSTS, certificate pinning no app do tablet.
- Em repouso: disco criptografado (Supabase) + **criptografia por coluna** para CPF, PIS e template facial (pgsodium/Vault, chave por empresa — *envelope encryption*).
- Busca por CPF usando **blind index** (HMAC do CPF), sem descriptografar a tabela toda.
- PIN e senhas: Argon2id (senhas via Supabase Auth; PIN com *pepper* guardado no Vault).

**Arquivos (selfies, fotos, atestados)**
- Buckets **privados**, caminho `empresa_id/…`, políticas de Storage por empresa.
- Acesso só por URL assinada de curta duração (60–300 s).
- Upload validado no servidor: tipo real do arquivo (*magic bytes*), tamanho máximo, remoção de metadados EXIF (localização).

**Aplicação web**
- Cabeçalhos: CSP com nonce, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` (câmera só onde precisa).
- Proteção CSRF nas Server Actions; validação de toda entrada com Zod (no cliente e **no servidor**).
- Exportações (AFD, Excel) geradas no servidor, com registro de quem exportou.

**Tablet**
- Lock Task Mode + MDM recomendado (Android Enterprise) para frota.
- Fila offline criptografada (SQLCipher, chave no Keystore).
- Sem segredos no APK; ofuscação (`--obfuscate`); verificação de integridade (Play Integrity API).

**Auditoria e monitoramento**
- `auditoria` (ações) + `log_acesso_dados` (quem **visualizou** dados pessoais: espelho, selfie, CPF) — ambas somente inserção.
- Alertas: muitos logins falhos, exportação em massa, acesso fora do horário, cadeia de hash quebrada, tablet com token reutilizado.
- Logs sem dados pessoais em texto puro (mascarar CPF: `***.456.789-**`).

**Desenvolvimento seguro**
- CI: lint, testes, `npm audit`/Dependabot, gitleaks, SAST (Semgrep), testes de RLS.
- Revisão de código obrigatória em migrations e políticas RLS.
- Ambientes separados (dev / staging / produção), com dados **fictícios** fora da produção.
- **Pentest externo antes do lançamento** e a cada ano.

**Continuidade**
- Backup diário + PITR (recuperação a um ponto no tempo), cópia criptografada fora do Supabase, teste de restauração por trimestre.
- Retenção de registros de ponto: mínimo de 5 anos; anonimização após o prazo (configurável).

### 5.3 LGPD — governança
- **Papéis:** cliente = controlador; Ponto.IA = operador → contrato com DPA, lista de suboperadores (Supabase, Vercel, Google/FCM, Resend).
- **Encarregado (DPO)** nomeado e canal do titular publicado.
- **RIPD** (Relatório de Impacto) para biometria facial antes da Etapa 3.
- **Bases legais:** registros de ponto = cumprimento de obrigação legal; biometria = consentimento específico **com alternativa sem biometria**.
- **Direitos do titular:** exportar dados do funcionário (JSON/PDF), anonimizar após o prazo legal, registrar cada pedido.
- **Plano de resposta a incidentes:** runbook, responsáveis, comunicação à ANPD e aos titulares no prazo do regulamento vigente (hoje 3 dias úteis — Resolução CD/ANPD nº 15/2024; confirmar na época).
- **Hospedagem no Brasil** (região São Paulo) sempre que o serviço permitir.

---

## 5A. Funcionalidades adicionais solicitadas (30/11/2026)

### 5A.1 Conferência com o que já existia

| Funcionalidade pedida | No prompt original | Situação |
|---|---|---|
| Mostrar a foto do funcionário ao validar a biometria | Etapa 3 do fluxo: "foto e nome do funcionário + Não é você?" | **Parcial.** Existe a tela, mas não estava ligada ao reconhecimento facial nem dizia qual foto mostrar. |
| Sem biometria: tocar no nome → câmera abre → foto guardada no painel com dia e horário | Havia selfie de evidência e relatório "selfies por período", mas a identificação era só por PIN, QR ou facial | **Não existia.** Não havia lista de nomes no tablet nem tela de conferência no painel. |
| Notificação a cada batida com nome, dia, data e horário | Push "Funcionário registrou entrada/saída", sem definir o texto | **Parcial.** O evento existia, mas o conteúdo da mensagem não estava definido. |

### 5A.2 Biometria validada → foto do funcionário na tela
1. O reconhecimento facial encontra o funcionário.
2. A tela de confirmação mostra, lado a lado:
   - à esquerda, a **foto de cadastro** (a oficial, do painel);
   - à direita, a **imagem da câmera ao vivo**;
   - abaixo, o nome em letra grande e o cargo/filial.
3. Botões grandes: **"Sou eu"** (verde, segue para a escolha da marcação) e **"Não sou eu"** (volta e registra a tentativa).
4. Se a confiança do reconhecimento ficar abaixo do limite, a tela pede PIN ou leva ao fluxo por nome (5A.3).
5. A selfie da batida é salva junto com a marcação (evidência), além da foto de cadastro.

### 5A.3 Sem biometria: identificação pelo nome + foto obrigatória
**Fluxo no tablet**
1. Na tela inicial, o botão **"Registrar pelo nome"** aparece para funcionários sem biometria cadastrada (ou para todos, se a empresa permitir).
2. Lista de nomes **da filial do tablet**, em cartões grandes (≥ 80 px), em ordem alfabética, com barra de letras A–Z e busca por teclado na tela.
   - Mostrar só **primeiro nome + inicial do sobrenome** e a foto de cadastro em miniatura (se houver), para expor menos dados.
3. Toque no nome → **a câmera frontal abre automaticamente**, com contagem regressiva de 3 s e moldura do rosto.
   - Se nenhum rosto for detectado na foto, aparece "Posicione o rosto na moldura" e a câmera tenta de novo (até 3 vezes). Depois disso a batida é registrada assim mesmo, com a marca "foto sem rosto" (a lei não permite impedir o registro).
4. Escolha da marcação (Entrada / Saída almoço / Volta almoço / Saída) → tela de sucesso.
5. **PIN opcional por empresa:** a empresa pode exigir PIN depois do toque no nome (mais seguro) ou só a foto (mais rápido).

**No painel — tela "Conferência de fotos"**
- Grade de fotos com **nome, dia da semana, data, horário, tipo de marcação, filial e tablet**.
- Filtros: período, funcionário, filial, método (facial / PIN / nome + foto), status da conferência.
- Cada foto aparece ao lado da foto de cadastro, para comparar.
- Ações: **"Conferida"** ou **"Suspeita"** (com comentário). Isso fica numa tabela separada (`conferencias_foto`); a marcação original **nunca** é alterada.
- Uma batida marcada como suspeita gera alerta para o RH e pode virar um tratamento, sempre com justificativa.
- Exportar em PDF (relatório de fotos por período), com registro de quem exportou.
- Etapa 3 (opcional): comparação facial automática entre a foto da batida e a de cadastro, que só **sugere** quais batidas revisar.

**Cuidados de segurança e de LGPD neste fluxo**
- Tocar no nome é o método mais fácil de fraudar (um colega bate pelo outro). Por isso, a foto é **sempre obrigatória**, as fotos ficam disponíveis para conferência e há um alerta automático quando a mesma pessoa aparece em fotos de funcionários diferentes (Etapa 3).
- A lista de nomes só aparece em tablet pareado, só com funcionários ativos da filial e sem CPF ou outros dados.
- Fotos em bucket privado, abertas só por link temporário, e cada visualização fica registrada em `log_acesso_dados`.
- Retenção das fotos configurável. Sugestão: o mesmo prazo dos registros de ponto, a ser definido com o jurídico.

### 5A.4 Notificação a cada batida
**Texto padrão do push (app do empregador)**
```
Título:  João Silva — ENTRADA
Texto:   Segunda-feira, 30/11/2026 às 08:02 · Filial Centro
```
- Campos: nome completo, tipo de marcação, dia da semana, data `dd/mm/aaaa`, horário 24h (hora oficial do servidor) e filial.
- Ao tocar na notificação, abre o detalhe da batida, com a foto e o NSR.
- Batida feita offline: o texto ganha "(registrado offline, sincronizado às 08:15)".
- Batida pelo nome sem biometria: o texto ganha a marca "foto para conferência".

**Configurações**
- Por gestor: ligar/desligar por tipo de marcação, por filial e horário de silêncio (já previsto no prompt).
- **Agrupar** quando houver muitas batidas juntas (ex.: "12 entradas entre 07:55 e 08:05"), para não lotar o celular.
- **Privacidade na tela bloqueada:** opção de esconder o nome quando o celular está bloqueado ("Nova marcação registrada").
- **Para o funcionário** (opcional, Etapa 4): o mesmo texto chega como comprovante no app ou por e-mail.
- Todo envio fica salvo em `notificacoes_log`. Meta de entrega: menos de 10 s depois da batida.

---

## 5B. Hardware do tablet e homologação

O Ponto.IA é um **REP-P** (registro de ponto por programa): **não** exige relógio de ponto certificado (REP-C). Roda em tablet Android comum que atenda aos requisitos abaixo.

### 5B.1 Requisitos

| Item | Mínimo | Recomendado | Motivo |
|---|---|---|---|
| Sistema | Android 10 | **Android 13+**, ainda recebendo atualizações de segurança | Modo quiosque (Lock Task) e segurança |
| Google Play | Obrigatório | Certificado Play Protect | ML Kit (facial), Play Integrity, gerenciamento remoto (MDM) |
| RAM | 3 GB | **4 GB+** | Reconhecimento facial com prova de vida no aparelho |
| Câmera frontal | 5 MP | 8 MP, boa em pouca luz | Selfie de evidência e facial |
| Tela | 10" | 10"–11" | Botões ≥ 80 px, legível a 1 m |
| Rede | Wi-Fi | Wi-Fi estável ou modelo 4G | Sincronização e notificações (funciona offline) |

### 5B.2 Não suportados
- iPad / iOS (fora do escopo atual).
- Amazon Fire e qualquer aparelho sem Google Play.
- Android Go, aparelhos com 2 GB de RAM e tablets genéricos sem atualizações de segurança.

### 5B.3 Lista de modelos homologados
Manter **2 ou 3 modelos testados e garantidos** pela Ponto.IA, publicados no site e no painel. Candidatos iniciais para teste:
- Samsung Galaxy Tab A9+ (11") — custo-benefício.
- Lenovo Tab M11 — alternativa equivalente.
- Samsung Galaxy Tab Active (linha robusta) — indústria, obras, ambientes úmidos/empoeirados.

**Roteiro de homologação de cada modelo:**
- [ ] Modo quiosque (Lock Task) trava a saída do app e as configurações.
- [ ] Tempo do toque à confirmação < 5 s (PIN, nome + foto, facial).
- [ ] Facial com prova de vida funcionando com luz forte, pouca luz e contraluz.
- [ ] Câmera abre automaticamente no fluxo por nome em < 1 s.
- [ ] 72 h ligado na tomada sem travar nem aquecer demais.
- [x] Modo offline: batidas sem internet e sincronização sem duplicar (teste no navegador, 04/12/2026).
- [ ] Play Integrity aprovado; inscrição no MDM (Android Enterprise) funcionando.
- [ ] Proteção de bateria disponível (limite de carga em ~85%).

O app quiosque checa versão do Android, RAM e câmera no pareamento. Aparelho fora do mínimo é **bloqueado**; aparelho que atende ao mínimo mas não é homologado mostra um aviso no painel ("modelo não homologado — suporte limitado").

### 5B.4 Instalação
- Suporte de parede/pedestal antifurto com tranca e passagem de cabo.
- Carregador ligado o tempo todo, com proteção de bateria ativada.
- Luz de frente para o rosto (nada de janela ou luz forte atrás da pessoa).
- Câmera a ~1,30–1,40 m do chão.
- Guia de instalação com fotos em `docs/guia-instalacao-tablet.md`.

### 5B.5 Oportunidade comercial
Oferecer o **tablet já configurado** (pareado, em modo quiosque e inscrito no MDM) como item do plano, vendido ou em comodato. Isso reduz chamados de suporte e aumenta o valor por cliente.

---

## 6. Modelo de dados — complementos ao prompt

Além das tabelas da seção 7 do prompt:

| Tabela | Finalidade |
|---|---|
| `empresa_branding` | slug, subdomínio, logo_url, cor_primaria, cor_texto_calculada, imagem_fundo_url, mensagem_login |
| `usuarios_empresas` | vínculo N:N usuário↔empresa com perfil e filiais permitidas (substitui `empresa_id` fixo em `usuarios`) |
| `contadores_nsr` | (empresa_id, ultimo_nsr, ultimo_hash) — travado com `FOR UPDATE` na inserção |
| `codigos_pareamento` | código (hash), filial_id, expira_em, usado_em, criado_por |
| `dispositivo_tokens` | refresh tokens (hash), família, revogado_em — para detectar reuso |
| `consentimentos` | funcionario_id, tipo (biometria, imagem), versão do termo, aceito_em, revogado_em, evidência |
| `log_acesso_dados` | quem viu qual dado pessoal, quando, de onde (somente inserção) |
| `departamentos`, `cargos` | normalização (hoje texto livre) |
| `solicitacoes_titular` | pedidos LGPD (acesso, correção, anonimização) e o andamento |
| `verificacoes_cadeia` | resultado diário da checagem do hash encadeado por empresa |
| `conferencias_foto` | marcacao_id, status (pendente/conferida/suspeita), comentario, conferido_por, conferido_em — a marcação original não é alterada |
| `notificacoes_modelos` | modelo de texto por tipo de evento (título/corpo com variáveis `{nome}`, `{tipo}`, `{dia_semana}`, `{data}`, `{hora}`, `{filial}`) |

**Campos novos em tabelas do prompt:**
- `marcacoes.metodo_identificacao`: `facial | pin | qr | nome_foto`; `marcacoes.foto_rosto_detectado` (boolean); `marcacoes.facial_confianca` (numérico, quando facial).
- `funcionarios.foto_cadastro_url` (foto oficial usada na comparação) e `funcionarios.biometria_cadastrada` (boolean).
- `notificacoes_config.ocultar_nome_tela_bloqueada`, `notificacoes_config.agrupar`.
- `empresas.config_regras_json`: `permitir_registro_por_nome`, `exigir_pin_apos_nome`.

---

## 7. Plano de desenvolvimento por etapas

> Estimativas para **1 dev full-stack sênior + apoio de IA**. Com 2 devs, reduzir ~35%.

### Etapa 0 — Fundação, login e segurança (3–4 semanas) ⭐ em andamento
> Progresso em 30/11/2026: banco base, RLS, login white-label com 2FA, sessões, equipe/convites e aparência do login **prontos e testados** (56 testes de banco, 12 unitários e 27 passos no navegador).

- [x] Monorepo pnpm + CI (lint, tipos, testes, build, gitleaks, `pnpm audit`, testes de RLS). *Falta: Semgrep e ambientes staging/produção.*
- [x] Supabase na nuvem (sa-east-1, projeto "Ponto i.a") com migrations aplicadas e login configurado; painel publicado na Vercel com deploy automático pelo GitHub. *Falta: plano Pro (backups/PITR) antes de clientes pagantes.*
- [x] Migrations iniciais: empresas, filiais, usuários, vínculos N:N, branding, auditoria, log de acesso a dados.
- [x] RLS base + suíte pgTAP (56 testes: isolamento entre empresas, 2FA no banco, imutabilidade, bloqueio de login, regras da equipe).
- [x] Design system no Next.js: tokens no Tailwind v4, componentes base (Botão, Campo, Aviso). *Falta: Tabela, Badge, Card genéricos.*
- [x] Login white-label por slug e subdomínio, com contraste automático da cor da marca.
- [x] 2FA TOTP obrigatório para dono/admin/rh (exigido também no banco).
- [x] Recuperação de senha, escolher empresa, minhas sessões, bloqueio por tentativas (conta/IP), Turnstile opcional.
- [x] Tela Equipe: convidar por e-mail, perfis (dono/admin/rh/gestor), filiais permitidas, editar, desativar, reenviar convite. Regras no banco: só dono mexe em dono, ninguém altera o próprio acesso.
- [ ] Códigos de recuperação do 2FA (para quem perder o celular).
- [x] E-mails em português: convite, recuperação de senha e alertas de senha alterada, 2FA ativado e 2FA removido.
- [ ] Alerta de login em dispositivo novo.
- [x] Tela "Aparência do login": cor (contraste automático), mensagem, logo e fundo (PNG/JPG/WEBP validados pelos bytes, sem SVG), prévia ao vivo. O painel também usa a cor da empresa.
- [x] Super Admin = painel Evolution (`/evolution`, 2FA obrigatório): cadastrar cliente com convite ao dono, período de teste, liberar, suspender e reativar com motivo e histórico; super admin sem acesso genérico aos dados dos clientes (04/12/2026). Próximas etapas em `docs/PLANO-PAINEL-EVOLUTION.md`.
- [x] Planos (Essencial, Profissional, Empresarial e outros criados pela Evolution) com limite de funcionários, filiais e tablets; módulos WhatsApp e Aparência por plano ou por cliente; WhatsApp centralizado: a Evolution cria a instância na UAZAPI dela e o cliente só lê o QR Code (04/12/2026).
- [x] Cancelar cliente (painel só para consulta por 90 dias, dados guardados por 5 anos, reativar a qualquer momento) e excluir de vez só conta de teste sem batidas, confirmando o CNPJ (04/12/2026). Pendente: apagar automaticamente os dados quando os 5 anos vencerem (o primeiro vencimento é em 2031).
- [ ] Painel Evolution em domínio próprio (quando o domínio for comprado).
- [ ] Documentos: modelo de ameaças, RIPD inicial, rascunho do DPA.
- **Pronto quando:** dois clientes de teste não conseguem ver dados um do outro (teste automatizado ✅), e todo admin entra com 2FA (✅).

### Etapa 1 — MVP (5–6 semanas) ⭐ em andamento
> Progresso em 30/11/2026: **ponto do funcionário funcionando de ponta a ponta** no quiosque web (91 testes de banco + teste no navegador com câmera).

- [x] Cadastro de funcionários (CPF/PIS criptografados com chave no Vault, CPF mascarado no painel, PIN de 6 dígitos gerado pelo sistema). *Falta: escalas.*
- [x] Tela Filiais: cadastrar, editar e desativar (nome, CNPJ opcional, endereço, fuso sugerido pelo estado), com contagem de funcionários e tablets.
- [x] Tabela `marcacoes` imutável + NSR sequencial por empresa + hash encadeado + verificação da cadeia + testes (inclusive detecção de adulteração forçada).
- [x] API do quiosque (pareamento, contexto/heartbeat, PIN, lista, registro) — feita como rotas do servidor Next.js chamando funções do banco; o app Flutter usará a mesma API.
- [ ] App quiosque Flutter: pareamento, descanso, PIN no teclado na tela, **registro pelo nome com câmera automática (5A.3)**, 4 marcações, selfie, sucesso com QR do comprovante, modo quiosque.
- [x] **Quiosque web** (abre no navegador do tablet): pareamento por código, descanso com hora do servidor, PIN no teclado da tela, registro pelo nome com câmera automática, 4 marcações com sugestão, selfie com contagem, confirmação de batida repetida, comprovante com QR Code.
- [ ] Checagem de requisitos do aparelho no pareamento + homologação dos 2–3 primeiros modelos (5B.3).
- [x] Comprovante digital pelo QR Code (empresa, CNPJ, local, nome, CPF mascarado, data, hora, NSR, hash). *Falta: PDF e envio por e-mail.*
- [x] Notificação push a cada batida (5A.4): Web Push pelo próprio painel instalado no celular (PWA) — nome, tipo, dia da semana, data, horário e filial; só para quem acompanha a filial; ocultar nome; horário de silêncio; teste; log de envios. *(App Flutter do empregador fica para depois; o push já funciona sem ele.)*
- [ ] App empregador: tela "Agora" (Realtime), aviso de atraso.
- [x] Painel: telas Funcionários, Tablets (conectar/revogar/online) e Batidas (foto por link assinado, dia, horário, NSR, método; acesso às fotos registrado para a LGPD).
- [x] Batidas organizadas para equipes grandes: tabela do dia (uma linha por funcionário), filtros, pasta do funcionário com o mês, foto só ao clicar.
- [x] Foto de cadastro com termo de consentimento LGPD (imprimir, registrar aceite/recusa/revogação com histórico imutável; revogar apaga a foto).
- [x] Quiosque mostra a foto de cadastro na confirmação; painel compara foto de cadastro × foto da batida e marca como conferida/suspeita (5A.2 parcial e 5A.3).
- [ ] Painel: lista "Agora", espelho simples.
- **Pronto quando:** marcação do toque à confirmação em < 5 s; push em < 10 s; nenhuma marcação pode ser alterada nem pelo `service_role` sem disparar erro.

> **Diferenciais (30/11/2026):** os Módulos A–H do `PROMPT-diferenciais-ponto.md` foram analisados em [docs/DIFERENCIAIS-ANALISE.md](docs/DIFERENCIAIS-ANALISE.md) (modelo de dados, regras com exemplos numéricos, layout do PDF). Eles detalham e ampliam as Etapas 2 a 4 abaixo; a ordem de execução segue a seção 5 daquele documento.

### Fase 1 dos diferenciais (Módulo A) ✅ concluída (02/12/2026)
- [x] **Parte 1 (01/12/2026):** motor de regras da EC 141/2026 (44h → 42h em 16/12/2026 → 40h em 16/12/2027, 2 folgas, divisores 220/210/200), verificador de adequação testado contra o script da skill `escala-5x2-ec141` (21 testes de gabarito), jornada do funcionário com vigência e histórico imutável, regras da empresa (banco de horas padrão), tela **Adequação EC 141**.
- [x] Parte 2: apuração diária (previsto × trabalhado, extras, atrasos, faltas, alertas da CLT) na pasta do funcionário, com resumo do mês e coluna de saldo.
- [x] Parte 3 (02/12/2026): atestados, declarações, abonos e licenças (anexo privado com acesso registrado, aprovação pelo RH/dono, histórico imutável), feriados nacionais 2026–2035 + estaduais/municipais por empresa ou filial (adoção de ponto facultativo), horário de funcionamento da filial com alertas na pasta do funcionário.
- [x] Parte 4 (02/12/2026): apuração diária dentro do banco (mesmo gabarito da tela), job pg_cron às 03:30 (Brasília) com os últimos 7 dias, recálculo na hora quando atestado, feriado ou jornada mudam, extrato do banco de horas somente inserção (recálculo lança a diferença), saldo separado antes/depois de 16/12/2026, tela Banco de horas e extrato na pasta do funcionário.

### Fase 2 dos diferenciais (Módulos C e D) ✅ concluída (02/12/2026)
- [x] **Parte 1 (02/12/2026):** banco de horas completo — folga do banco (não é falta, horas saem do saldo), pagamento na folha e ajuste manual com motivo e auditoria, vencimento automático diário (consumo dos créditos mais antigos primeiro, saldos antigo/novo separados), "vence em 30 dias", extrato mensal com saldo corrido.
- [x] Parte 2 (02/12/2026): salário com vigência e histórico imutável (só dono/admin/RH com 2FA), tela Horas extras com custo estimado (50%/100%, adicional noturno 20%, reflexo 1/6 no DSR, divisor 220/210/200 pela data), o que sai do banco para a folha e valor estimado na pasta do funcionário.
- [x] Parte 3 (02/12/2026): aviso 30 min antes do limite de 2h extras — pg_cron a cada 5 min detecta quem está trabalhando e perto do limite (1 aviso por funcionário por dia), pg_net chama `/api/cron/alertas` com token guardado só no Vault, push pelos mesmos aparelhos/filiais/horário de silêncio das batidas, preferência para desligar.
  - ⚠️ Ao trocar para o domínio próprio, atualizar o segredo `ponto_app_url` no Vault do Supabase (hoje: https://ponto-ia-eight.vercel.app).
  - Limitação: turno que atravessa a meia-noite ainda não recebe este aviso.
- Decisão (02/12/2026): o PDF mensal da Fase 3 só é gerado e guardado/baixado, sem envio por e-mail.

### Fase 3 dos diferenciais (Módulo F) ✅ concluída (03/12/2026)
- [x] **Parte 1 (03/12/2026):** fechamento mensal — recalcula e trava a competência (apuração, banco de horas, atestados, feriados e jornada bloqueados; correção como ajuste no mês seguinte; só o dono reabre, com motivo), PDF (capa com código de verificação + QR, resumo geral, tabela por funcionário, espelho individual com assinatura, pendências) e planilha CSV para Excel, guardados em armazenamento privado com versões; verificação pública em `/fechamento/<código>` (válido / substituído / mês reaberto + SHA-256). Sem e-mail.
- [x] Parte 2 (03/12/2026): perfil **Contador** — somente leitura com 2FA (fechamentos/PDF/planilha, batidas, banco de horas, horas extras com valores, feriados); sem acesso a selfies, fotos de cadastro, termos de imagem, documentos de atestado, equipe e auditoria; não recebe notificações; não confere fotos; um contador atende várias empresas pelo "Trocar empresa".

### Fase 4 dos diferenciais (Módulo B) ✅ concluída (03/12/2026)
- [x] **Parte 1 (03/12/2026):** escala de folgas — grade do mês por filial (toque para marcar/tirar folga, vários toques seguidos), folga fixa da jornada × folga da escala, conferência por funcionário (1 folga/semana até 15/12/2026 e 2 depois — regra pela data; máx. 6 dias seguidos contando o mês anterior; domingos 1x/3 semanas no comércio, 1x/4 nas demais; mesmo gabarito da skill), apuração e aviso de hora extra respeitam a folga da escala, mês fechado trava a escala, gestor da filial monta a escala, contador não acessa.
- [x] Parte 2 (03/12/2026): folga compensatória na mesma semana (repouso/feriado trabalhado vale como dia normal com o horário do dia que virou folga — sem dobra; botão no alerta da pasta; "C" na grade; ocorrência no PDF do fechamento), gerador automático (completa folgas por semana conforme a data, reveza domingos desencontrados, espalha por cobertura, máx. 6 dias seguidos, não mexe no manual nem no passado, troca folga sugerida por domingo obrigatório na virada do mês; botão para apagar sugestões) e quadro mensal dos domingos em PDF por filial (Portaria MTE 2.041/2026 art. 5º §2º).

### Fase 6 dos diferenciais (Módulo G — WhatsApp) ✅ concluída (04/12/2026, falta testar com conta UAZAPI real)
- [x] **Parte 1 (04/12/2026):** base do WhatsApp — adaptador (UAZAPI hoje; API oficial depois sem refazer), servidor + token da instância (token só no Vault, função exclusiva do service_role), lista de servidores permitidos contra SSRF (`WHATSAPP_HOSTS_PERMITIDOS`, padrão `.uazapi.com`), conexão por QR Code/código de pareamento, webhook `messages_update` com segredo por empresa (entregue/lido), fila com limite de 10/min por empresa, ~1,5 s entre mensagens e reenvio 1/5/15 min (até 4 tentativas), agendador a cada minuto, mensagem de teste, histórico com número mascarado, aceite do funcionário registrado em consentimentos (sair apaga o número; número completo nunca vai para a tela).
- [x] Parte 2 (04/12/2026): cartão da batida para o funcionário (nome, dia, tipo, horário, filial/tablet, NSR, próxima folga, banco de horas, link do comprovante; resumo do dia na saída; aviso se hoje é folga), lembrete na véspera da folga (pg_cron 18h Brasília), alerta ao dono de batida em dia de folga e de limite de hora extra, linha de cada batida para quem pedir, WhatsApp pessoal do dono em Notificações com horário de silêncio, opções por empresa (cartão/lembrete/aviso). O push continua sendo enviado sempre (o WhatsApp é canal extra); funcionário não tem app, então não há alternativa para ele além do WhatsApp.
  - Teste e2e antigo `e2e-ponto.mjs` ficou desatualizado (lista de funcionários com versão celular + computador); o fluxo do tablet segue coberto por `e2e-push-servidor` e `e2e-f6p2`.

### Fase 7 dos diferenciais (Módulo H — Portal do funcionário) ✅ concluída (04/12/2026)
- [x] **Parte 1 (04/12/2026):** acesso e consulta — "Meu ponto" em `/meu-ponto` (celular primeiro, com a marca da empresa). Uma conta por vínculo (usuário do Supabase Auth com e-mail interno `.invalid`; o RH de uma empresa nunca mexe na senha usada em outra). Primeiro acesso / nova senha por link de uso único do RH (72 h, só o hash do token guardado, 5 CPFs errados invalidam, gerar outro cancela o anterior), entregue por QR Code, cópia ou WhatsApp (se autorizado). Login por CPF + senha com o mesmo bloqueio por tentativas/captcha do painel. O funcionário não lê tabelas: tudo vem de `meu_ponto()` (só os próprios dados; bloqueado, inativo ou empresa suspensa = nada). Telas: Hoje (batidas com comprovante, banco de horas, próximas folgas) e Meu mês (dia a dia, totais, falta/atestado/atraso/folga). RH bloqueia/libera (derruba as sessões). Conta do portal nunca entra no painel.
- [x] Parte 2 (04/12/2026): assinatura eletrônica do espelho — depois que a empresa fecha o mês, o funcionário vê o aviso no Meu ponto, confere e responde "está certo" (marcando que conferiu) ou "tem erro" (com o motivo); gravado sem possibilidade de alteração, com data/hora, IP, aparelho e a impressão digital SHA-256 do conteúdo (apuração + hashes das batidas). Reabrir e fechar de novo invalida a assinatura antiga. Painel de fechamento mostra quem assinou/contestou/falta e gera nova versão do PDF com as assinaturas (espelho mostra "Assinado eletronicamente em…" ou a contestação; resumo com a contagem; contestação vira pendência). Atestado/declaração pela foto do celular (reduzida para 2 MB, conferida pelos bytes, só na pasta do próprio funcionário; o funcionário envia mas não lê o documento), entra como pendente com a marca "Enviado pelo funcionário no Meu ponto"; período de mês fechado é recusado. Aviso no celular do dono/admin/RH (push) quando chega atestado ou contestação.

### Etapa 2 — Motor de cálculo e espelho (5–6 semanas)
- [ ] `calc-engine` com testes (tolerância, intervalo, interjornada, extras, noturno com hora reduzida, virada de dia, 12x36, feriados, banco de horas).
- [ ] Tratamentos/abonos com anexo e histórico; fluxo de aprovação.
- [ ] Espelho mensal com fechamento e assinatura eletrônica do funcionário.
- [ ] Relatórios + exportação PDF/Excel; todas as notificações do prompt.

### Etapa 3 — Facial, offline, AFD/AEJ (6–8 semanas)
- [x] Biometria facial no quiosque web (04/12/2026, migration 032, "plano A"): biblioteca Human (MIT) roda no navegador do tablet; conferência 1:1 depois do PIN ou do nome, com prova de vida por piscada. Só o vetor do rosto (1024 números) vai ao servidor, que compara com o cadastrado (cifrado em `private.biometrias_faciais`, nunca sai do banco). Limite de semelhança 60% (`private.limite_facial`). Cadastro e teste pelo RH/dono/admin na aba "Foto e LGPD", só com termo assinado; revogar o termo, desligar o funcionário ou desmarcar a biometria apaga o vetor. Nunca impede a batida: rosto que não confere ou sem piscada → até 3 tentativas e "Registrar assim mesmo"; a batida fica marcada "conferir rosto" em Batidas. Cada tentativa fica em `verificacoes_faciais` (somente inserção) e a batida é ligada a ela em `marcacoes_facial`. Aparelho sem suporte → só a foto, como antes. *Falta: RIPD da biometria; calibrar o limite e a piscada com o tablet real; app nativo (ML Kit) quando houver o app Flutter.*
- [ ] RIPD finalizado → facial com prova de vida no app Flutter (ML Kit/MediaPipe), template criptografado, usando a foto de cadastro e o consentimento já existentes (decisão de 30/11/2026: opção B).
- [ ] Comparação facial automática que sugere batidas "nome + foto" para revisão; alerta de mesma pessoa em fotos de funcionários diferentes.
- [x] Offline do quiosque web (04/12/2026, migration 026): app guardado no tablet (service worker só para /quiosque), fila no IndexedDB cifrada com AES-GCM (chave não exportável), identificação por nome + PIN + selfie, PIN trancado com RSA-OAEP (chave privada no Vault, só o servidor abre), hora pelo relógio monotônico a partir da hora do servidor (hora do aparelho guardada à parte), envio idempotente (dispositivo + id_local; e batida igual em até 2 min não duplica), sem bloqueio (Portaria 671; migration 027): avisos no tablet com 24 h e com 7 dias / 500 batidas e no painel com tablet 24 h sem sinal (prazo de 48 h do comprovante), batida atrasada é gravada; PIN sempre exigido no registro pelo nome; recusas (PIN errado, hora inválida) registradas e mostradas em Tablets e na Central do dia, com aviso ao RH. *Falta: app nativo (SQLCipher/Keystore) quando houver o app Flutter.*
- [ ] QR Code do crachá; múltiplas filiais; geolocalização/IP.
- [x] Geradores AFD (leiaute 004, tipos 1/7/9, hash SHA-256 do anexo gravado em cada batida) e AEJ (leiaute 002) + tela Fiscalização com registro de quem exportou (04/12/2026).
- [ ] AFD: registros tipo 2 (empresa) e 5 (funcionário) na mesma sequência de NSR (precisa do CPF de quem faz a alteração).
- [ ] Assinatura CAdES `.p7s` com certificado ICP-Brasil; nº INPI e CNPJ do desenvolvedor (variáveis REP_*); Atestado Técnico e Termo de Responsabilidade.
- [ ] **Pentest externo.**

### Etapa 4 — Comercial e expansão (4–6 semanas)
- [ ] Cobrança SaaS (Asaas/Mercado Pago/Stripe), limites por plano.
- [ ] Portal/app do funcionário; WhatsApp; integração com folha (Domínio etc.).
- [ ] Registro no INPI, documentação legal, revisão com advogado trabalhista.

**Total estimado:** ~6–7 meses até a Etapa 4 completa; MVP utilizável em ~2,5 meses (Etapas 0+1).

---

## 8. Riscos e decisões pendentes

| Item | Quem decide | Quando |
|---|---|---|
| Domínio oficial (`pontoia.com.br`?) e subdomínios curinga | Dono do produto | Etapa 0 |
| Gateway de pagamento | Dono do produto | Antes da Etapa 4 |
| Validação jurídica (Portaria 671, AFD/AEJ, assinatura ICP-Brasil, biometria) | Advogado trabalhista + contador | Antes do primeiro cliente pagante |
| Certificado ICP-Brasil (e-CNPJ) do fornecedor | Dono do produto | Etapa 3 |
| MDM para frota de tablets (ou só Lock Task) | Dono do produto | Etapa 1 |
| Modelos de tablet homologados e se o tablet será vendido/em comodato junto com o plano | Dono do produto | Etapa 1 |
| Plano Supabase Pro/Team (PITR, região, SLA) | Dono do produto | Antes da produção |

---

## 9. Próximo passo imediato
1. Aprovar este plano (principalmente as seções 3 e 5).
2. Iniciar a **Etapa 0**: criar o monorepo, o projeto Supabase e a primeira migration (empresas, filiais, usuários, vínculos, branding, auditoria + RLS + testes de isolamento).
3. Desenhar a tela de login white-label usando os tokens de `design-system/ponto-ia/tokens.css`.
