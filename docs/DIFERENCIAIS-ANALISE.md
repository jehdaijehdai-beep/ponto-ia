# Ponto.IA — Análise dos Diferenciais (Módulos A a H)

> Documento para **aprovação antes de programar**, como pede o `PROMPT-diferenciais-ponto.md`.
> Contém: (1) análise do prompt, (2) modelo de dados ajustado, (3) regras de cálculo com exemplos
> numéricos, (4) layout do PDF mensal, (5) ordem de desenvolvimento e decisões pendentes.
> Data: 30/11/2026 · ⚠️ Regras trabalhistas a validar com contador/advogado e convenção coletiva.

---

## 1. Análise do prompt

### 1.1 Visão geral
O prompt é **muito bom comercialmente**: PDF para a contabilidade, banco de horas, custo das extras em R$ e rankings são exatamente o que o dono de pequena/média empresa quer ver. A ordem sugerida (A → C/D → F → B → E → G → H) está correta: **sem jornada não existe cálculo**, e sem cálculo não existe PDF, banco de horas nem ranking.

### 1.2 Conferência legal (o que está certo e o que precisa de cuidado)

| Item do prompt | Base citada | Situação | Observação |
|---|---|---|---|
| Tolerância 5 min/marcação, 10 min/dia | CLT art. 58 §1º | ✅ Correto | Se passar de 10 min no dia, conta **tudo** (Súmula 366 TST), não só o excedente. |
| Intervalo intrajornada | CLT art. 71 | ✅ Correto | Desde 2017 (§4º), intervalo suprimido paga **só o tempo suprimido** com 50%, de natureza indenizatória. |
| Interjornada 11h | CLT art. 66 | ✅ Correto | Horas suprimidas são pagas como extra (OJ 355 SDI-1). |
| Hora noturna 22h–5h, 52min30s, +20% | CLT art. 73 | ✅ Correto (urbano) | **Rural é diferente** (lavoura 21h–5h, pecuária 20h–4h, +25%, sem hora reduzida). Prorrogação após 5h também é noturna (Súmula 60 II). |
| Domingo/feriado 100% | Lei 605/49, Súmula 146 TST | ⚠️ Ajustar | Só é 100% se **não houver folga compensatória** na semana. A escala (Módulo B) decide isso. |
| Perda do DSR por falta injustificada | Lei 605/49 art. 6º | ✅ Correto | Configurável; o sistema **informa**, quem desconta é a folha/contabilidade. |
| Reflexo da extra habitual no DSR | Súmula 172 TST | ✅ Correto | |
| 24h de descanso semanal | CLT art. 67 | ✅ Correto | |
| Comércio: domingo de folga 1x a cada 3 semanas | Lei 10.101/2000 art. 6º, p. único | ✅ Correto | |
| Mulheres: revezamento quinzenal aos domingos | CLT art. 386 | ✅ Vigente | Configurável (convenções costumam tratar). |
| Banco de horas 6 meses / 1 ano / mesmo mês | CLT art. 59 §5º, §2º, §6º | ✅ Correto | |
| Limite de 2h extras/dia | CLT art. 59 | ✅ Correto | Trabalho em **dia de folga** não é "prorrogação"; vira alerta separado. |
| 12x36 | CLT art. 59-A | ⚠️ Faltou | Feriados e prorrogação noturna já são considerados compensados; precisa de regra própria. |
| Pré-assinalação do intervalo | CLT art. 74 §2º | ⚠️ Faltou | Estava no prompt original; o cálculo precisa aceitar intervalo pré-assinalado. |

### 1.3 Lacunas do prompt (precisam entrar)
1. **Atestados, abonos e marcação esquecida ("tratamentos")** não estão na lista de tabelas, mas são **obrigatórios** para separar falta justificada de injustificada e para listar pendências no PDF. → Entram na Fase 1.
2. **Feriados nacionais/estaduais/municipais**: o prompt fala só em "dias especiais" da filial. Precisamos da base de feriados (com móveis: Sexta-feira Santa; Carnaval e Corpus Christi são **ponto facultativo** nacional, mas feriado em muitos municípios).
3. **`empresa_id` em todas as tabelas novas**: o prompt omite em várias. No Ponto.IA é regra: toda tabela tem `empresa_id` + RLS + teste de isolamento.
4. **Fechamento do mês trava a apuração**: depois de fechado, nada recalcula; ajustes viram lançamentos no mês seguinte (o prompt já pede "sem recalcular meses fechados" para jornada — vale para tudo).
5. **Agendador de tarefas**: o PDF automático no dia 1º, o fechamento dos dias (faltas só existem depois que o dia acaba) e o alerta "30 min antes das 2h extras" exigem tarefas agendadas. A Vercel gratuita só roda 1 vez por dia → usar o **agendador do próprio Supabase (pg_cron)**, sem custo extra.
6. **E-mail**: envio do PDF para a contabilidade depende do **Resend** (já previsto no plano, ainda não configurado).

