# Painel Evolution — administração da plataforma Ponto.IA

> Plano de 04/12/2026. A Evolution Automation é a empresa dona do Ponto.IA e usa este painel para
> cadastrar, liberar, suspender e encerrar os clientes. Marca: logo hexagonal verde "EVOLUTION AUTOMATION"
> (arquivos em `Pictures/Evolution i.a`), mesma paleta verde-limão sobre preto do Ponto.IA.

## Decisões do dono do produto (04/12/2026)
- **Suspensão:** para tudo, menos os arquivos. Os tablets param e o painel do cliente mostra o aviso;
  continuam liberados os fechamentos e o AFD/AEJ.
- **Privacidade:** a Evolution vê só números. Dados de funcionários só com acesso assistido autorizado pelo cliente.
- **Ordem:** Etapas A e B juntas, primeiro. **Feitas em 04/12/2026** (migration 029, teste pgTAP 028, e2e `e2e-evolution.mjs`).

## 1. O que existe hoje

Tudo o que foi construído até agora é o **painel do cliente**: cada empresa que contrata usa o próprio painel
(dono, admin, RH, gestor, contador), os tablets e o Meu ponto dos funcionários. **O painel da nossa equipe ainda não existe.**

O banco já tem uma base para ele:
- `usuarios.super_admin`: marca quem é da equipe Evolution;
- `empresas.status`: ativa, suspensa ou cancelada. Suspensa ou cancelada já faz o tablet parar e corta os avisos;
- `empresas.plano`: hoje só "trial", sem efeito nenhum;
- a criação de empresa ainda é feita à mão, direto no banco.

**Ponto de atenção (privacidade):** hoje o super admin consegue ler os dados de qualquer empresa (batidas, funcionários).
Pela LGPD, a nossa equipe não deve ver dados de funcionários sem motivo. Proposta: o painel Evolution vê só **números**
(quantos funcionários, tablets, batidas). Ver dados de verdade só com o **acesso assistido** (seção 3.6), pedido pelo cliente e registrado.

## 2. O menu do cliente: o que fica, o que muda

| Item do menu | Para quem é | Proposta |
|---|---|---|
| Visão geral, Batidas, Escala, Atestados e correções | Cliente | Fica |
| Horas do mês, Banco de horas, Fechamento | Cliente | Fica |
| Fiscalização (AFD/AEJ) | Cliente (obrigação legal) | Fica, sempre liberado, inclusive para conta suspensa |
| Funcionários, Equipe do painel, Filiais | Cliente | Fica (número de funcionários e filiais limitado pelo plano) |
| Tablets | Cliente | Fica (limite de tablets pelo plano) |
| Feriados | Cliente | Fica para feriados locais. **Feriados nacionais passam a ser mantidos pela Evolution** para todos |
| Regras e EC 141 | Cliente | Fica |
| Notificações | Cliente | Fica |
| **WhatsApp** | Hoje pede "servidor e token da UAZAPI" ao cliente, que é técnico demais | **Muda:** a Evolution cria a instância no painel dela; o cliente só lê o QR Code com o celular e escolhe as mensagens automáticas. Vira módulo do plano |
| Aparência da empresa (logo/cores do login) | Cliente | Fica, como módulo do plano (white-label) |

Resumo: o cliente precisa de quase tudo o que está lá. O que sai é a parte técnica do WhatsApp. O que passa a
depender do plano: WhatsApp, Aparência e os limites de funcionários, filiais e tablets.

## 3. Telas do painel Evolution

### 3.1 Entrada
- Endereço próprio: por enquanto `/evolution` no mesmo site; depois um subdomínio (`admin.` ou `evolution.`), quando o domínio for comprado.
- Login com e-mail, senha e **2FA obrigatório**. Só entra quem tem `super_admin`. Quem não é recebe "página não encontrada" (não revela que a área existe).
- Visual: marca Evolution, fundo escuro, verde-limão de destaque. Ícones Lucide.

### 3.2 Visão geral
- Clientes ativos, em teste, suspensos e cancelados.
- Total de funcionários e batidas de hoje (só números).
- Alertas: teste terminando, cliente sem batida há X dias, tablets sem sinal há mais de 24 h, limite do plano estourado.

### 3.3 Clientes
- Lista com busca (nome, CNPJ) e filtros por situação e plano.
- **Novo cliente:** razão social, CNPJ (validado), nome fantasia, endereço da tela de login (slug), plano, dias de teste,
  e-mail do dono. O sistema cria a empresa e a matriz e manda o convite para o dono criar a senha e o 2FA.
