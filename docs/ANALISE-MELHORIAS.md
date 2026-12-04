# Ponto.IA: análise completa e plano de melhorias

Data: 04/12/2026. Análise feita no código, no banco de dados (local e nuvem, só leitura) e nas 18 telas do painel, abertas no navegador no computador e no celular.

## 1. Resumo

- **O que está bem:**
  - todas as telas abrem sem erro, em menos de 0,4 segundo;
  - nenhuma biblioteca tem falha de segurança conhecida;
  - 419 testes do banco passam;
  - isolamento entre empresas, verificação em duas etapas e registros impossíveis de alterar estão funcionando.
- **O que precisa de atenção:**
  - **5 erros importantes de cálculo e regra**. O mais grave pode deixar o banco de horas muito negativo sem motivo;
  - **falta uma função essencial**: corrigir batida esquecida;
  - **banco de horas e horas extras usam a mesma origem**, mas mostram números diferentes sem explicar por quê;
  - **o visual parece amador**, principalmente pelo menu de 17 botões e pela cor da empresa aplicada no painel inteiro.
- **A escala automática não usa IA.** É um algoritmo de regras fixas (detalhes na seção 4).

## 2. Erros encontrados

### Graves (corrigir primeiro)

| # | Problema | O que acontece na prática | Correção |
|---|---|---|---|
| E1 | O cálculo **ignora a data de admissão** e o dia em que a empresa começou a usar o sistema | Com a jornada cadastrada "a partir de 01/11" e o primeiro uso do sistema em 30/11, todos os dias anteriores viram **falta**. No teste, um funcionário ficou com **−53h** no banco | Contar só a partir da data mais recente entre jornada, admissão e primeira batida da empresa. Recalcular quem já foi afetado (na nuvem hoje ninguém foi) |
| E2 | **Não há como corrigir batida esquecida ou errada** | O dia fica "incompleto" para sempre: não entra no banco nem nas extras, e o fechamento mostra a pendência sem dar como resolver | Criar o "tratamento de batida": o RH inclui a batida que faltou ou desconsidera uma errada, com motivo. A batida original nunca é apagada, e a incluída aparece marcada no espelho (Portaria 671). O funcionário também pode pedir a correção pelo Meu ponto |
| E3 | A opção **"Misto (parte banco, parte paga)" não funciona** | Quem escolhe "Misto" fica igual a "Banco de horas", sem aviso | Implementar de verdade (ex.: até X horas por mês vão para o banco e o resto é pago) ou tirar a opção. **Decisão sua** |
| E4 | **Regras importantes não têm tela** | Prazo do banco (fixo em 6 meses), percentuais das extras (50% e 100%), tolerâncias e divisor da convenção só podem ser mudados direto no banco de dados | Tela "Regras de horas" completa, com explicação de cada campo |
| E5 | **Banco de horas e Horas extras não batem à primeira vista** | Horas extras mostra só as extras do mês (ex.: +8h34). Banco de horas mostra o saldo acumulado, já descontando atrasos e faltas (ex.: −0h26). Os dois estão certos, mas nenhuma tela explica a diferença | Ver a seção 3 |

### Médios

| # | Problema | Correção |
|---|---|---|
| E6 | Funcionário com batidas mas **sem jornada** naquele período aparece com "Horas trabalhadas 0h00" e "—" em todos os dias | Mostrar as horas trabalhadas mesmo sem jornada, com o alerta "Cadastre a jornada para calcular extras e banco" |
| E7 | O recálculo automático cobre só os últimos 7 dias, de madrugada. Batidas que o tablet mandou atrasadas (sem internet), ou mudanças mais antigas, ficam sem recalcular | Recalcular na hora quando chega uma batida de dia que já passou. Botão "Recalcular" também na tela de Banco de horas, para a empresa toda |
| E8 | O Fechamento lista sempre 7 meses, a partir de junho, mesmo antes de a empresa usar o sistema | Começar no primeiro mês com batidas, para não correr o risco de "fechar" mês vazio |
| E9 | O reflexo das extras no DSR só tinha a conta de 1/6 | **Corrigido na Etapa 3.** O 1/6 é o que a Portaria MTE 2.041/2026 (art. 11 §7º) define, então não estava errado. Virou uma opção nas regras: 1/6 (padrão) ou extras ÷ dias úteis × domingos e feriados (Súmula 172 TST), para ficar igual à conta do contador |
| E10 | Texto desatualizado na Adequação ("em breve, no cálculo das horas"), mas as regras já são usadas | Corrigir o texto |
| E11 | O Banco de horas diz "Atualizado toda madrugada" sem dizer até quando | Mostrar "Atualizado até ontem (dd/mm)" |