### 1.4 Segurança e LGPD
| Ponto | Risco | Como tratar |
|---|---|---|
| `salario_hora` (custo das extras) | Dado financeiro pessoal | Opcional; visível **só para dono/admin/RH** (gestor não vê); coluna protegida como o CPF. |
| WhatsApp do funcionário | Dado pessoal + consentimento | Opt-in registrado (igual ao termo de imagem), opção de sair, histórico imutável. |
| **UAZAPI** | Não é a API oficial da Meta: risco de **bloqueio do número**; é um terceiro recebendo nomes e horários (operador LGPD) | O próprio prompt já prevê o aviso. Proposta: integração por **"adaptador"** — o sistema fala com uma interface única, e a UAZAPI é só uma implementação. Trocar para a API oficial depois não exige refazer nada. Token da instância guardado no **Vault**, nunca em texto. |
| Mensagens e PDFs | Vazamento por link | Comprovantes/PDF por **link com validade** (já fazemos assim com as fotos); nunca CPF completo ou foto no WhatsApp. |
| Portal do contador | Acesso a várias empresas | Reaproveitar o que já existe: um usuário com vínculo em várias empresas, com **novo perfil "contador" somente leitura** (2FA obrigatório). Não criar um login paralelo. |
| Rankings | Assédio moral / discriminação | Só dono/RH/gestor veem; atestados, licenças e afastamentos legais **nunca** entram no ranking negativo. |

### 1.5 Conflitos com o que já existe
- Nenhum conflito grave. O "escalas" do prompt original é **substituído** por `jornadas_funcionario` + `escala_folgas` (mais completo).
- O WhatsApp (Módulo G) **não substitui** o push que já funciona: vira mais um canal, com o push como alternativa se o WhatsApp falhar (o prompt já pede esse fallback).

---

## 2. Modelo de dados ajustado

Regras para todas as tabelas: `empresa_id` + RLS por filial + auditoria + teste pgTAP de isolamento.
Tabelas marcadas com 🔒 são **somente inserção** (histórico que não se altera).

### Fase 1 — Jornada, calendário e apuração (Módulo A)
| Tabela | Campos principais | Observações |
|---|---|---|
| `horarios_funcionamento` | empresa_id, filial_id, dia_semana (0–6), abre, fecha, intervalo_inicio, intervalo_fim | Modelo para sugerir jornadas e alertar trabalho fora do horário. |
| `feriados` | empresa_id (nulo = nacional), uf, municipio_ibge, filial_id, data, descricao, tipo (feriado/facultativo) | Base nacional carregada pelo sistema + feriados locais da empresa. |
| `dias_especiais` | empresa_id, filial_id, data, tipo (especial/fechado), abre, fecha, descricao | Black Friday, inventário etc. |
| `jornadas_funcionario` 🔒 | empresa_id, funcionario_id, vigente_desde, tipo (semanal/12x36/parcial), dias_json (por dia: entrada, intervalo, saída), carga_semanal_min, pre_assinalado, criado_por | Mudança = **nova linha** com nova data; meses fechados não mudam. |
| `regras_empresa` | empresa_id, tolerancia_marcacao_min (5), tolerancia_dia_min (10), destino_saldo (banco/pagar/misto), prazo_banco (6m/12m/mes), perc_extra_util (50), perc_extra_domingo (100), noturno_inicio/fim/perc, desconta_dsr, regra_domingo_comercio, regra_domingo_mulheres | Substitui o `config_regras` solto por campos validados. |
| `tratamentos` 🔒 | empresa_id, funcionario_id, data, tipo (atestado/abono/licenca/inclusao_marcacao/desconsiderar), minutos ou dia_inteiro, hora (inclusão), motivo, anexo_path, status (pendente/aprovado/recusado), autor_id, aprovado_por | **Lacuna do prompt.** Marcação original nunca muda. |
| `apuracao_diaria` | empresa_id, funcionario_id, data, previsto_min, trabalhado_min, extra50_min, extra100_min, noturno_min, devido_min, atraso_min, intervalo_min, interjornada_min, falta (nao/justificada/injustificada), dsr_perdido, alertas_json, regra_versao, calculado_em, fechado | Recalculável até o fechamento; `unique(funcionario_id, data)`. |