- **Ficha do cliente:**
  - dados e plano;
  - uso: funcionários, filiais, tablets, batidas no mês, último acesso;
  - usuários do painel: nome, e-mail, perfil, 2FA ativo, com opção de reenviar o convite do dono;
  - histórico do que a Evolution fez nessa conta.
- **Ações** (todas pedem motivo e ficam registradas):
  - **Liberar:** sai do teste ou da suspensão e fica ativa.
  - **Suspender:** o painel do cliente mostra "Conta suspensa — fale com a Evolution" e os tablets param.
    Continuam liberados a consulta, o download do AFD/AEJ e os fechamentos, porque a lei obriga a empresa a ter esses arquivos.
  - **Cancelar:** a conta fica só para consulta por 90 dias, para baixar os arquivos. Depois disso o acesso fecha
    e os dados ficam guardados pelo prazo legal (5 anos) e depois são apagados.
  - **Excluir de vez:** só para conta de teste **sem nenhuma batida**. Pede para digitar o CNPJ para confirmar.
    Empresa com batidas não pode ser apagada antes do prazo legal (Portaria 671 / CLT).

### 3.4 Planos e módulos
- Planos com limites (funcionários, filiais, tablets) e módulos (WhatsApp, Aparência/white-label, Banco de horas, Escala).
- Na ficha dá para ligar ou desligar um módulo de um cliente (exceção ao plano).
- Quando o cliente chega no limite, o painel dele avisa e não deixa cadastrar além. Nada que já existe é apagado.

### 3.5 Configurações da plataforma
- Identificação do REP-P: número do INPI e CNPJ do desenvolvedor (hoje em variáveis do servidor), para o AFD/AEJ.
- Feriados nacionais (lista única para todos os clientes).
- Servidor e token da UAZAPI (um só, da Evolution), usado para criar as instâncias de WhatsApp dos clientes.
- Depois: certificado ICP-Brasil (assinatura dos arquivos e do comprovante).

### 3.6 Acesso assistido (suporte)
- O dono do cliente autoriza no painel dele ("Permitir suporte da Evolution por 2 horas").
- A Evolution entra vendo o painel do cliente com uma faixa fixa no topo: "Acesso de suporte — termina às 15:30".
- Tudo fica registrado na auditoria do cliente. Acaba sozinho quando o tempo termina.

### 3.7 Equipe Evolution e auditoria
- Lista de quem é da equipe Evolution, com perfis: **Dono da plataforma** (tudo), **Suporte** (ver clientes e acesso assistido)
  e **Financeiro** (planos, liberar e suspender).
- Registro de tudo o que a equipe fez (quem, quando, em qual cliente, motivo), sem possibilidade de alteração.

## 4. Etapas

| Etapa | Entrega | Pronto quando |
|---|---|---|
| **A — Base** (feita) | Marca Evolution (logo e cores), entrada `/evolution` com 2FA, Visão geral com números, lista de clientes, novo cliente com convite ao dono | Cadastro um cliente pelo painel e o dono recebe o convite e entra |
| **B — Liberar e suspender** (feita) | Ficha do cliente, liberar, suspender e reativar com motivo, aviso de conta suspensa no painel do cliente, período de teste com data de fim | Suspendo um cliente de teste: o tablet para, o painel avisa, e o AFD continua baixando |
| **C — Planos e módulos** (feita) | Planos, limites, módulos ligados e desligados; WhatsApp centralizado (o cliente só lê o QR Code) | Um cliente sem o módulo WhatsApp não vê o menu; no limite de funcionários o cadastro avisa |
| **D — Cancelar e excluir** (feita) | Cancelamento com 90 dias de consulta, retenção de 5 anos, exclusão só de teste sem batidas | Testes automáticos provam que empresa com batida não é apagada |
| **E — Suporte e equipe** | Acesso assistido com tempo, equipe Evolution com perfis, auditoria da equipe, configurações da plataforma | O suporte entra só com autorização e tudo aparece na auditoria do cliente |
| Depois | Cobrança automática (boleto/Pix/cartão), notas fiscais | — |

Toda etapa segue as regras do projeto: tabela com `empresa_id` e RLS quando for de cliente, teste pgTAP de isolamento,
2FA obrigatório, registros de auditoria só de inserção, teste de ponta a ponta antes de publicar.