### Pequenos

- E12: um teste automático antigo está desatualizado. Falta o alerta de hora extra em turno que passa da meia-noite.
- E13: a ferramenta do banco de dados (Supabase CLI) tem versão nova (3.5).

## 3. Banco de horas × Horas extras: como sincronizar

**Hoje:** as duas telas usam o mesmo cálculo diário, mas mostram coisas diferentes e não se ligam:

- **Horas extras**: só o mês escolhido, só as horas a mais, em valor bruto;
- **Banco de horas**: o saldo de toda a história, com extras menos atrasos menos faltas, sem escolher mês.

**Proposta: uma conta única, mostrada igual em todo lugar.**

1. **Tela nova "Horas do mês"** (substitui as duas abas, ou fica no lugar de Horas extras). Para cada funcionário, no mês escolhido, a conta aparece aberta:

   | Trabalhadas | Previstas | Extras | Atrasos | Faltas | Abonos | **Saldo do mês** | Banco acumulado | Valor estimado |
   |---|---|---|---|---|---|---|---|---|
   | 172h | 168h | +8h34 | −1h00 | −8h00 | +0h00 | **−0h26** | +12h10 | R$ … |

   A frase da conta fica escrita na tela: "8h34 de extras − 1h00 de atrasos − 8h00 de falta = −0h26, que foram para o banco de horas".

2. **Os mesmos números** na pasta do funcionário (Batidas), no Banco de horas, no Fechamento (PDF) e no Meu ponto, todos vindos da mesma consulta.
3. **Links cruzados:** clicar no saldo abre o extrato do banco; clicar nas extras abre os dias com extra.
4. **Regras numa tela só:** banco, pagar ou misto; prazo; percentuais; tolerâncias.
5. **Extras em folga ou feriado** hoje entram no banco 1 para 1. Algumas convenções mandam contar em dobro: vira uma opção nas regras.

## 4. A escala tem IA?

**Não.** O botão "Gerar escala automática" usa um **algoritmo de regras fixas**, escrito no próprio sistema:

- completa as folgas que faltam em cada semana (1 até 15/12/2026, 2 a partir de 16/12/2026);
- reveza os domingos: no comércio, cada um folga 1 domingo a cada 3 semanas, desencontrado dos colegas;
- coloca as outras folgas nos dias com menos gente de folga, para não faltar pessoal, de preferência emendando folgas;
- nunca passa de 6 dias seguidos de trabalho;
- não mexe nas folgas marcadas à mão nem em dias que já passaram.

**Pontos positivos:** é previsível, sempre segue a EC 141 e não tem custo por uso.

**O que a IA poderia acrescentar (opcional):** um "assistente de escala" para pedidos em linguagem normal, como "a Maria não pode domingo", "o João prefere folgar sábado" ou "preciso de 3 pessoas na sexta". A IA monta a proposta e o mesmo verificador da EC 141 confere antes de salvar. Isso tem custo por uso (API de IA). **Decisão sua.**

Outros lugares onde a IA ajudaria e justificaria o nome **Ponto.IA**:

- perguntas do dono ("quem mais fez extra este mês?");
- detecção de batida suspeita;
- aviso de banco de horas que vai vencer, com sugestão de folga;
- resumo automático do mês para o contador.