### Fase 2 — Banco de horas e extras (Módulos C e D)
| Tabela | Campos principais | Observações |
|---|---|---|
| `banco_horas_lancamentos` 🔒 | empresa_id, funcionario_id, data, minutos (+/−), tipo (credito/debito/compensacao/vencimento/pagamento/ajuste), origem (apuracao_id/tratamento_id), vence_em, motivo, autor_id | Extrato = soma dos lançamentos. Vencimento gera lançamento de "pagamento". |
| `funcionarios` (+campos) | salario_hora (protegido), whatsapp, whatsapp_optin_em | salario_hora visível só para dono/admin/RH. |

### Fase 3 — Fechamento e contabilidade (Módulo F)
| Tabela | Campos principais | Observações |
|---|---|---|
| `fechamentos_mensais` | empresa_id, filial_id (nulo = empresa toda), competencia, status (rascunho/gerado/enviado), pdf_path, planilha_path, hash, gerado_em, enviado_em, gerado_por | PDF em armazenamento privado; QR Code valida pelo hash (como o comprovante). |
| `contabilidades` | id, nome, email, whatsapp | O escritório. |
| `contabilidade_empresas` | contabilidade_id, empresa_id, envio_automatico | Quais clientes o escritório atende. |
| `usuarios_empresas` (+perfil) | perfil **contador** (somente leitura de relatórios/arquivos) | Reaproveita login, 2FA e RLS. |
| `envios_log` 🔒 | empresa_id, fechamento_id, canal (email/whatsapp), destino, status, erro, enviado_em | Histórico de envios. |

### Fase 4 — Escala de folgas (Módulo B)
| Tabela | Campos principais |
|---|---|
| `escala_folgas` | empresa_id, funcionario_id, data, tipo (folga_fixa/rotativa/domingo/compensacao), origem (manual/gerador), criado_por |
| `escala_trocas` 🔒 | empresa_id, funcionario_id, data_de, data_para, motivo, autor_id, criado_em |

### Fase 6 — WhatsApp (Módulo G)
| Tabela | Campos principais |
|---|---|
| `whatsapp_config` | empresa_id, provedor (uazapi/meta), instancia, segredo no **Vault**, numero, status_conexao, ativo |
| `whatsapp_mensagens` | empresa_id, destino (mascarado no painel), tipo, modelo, status, tentativas, erro, enviado_em, entregue_em, lido_em |
| `consentimentos` (+tipo) | novo tipo `whatsapp` (já temos a tabela de consentimentos imutável) |

---

## 3. Regras de cálculo com exemplos numéricos

**Cenário dos exemplos:** comércio, jornada de 44h:
seg–sex **08:00–12:00 / 13:00–17:00** (8h), sáb **08:00–12:00** (4h), domingo = DSR.
Tolerância 5 min/marcação e 10 min/dia · extras 50% (útil) e 100% (domingo/feriado) · salário-hora R$ 10,00 (só para o custo estimado).

**Ordem do cálculo de cada dia:**
1. Pega as marcações do dia (+ inclusões aprovadas, − desconsideradas).
2. Pega a jornada vigente naquela data, feriados e a escala de folgas.
3. Calcula o desvio de cada marcação em relação à jornada.
4. Se **cada** desvio ≤ 5 min **e** a soma ≤ 10 min → o dia vale o previsto (saldo 0).
   Senão → conta **tudo** (Súmula 366).
5. Classifica o saldo: positivo = extra (50% ou 100%) → banco ou pagamento (regra da empresa);
   negativo = atraso/saída antecipada → débito no banco ou desconto.
6. Confere intervalo (art. 71), interjornada (art. 66), noturno (art. 73) e gera alertas.

### Exemplo 1 — Dia normal (segunda)
| Marcação | Jornada | Desvio |
|---|---|---|
| 08:03 | 08:00 | +3 (atraso) |
| 12:00 | 12:00 | 0 |
| 13:01 | 13:00 | +1 |
| 17:04 | 17:00 | +4 |

Trabalhado: 3h57 + 4h03 = **8h00**. Desvios todos ≤ 5 e soma 8 ≤ 10 → **saldo 0**. Intervalo 1h01 ✓.
**Resultado:** dia normal, nada a lançar.

### Exemplo 2 — Dia com hora extra (terça)
Marcações: 07:58 · 12:00 · 13:00 · **18:30**
Trabalhado: 4h02 + 5h30 = **9h32**. Desvio da saída = 90 min (> 10) → conta tudo: **extra 1h32 (50%)**.
- **Alerta preventivo:** às **18:28** o funcionário chega a 9h30 trabalhadas = faltam 30 min para o limite de 2h extras (10h no dia) → aviso no app/WhatsApp do dono.
- Se a empresa usa **banco de horas**: crédito **+1h32**, vence em 6 meses (acordo individual) ou 12 meses (coletivo).
- Se a empresa **paga**: 1h32 = 1,533h × R$ 10 × 1,5 = **R$ 23,00**.

### Exemplo 3 — Dia com atraso (quarta)
Marcações: **08:25** · 12:00 · 13:00 · 17:00
Trabalhado: 3h35 + 4h00 = **7h35**. Desvio 25 min (> 10) → **atraso 25 min**, saldo **−0h25**.
- Banco: débito **−0h25** · ou desconto de 0,417h × R$ 10 = **R$ 4,17**.
- Ranking: +1 atraso, +25 min.

### Exemplo 4 — Domingo trabalhado (comércio)
Marcações: 08:00 · 12:00 · 13:00 · 15:00 → **6h00**. Previsto no domingo = 0 (é o DSR).
- **Sem folga compensatória na semana:** 6h a **100%** = 6 × R$ 10 × 2 = **R$ 120,00** (ou crédito de 6h no banco, se a convenção permitir).
- **Com folga compensatória** marcada na escala (ex.: folga na quarta seguinte): o domingo vira dia normal de 6h e **não** há 100%.
- **Alertas:** "trabalho em dia de folga" e checagem da regra "1 domingo de folga a cada 3 semanas".

### Exemplo 5 — Falta com atestado (quinta)
Sem marcações + tratamento **"atestado médico – 1 dia"** aprovado (foto anexada).
- Previsto 8h · trabalhado 0 · **abonado 8h** → saldo **0**.
- Falta **justificada**: DSR mantido, **não entra no ranking negativo**.

### Exemplo 5b — Falta sem justificativa (sexta)
Sem marcações e sem tratamento.
- Saldo **−8h00**, falta **injustificada**.
- Se a regra "perde DSR" estiver ligada: perde também o domingo da semana = 44h ÷ 6 = **7h20**.
- Impacto informado à contabilidade: −15h20 (≈ **R$ 153,33** com salário-hora R$ 10). O sistema **informa**; o desconto é feito na folha.

### Exemplo 6 — Adicional noturno (bônus)
Jornada noturna: 22:00–01:00 / 02:00–05:00 → 6h de relógio.
Horas noturnas reduzidas: 6h × 60 ÷ 52,5 = **6h51min** · adicional de 20% sobre essas horas.
Se ficar até 06:00, a hora 05:00–06:00 também é noturna (prorrogação, Súmula 60).

---

## 4. Layout do PDF mensal para a contabilidade