## 5. Design: diagnóstico e proposta

| # | Hoje | Proposta |
|---|---|---|
| D1 | **17 abas em duas linhas de botões** no topo: ocupam quase 1/5 da tela e, no celular, viram uma rolagem lateral escondida | **Menu lateral agrupado** e recolhível: **Dia a dia** (Visão geral, Batidas, Escala, Atestados) · **Horas** (Horas do mês, Banco de horas, Fechamento) · **Pessoas** (Funcionários, Equipe) · **Configurações** (Filiais, Tablets, Feriados, Regras e EC 141, Notificações, WhatsApp, Aparência). No celular, gaveta lateral e barra inferior com 4 atalhos |
| D2 | **A cor da empresa pinta o painel inteiro** (tudo laranja-marrom na padaria) | Painel com **cores neutras e profissionais** (cinza-azulado com o azul do Ponto.IA). A cor da empresa fica no logo, no login, no tablet e no Meu ponto |
| D3 | **Visão geral pobre**: só 4 números | **Central do dia**: quem está trabalhando, quem atrasou e quem faltou agora; pendências (atestados para aprovar, dias incompletos, extras acima do limite, banco vencendo); gráficos simples da semana. Junta com a Fase 5 |
| D4 | Cabeçalhos diferentes em cada tela: umas com ícone, outras sem, e a escolha do mês em lugares diferentes | Um cabeçalho padrão: título, descrição, ações e período sempre no mesmo lugar |
| D5 | **Página do funcionário gigante**, com 8 blocos empilhados | **Abas**: Dados · Jornada · Salário · Acesso e WhatsApp · Foto e LGPD · PIN |
| D6 | Tabelas com cabeçalhos coloridos (verde, laranja, azul, vermelho), sem ordenar, buscar ou exportar | Tabela padrão discreta, com ordenação, busca e exportação para planilha. Situações em selos ("Falta", "Incompleto", "Folga") |
| D7 | Fechamento com 7 cartões grandes e botões enormes | Lista compacta em linha do tempo, com o status de cada mês |
| D8 | "0h00" em tudo quando falta cadastro, sem orientar | Telas vazias que dizem o que fazer ("Cadastre a jornada para começar o cálculo") |
| D9 | Hierarquia fraca: textos auxiliares claros e números pouco destacados | Tamanhos de letra padronizados, números em destaque e contraste conferido para acessibilidade |

## 6. Plano em etapas

Cada etapa segue o mesmo processo: implementar, testar, fazer commit e publicar com a sua autorização.

1. **Etapa 1: correções de cálculo** (E1, E3, E4, E6, E7, E8, E10, E11). É a mais importante, porque garante que os números estão certos. **Concluída em 04/12/2026** (migration 023):
   - o cálculo começa na primeira batida da empresa, com data ajustável, e respeita a admissão;
   - "Misto" removido;
   - tela de regras completa, e salvar recalcula os últimos 2 meses;
   - batida atrasada recalcula o dia na hora;
   - botão "Recalcular todos";
   - fechamento só lista meses desde o início;
   - a pasta do funcionário mostra as horas trabalhadas fora do cálculo.
2. **Etapa 2: tratamento de batidas** (E2). O RH inclui ou desconsidera batidas com motivo, a mudança aparece marcada no espelho, e o funcionário pode pedir a correção pelo Meu ponto. **Concluída em 04/12/2026** (migration 024):
   - a batida original nunca muda; a correção é um registro à parte (`marcacoes_ajustes`, só inserção) com motivo obrigatório e decisão separada (aprovada, recusada, cancelada);
   - dono/admin/RH corrigem na pasta do funcionário e a correção vale na hora; a do gestor fica pendente até o RH aprovar;
   - o funcionário pede pelo Meu ponto (últimos 30 dias, até 10 pedidos abertos), o RH recebe aviso e aprova ou recusa em Atestados;
   - o cálculo (banco de horas, extras, faltas) usa as batidas efetivas; o espelho em PDF marca (I) incluída e (D) desconsiderada;
   - pedidos pendentes aparecem nas pendências do fechamento; mês fechado não aceita correção.