```
┌──────────────────────── PÁGINA 1 — CAPA ────────────────────────┐
│ [LOGO]  PADARIA AURORA LTDA · CNPJ 11.222.333/0001-81             │
│ Filial: todas            Competência: NOVEMBRO/2026               │
│ Gerado em 01/12/2026 06:00                                        │
│                                                                   │
│ Código de verificação: 7f3a…c91e            [QR CODE]             │
│ Valide em: ponto-ia…/fechamento/7f3a…                            │
└───────────────────────────────────────────────────────────────────┘
┌──────────────────── PÁGINA 2 — RESUMO GERAL ─────────────────────┐
│ Funcionários: 20   Horas trabalhadas: 3.412h   Previstas: 3.520h │
│ Extras 50%: 46h20   Extras 100%: 12h00   Noturno: 0h             │
│ Horas devidas: 18h40   Faltas: 3 just. / 2 injust.   Atrasos: 31  │
│ Banco de horas (empresa): +84h10   Custo estimado das extras: R$ 1.210│
└───────────────────────────────────────────────────────────────────┘
┌──────────── PÁGINA 3 — TABELA POR FUNCIONÁRIO (paisagem) ────────┐
│ Nome | CPF | Cargo | Prev | Trab | Ext50 | Ext100 | Not | Devidas │
│ | Faltas J/I | Atrasos | Banco ant | Mov | Atual | DSR desc.     │
│ (uma linha por pessoa; totais no rodapé)                          │
└───────────────────────────────────────────────────────────────────┘
┌──────── PÁGINAS 4+ — ESPELHO INDIVIDUAL (1 por funcionário) ─────┐
│ João Pereira da Silva · CPF ***.982.247-** · Padeiro · Matriz     │
│ Jornada: seg–sex 08–12/13–17, sáb 08–12                           │
│ Dia  | Ent | S.alm | V.alm | Saída | Trab | Extra | Dev | Ocorrência│
│ 01 dom  — folga (DSR)                                             │
│ 02 seg 08:03 12:00 13:01 17:04  8h00   —     —                     │
│ 03 ter 07:58 12:00 13:00 18:30  9h32  1h32   —                     │
│ 05 qui   —     —     —     —     —     —     —   Atestado médico  │
│ 13 sex 08:00 12:00 13:00 17:05* 8h05   —     —   *inclusão aprovada│
│ Totais · Banco: anterior +2h10, movimento +1h32, atual +3h42      │
│ Assinatura: ______________  (ou "Assinado eletronicamente em …")  │
└───────────────────────────────────────────────────────────────────┘
┌───────────────── RANKINGS DO MÊS + PENDÊNCIAS ───────────────────┐
│ Mais pontuais 🏅 · Mais atrasos · Mais faltas injustificadas      │
│ Pendências: 4 marcações faltando · 2 ajustes não aprovados ·      │
│ 5 espelhos não assinados                                          │
│ Rodapé: Marcações originais preservadas · REP-P · Portaria 671/2021│
└───────────────────────────────────────────────────────────────────┘
```
Junto com o PDF: planilha (Excel/CSV) com os mesmos totais e, depois, arquivos de importação para
Domínio, Alterdata, Fortes e Questor (cada sistema tem layout próprio — fazer sob demanda dos clientes).

---

## 5. Ordem de desenvolvimento proposta

| Fase | Módulos | Entrega principal | Estimativa* |
|---|---|---|---|
| 1 | **A** + tratamentos + feriados | Jornada do funcionário, horário da filial, atestados/abonos, **apuração diária automática** (motor de cálculo testado com os exemplos acima) | 4–5 sessões |
| 2 | **C + D** | Banco de horas (extrato, vencimentos), horas extras por percentual e custo em R$, alerta 30 min antes do limite | 3 sessões |
| 3 | **F** | **PDF mensal + planilha**, envio por e-mail (Resend), fechamento do mês, perfil contador | 3–4 sessões |
| 4 | **B** | Escala de folgas, gerador automático, calendário, regras de domingo | 3 sessões |
| 5 | **E** | Rankings (pontualidade, atrasos, faltas) e indicadores | 1–2 sessões |
| 6 | **G** | WhatsApp (UAZAPI via adaptador), cartões, opt-in, fila e log | 2–3 sessões |
| 7 | **H** | Portal do funcionário (banco, folgas, assinatura do espelho, atestado pelo app) | 3–4 sessões |

\* "Sessão" = um bloco de trabalho como os que fizemos até aqui.

## 6. Decisões pendentes (do dono do produto)
1. **Padrão do saldo positivo:** banco de horas, pagar como extra ou misto? (vira o padrão para novos clientes; cada empresa pode mudar)
2. **WhatsApp:** seguir com a **UAZAPI** (como no prompt, com o aviso de risco) usando o adaptador, ou já mirar a **API oficial da Meta**?
3. **Agendador:** usar o **pg_cron do Supabase** (sem custo) para as tarefas automáticas? (recomendado)
4. **E-mail (Resend):** criar a conta para o envio do PDF à contabilidade (necessário na Fase 3).
5. **Validação jurídica:** revisar estas regras com um contador antes do primeiro cliente pagante.