3. **Etapa 3: horas sincronizadas** (E5, E9). Atenção: a pasta do funcionário (Batidas → nome) ainda faz um cálculo próprio, separado do cálculo oficial. Ela vai passar a ler o cálculo oficial (`apuracao_diaria`), igual ao banco, às extras, ao fechamento e ao Meu ponto. Tela "Horas do mês", a mesma conta em todas as telas, links cruzados e DSR correto. **Concluída em 04/12/2026** (migration 025):
   - tela nova **Horas do mês** (substitui Horas extras; o endereço antigo continua funcionando), com a conta aberta de cada funcionário: extras − atrasos − faltas = saldo do mês, que entra no banco;
   - a pasta do funcionário passou a ler o cálculo oficial (`apuracao_diaria`). O cálculo próprio ficou só para a prévia do dia de hoje;
   - a mesma função (`lib/jornada/horas-mes.ts`) monta os números da tela Horas do mês, da pasta e do Meu ponto. O banco de horas e o fechamento leem o mesmo cálculo;
   - links cruzados: o saldo abre o extrato do banco, o nome e as extras abrem a pasta, e o banco de horas explica a diferença e leva para Horas do mês;
   - DSR com as duas contas (opção nas regras); dias com batida faltando ficam fora da conta e aparecem destacados.
4. **Etapa 4: redesign profissional** (D1 a D9). Menu lateral, cores neutras, componentes padrão, funcionário em abas, tabelas e celular. **Concluída em 04/12/2026:**
   - cores da logo do Ponto.IA no painel; a cor da empresa ficou no login, no tablet e no Meu ponto (D2);
   - menu lateral fixo agrupado (Dia a dia, Horas, Pessoas, Configurações); no celular, gaveta e 4 atalhos embaixo (D1);
   - cadastro do funcionário em 6 abas pelo endereço (`?aba=`). Cada aba carrega só o que mostra: a foto do rosto só abre (e só fica registrada no log da LGPD) na aba Foto (D5);
   - tabela padrão com busca sem acento, ordenação por coluna e "Baixar planilha" (CSV que abre no Excel), em Horas do mês e Banco de horas (D6);
   - fechamento em lista única, com o status de cada mês marcado na lateral (D7);
   - selo "Sem jornada" em Funcionários e link direto para cadastrar a jornada em Horas do mês (D8);
   - fica para a Etapa 5: a Central do dia na Visão geral (D3), junto com os indicadores.
5. **Etapa 5: Fase 5 e IA.** Central do dia, rankings, indicadores e, se você aprovar, os recursos de IA. **Concluída em 04/12/2026 (sem IA, por decisão sua):**
   - Visão geral virou a Central do dia: quem está trabalhando, no intervalo, atrasado (sem bater e quem chegou atrasado), quem não veio, de folga, de atestado ou em feriado, no fuso de cada filial;
   - "Precisa de atenção": atestados e correções para aprovar, dias com batida faltando, dias com mais de 2h de extra (CLT art. 59), banco de horas vencendo em 30 dias, tablet sem sinal e funcionário sem jornada;
   - presença dos últimos 7 dias (gráfico com detalhe ao passar o mouse e tabela para leitor de tela);
   - destaques do mês: mais horas extras, mais atrasos e mais faltas, pelo cálculo oficial.

## 7. Decisões que dependem de você

1. **"Misto"**: implementar (quantas horas por mês vão para o banco antes de começar a pagar?) ou remover a opção?
2. **Cor do painel**: neutra, com a cor da empresa só no login, no tablet e no Meu ponto (recomendado), ou manter a cor da empresa em tudo?
3. **IA**: quer o assistente de escala e as outras funções de IA (têm custo por uso)?
4. **Ordem**: começar pelas correções (recomendado: 1 → 2 → 3 → 4 → 5) ou pelo visual?
