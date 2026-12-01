# Ponto.IA — Análise dos Diferenciais (Módulos A a H)

> Documento para **aprovação antes de programar**, como pede o `PROMPT-diferenciais-ponto.md`.
> Contém: (1) análise do prompt, (2) modelo de dados ajustado, (3) regras de cálculo com exemplos
> numéricos, (4) layout do PDF mensal, (5) ordem de desenvolvimento e decisões pendentes.
> Data: 30/11/2026 · Atualizado com a **EC 141/2026**, o **Decreto 13.173/2026** e a **Portaria MTE 2.041/2026** (fim da escala 6x1).
> ⚠️ Regras trabalhistas a validar com contador/advogado e convenção coletiva.

---

## 1. Análise do prompt

### 1.0 ⚠️ Reforma da jornada — EC 141/2026 (fim da escala 6x1)

Fontes: **texto integral da EC 141/2026** (Planalto, via skill `escala-5x2-ec141` do dono do produto) e
**Portaria MTE nº 2.041/2026** (texto oficial lido, DOU 23/11/2026, ed. 219-A), que regulamenta o
**Decreto nº 13.173/2026**. A skill (escrita em 19/11/2026, antes da Portaria) traz também um script verificador
(`scripts/verificar_escala.py`) que será usado como **gabarito dos testes** do verificador do Ponto.IA.

| Período | Limite semanal | Repouso semanal | Divisor do salário-hora | Base |
|---|---|---|---|---|
| até 15/12/2026 | 44h | 1 dia (DSR) | 220 | regra anterior |
| 16/12/2026 a 15/12/2027 | **42h** | **2 dias** | **210** | Portaria art. 16, I e art. 10 §1º |
| a partir de 16/12/2027 | **40h** | **2 dias** | **200** | Portaria art. 16, II e art. 10 |

Regras oficiais que entram no motor de cálculo:
- **Limite diário de 8h** mantido (limite constitucional, art. 2º). Limite semanal/mensal aferido **na média do mês-calendário**, inclusive escalas especiais (art. 3º).
- **2 repousos de 24h** por semana, um **preferencialmente no domingo**; podem ser consecutivos e não se confundem com o intervalo de 11h entre jornadas (art. 4º, caput, §§1º–2º).
- **Regime compensatório por convenção/acordo coletivo:** média de 2 repousos/semana no mês = ⌈2 × dias do mês ÷ 7⌉ (**9** em meses de 30/31 dias, **9** em fevereiro bissexto, **8** em fevereiro comum) e **no máximo 6 dias seguidos** de trabalho (art. 4º, §§3º–4º).
- **Domingos:** comércio = repouso no domingo **1x a cada 3 semanas** (art. 5º §4º); demais atividades = **preferencialmente 1x a cada 4 semanas** (§5º); mulheres = revezamento quinzenal (§3º); a escala de domingos deve ser **organizada mensalmente em quadro sujeito à fiscalização** (§2º).
- **Trabalho em dia de repouso:** pago **em dobro**, salvo **folga compensatória na mesma semana** (art. 5º §6º).
- **Sem redução salarial**; jornadas já ≤ 40h não são reduzidas (art. 6º).
- **Turnos ininterruptos de revezamento:** 6h/dia, salvo negociação coletiva, respeitando limite semanal e 2 repousos (art. 7º).
- **12x36:** se a média mensal passar do limite semanal, compensa ou paga como extra, conforme norma coletiva (art. 8º).
- **"Hipersuficiente"** (diploma superior + remuneração ≥ 2,5 × teto do RGPS): sem controle de jornada, **mas** se a empresa controlar o ponto, valem todas as regras; 2 repousos sempre (art. 9º).
- **Divisores 210/200**; divisor mais favorável da norma coletiva/contrato é preservado (art. 10).
- **DSR (os 2 dias juntos) = 1 dia de trabalho**; reflexo das horas extras habituais = **1/6** do total da semana (art. 11, I e §7º).
- **Falta injustificada** na semana (seg–dom) perde a remuneração do repouso, **valor único**; faltas legais e férias não prejudicam; repouso e feriado no mesmo dia não acumulam (art. 12).
- **Banco de horas:** saldo acumulado **até 15/12/2026** segue a regra antiga; horas a partir de **16/12/2026** seguem os novos limites (art. 13 §5º) → o extrato precisa separar os dois períodos.
- Cláusulas coletivas com limite acima do novo ou menos de 2 repousos **perdem efeito** (art. 13).
- Revogado só o §2º do art. 58 da Portaria 671/2021; **o restante da 671 continua valendo** (arts. 19–20) → o REP-P do Ponto.IA segue válido.

**Jornada de 8h24 (42h em 5 dias):**
- **Com convenção/acordo coletivo:** **oficial** — EC 141, art. 7º: durante a 1ª etapa (até 15/12/2027) a norma coletiva pode ampliar a jornada diária para distribuir as 42h, respeitadas as 2 folgas. → opção "norma coletiva autoriza 8h24".
- **Sem norma coletiva:** só em sites de análise — liminar do STF (Min. Flávio Dino, ADIs 8041/8042, 12/11/2026), **não confirmada em fonte oficial**. → opção separada, **desligada por padrão**, marcada "confirmar com o jurídico". Sem nenhuma das duas, acima de 8h/dia é hora extra (ou compensação válida).

**Outros pontos do texto da EC (via skill):**
- **Contratos com o poder público** com mão de obra dedicada (art. 9º): a redução de horas vale no aditamento ou, de qualquer forma, até **16/10/2027**; se as 2 folgas também esperam o aditamento é **controverso** (confirmar com jurídico). Sites citam liminar com prazo de 180 dias — não confirmado.
- **Alta renda** (art. 8º): em 2026, 2,5 × teto do RGPS (R$ 8.475,55) ≈ **R$ 21.188,88** — atualizar todo ano.
- **MEI/ME/EPP** (art. 5º): transição própria **só se vier lei complementar**; hoje, mesma regra.
- **Cláusulas coletivas incompatíveis** perdem eficácia em **16/12/2026** (EC art. 3º; Portaria art. 13).
- **Data de início:** a Portaria (art. 16) fixa **16/12/2026**, o que resolve a dúvida da imprensa sobre 15/12.

**Onde a skill está desatualizada (Portaria de 23/11 tratou depois):** a skill diz que a EC não regula
comércio aos domingos, 12x36 e turnos ininterruptos — a Portaria agora regula (arts. 5º, 7º e 8º). No
verificador do Ponto.IA valem as regras da Portaria; a skill continua válida para o restante.

**Consequências para o produto:**
1. As regras passam a ter **data de vigência**: o motor aplica a regra do dia trabalhado (antes/depois de 16/12/2026 e de 16/12/2027). Um mesmo mês (dezembro/2026) terá dois regimes.
2. **Verificador de adequação à EC 141** (diferencial imediato, prazo 16/12/2026): aponta funcionários com jornada contratual acima de 42h, com menos de 2 folgas na semana, com mais de 8h/dia sem norma coletiva, mais de 6 dias seguidos de trabalho, alta renda e escalas de domingo fora da regra. Mesmas regras do `verificar_escala.py` da skill (semana, mês, salário-hora, prazos) + o que a Portaria acrescentou; os casos do script viram testes automáticos.
3. **Quadro mensal da escala de domingos** em PDF (art. 5º §2º), pronto para fiscalização.
4. Exemplos de cálculo deste documento foram refeitos para a **jornada 5x2 de 40h**, válida nas duas fases.

### 1.1 Visão geral
O prompt é **muito bom comercialmente**: PDF para a contabilidade, banco de horas, custo das extras em R$ e rankings são exatamente o que o dono de pequena/média empresa quer ver. A ordem sugerida (A → C/D → F → B → E → G → H) está correta: **sem jornada não existe cálculo**, e sem cálculo não existe PDF, banco de horas nem ranking.

### 1.2 Conferência legal (o que está certo e o que precisa de cuidado)

| Item do prompt | Base citada | Situação | Observação |
|---|---|---|---|
| Tolerância 5 min/marcação, 10 min/dia | CLT art. 58 §1º | ✅ Correto | Se passar de 10 min no dia, conta **tudo** (Súmula 366 TST), não só o excedente. |
| Intervalo intrajornada | CLT art. 71 | ✅ Correto | Desde 2017 (§4º), intervalo suprimido paga **só o tempo suprimido** com 50%, de natureza indenizatória. |
| Interjornada 11h | CLT art. 66 | ✅ Correto | Horas suprimidas são pagas como extra (OJ 355 SDI-1). |
| Hora noturna 22h–5h, 52min30s, +20% | CLT art. 73 | ✅ Correto (urbano) | **Rural é diferente** (lavoura 21h–5h, pecuária 20h–4h, +25%, sem hora reduzida). Prorrogação após 5h também é noturna (Súmula 60 II). |
| Domingo/feriado 100% | Lei 605/49, Súmula 146 TST, **Portaria 2.041 art. 5º §6º** | ⚠️ Ajustar | Repouso trabalhado é pago **em dobro**, salvo folga compensatória **na mesma semana**. A escala (Módulo B) decide isso. |
| Perda do DSR por falta injustificada | Lei 605/49 art. 6º, **Portaria 2.041 art. 12** | ✅ Correto | Perde um **valor único** (os 2 repousos valem 1 dia). O sistema **informa**; quem desconta é a folha. |
| Reflexo da extra habitual no DSR | Súmula 172 TST, **Portaria 2.041 art. 11 §7º** | ✅ Correto | Agora definido como **1/6** do total da semana. |
| 24h de descanso semanal | CLT art. 67 | ⚠️ **Mudou** | Agora são **2 repousos de 24h** por semana (EC 141, Portaria art. 4º). |
| Comércio: domingo de folga 1x a cada 3 semanas | Lei 10.101/2000, **Portaria 2.041 art. 5º §4º** | ✅ Correto | Demais atividades: preferencialmente 1x a cada **4 semanas** (§5º). |
| Mulheres: revezamento quinzenal aos domingos | CLT art. 386 | ✅ Vigente | Configurável (convenções costumam tratar). |
| Banco de horas 6 meses / 1 ano / mesmo mês | CLT art. 59 §5º, §2º, §6º | ✅ Correto | |
| Limite de 2h extras/dia | CLT art. 59 | ✅ Correto | Trabalho em **dia de folga** não é "prorrogação"; vira alerta separado. |
| 12x36 | CLT art. 59-A, **Portaria 2.041 art. 8º** | ⚠️ Faltou | Média mensal acima do limite semanal → compensa ou paga. Feriados e prorrogação noturna compensados. |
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
| `jornadas_funcionario` 🔒 | empresa_id, funcionario_id, vigente_desde, tipo (5x2/12x36/turno_revezamento/parcial/sem_controle), dias_json (por dia: entrada, intervalo, saída), carga_semanal_min, pre_assinalado, criado_por | Mudança = **nova linha** com nova data; meses fechados não mudam. Ao salvar, valida contra `regras_legais` (ex.: > 42h a partir de 16/12/2026 → bloqueia ou exige norma coletiva). |
| `regras_legais` | vigente_desde, limite_semanal_min, limite_diario_min, repousos_semana, divisor | Tabela **do sistema** (não da empresa): 44h/1/220 até 15/12/2026 · 42h/2/210 · 40h/2/200 a partir de 16/12/2027. O motor usa a linha vigente no dia trabalhado. |
| `regras_empresa` | empresa_id, vigente_desde, atividade (comercio/outras), tolerancia_marcacao_min (5), tolerancia_dia_min (10), destino_saldo (banco/pagar/misto), prazo_banco (6m/12m/mes), perc_extra_util (50), perc_extra_repouso (100), noturno_inicio/fim/perc, desconta_dsr, divisor_convencao (opcional, se mais favorável), compensacao_repousos_cct (sim/não), regra_8h24_stf (desligada) | Substitui o `config_regras` solto; também tem data de vigência. |
| `tratamentos` 🔒 | empresa_id, funcionario_id, data, tipo (atestado/abono/licenca/inclusao_marcacao/desconsiderar), minutos ou dia_inteiro, hora (inclusão), motivo, anexo_path, status (pendente/aprovado/recusado), autor_id, aprovado_por | **Lacuna do prompt.** Marcação original nunca muda. |
| `apuracao_diaria` | empresa_id, funcionario_id, data, previsto_min, trabalhado_min, extra50_min, extra100_min, noturno_min, devido_min, atraso_min, intervalo_min, interjornada_min, falta (nao/justificada/injustificada), dsr_perdido, alertas_json, regra_versao, calculado_em, fechado | Recalculável até o fechamento; `unique(funcionario_id, data)`. |

### Fase 2 — Banco de horas e extras (Módulos C e D)
| Tabela | Campos principais | Observações |
|---|---|---|
| `banco_horas_lancamentos` 🔒 | empresa_id, funcionario_id, data, minutos (+/−), tipo (credito/debito/compensacao/vencimento/pagamento/ajuste), origem (apuracao_id/tratamento_id), regime (ate_15_12_2026/novo), vence_em, motivo, autor_id | Extrato = soma dos lançamentos. Saldo de antes de 16/12/2026 fica separado (Portaria art. 13 §5º). Vencimento gera lançamento de "pagamento". |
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

**Cenário dos exemplos (jornada 5x2 — EC 141/2026):** comércio, **40h semanais**, válida nas duas fases da transição:
seg–sex **08:00–12:00 / 13:00–17:00** (8h/dia), **sábado e domingo = os 2 repousos**.
Tolerância 5 min/marcação e 10 min/dia · extras 50% (útil) e 100%/dobro (dia de repouso ou feriado) ·
salário mensal R$ 2.100,00 → **salário-hora = 2.100 ÷ 210 = R$ 10,00** (divisor da fase de 42h, Portaria art. 10 §1º;
a partir de 16/12/2027: 2.100 ÷ 200 = R$ 10,50).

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
Marcações: 08:00 · 12:00 · 13:00 · 15:00 → **6h00**. Previsto no domingo = 0 (é um dos 2 repousos).
- **Sem folga compensatória na mesma semana:** pago **em dobro** (Portaria art. 5º §6º) = 6 × R$ 10 × 2 = **R$ 120,00**.
- **Com folga compensatória na mesma semana** marcada na escala (ex.: folga na quarta): sem dobra; o funcionário continua com 2 repousos na semana.
- **Alertas:** "trabalho em dia de repouso" e checagem "1 domingo de repouso a cada 3 semanas" (comércio).

### Exemplo 5 — Falta com atestado (quinta)
Sem marcações + tratamento **"atestado médico – 1 dia"** aprovado (foto anexada).
- Previsto 8h · trabalhado 0 · **abonado 8h** → saldo **0**.
- Falta **justificada**: DSR mantido, **não entra no ranking negativo**.

### Exemplo 5b — Falta sem justificativa (sexta)
Sem marcações e sem tratamento.
- Saldo **−8h00**, falta **injustificada**.
- Perde a remuneração do repouso da semana — **valor único** equivalente a **1 dia de trabalho** (os 2 repousos juntos valem 1 dia; Portaria arts. 11, I e 12) = **8h00**.
- Impacto informado à contabilidade: −16h00 (≈ **R$ 160,00** com salário-hora R$ 10). O sistema **informa**; o desconto é feito na folha.

### Exemplo 7 — Reflexo das extras no repouso (Portaria art. 11 §7º)
Semana com 1h32 (ter) + 0h40 (qui) de extras habituais = 2h12 = 2,2h × R$ 15 (hora + 50%) = R$ 33,00.
Reflexo no repouso = **1/6** de R$ 33,00 = **R$ 5,50** (informado à contabilidade).

### Exemplo 8 — Dezembro/2026 com dois regimes
- **01 a 15/12:** limite 44h, 1 repouso, divisor 220.
- **16 a 31/12:** limite 42h, **2 repousos**, divisor 210.
O motor aplica a regra **do dia trabalhado**; o espelho e o PDF mostram a troca de regime no meio do mês.
Banco de horas: créditos até 15/12 ficam no saldo "regime anterior"; a partir de 16/12, no saldo "novo regime".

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
**Anexo novo (EC 141):** "Quadro de escala de revezamento — domingos" do mês, por filial (Portaria art. 5º §2º), pronto para a fiscalização.

Junto com o PDF: planilha (Excel/CSV) com os mesmos totais e, depois, arquivos de importação para
Domínio, Alterdata, Fortes e Questor (cada sistema tem layout próprio — fazer sob demanda dos clientes).

---

## 5. Ordem de desenvolvimento proposta

| Fase | Módulos | Entrega principal | Estimativa* |
|---|---|---|---|
| 1 | **A** + tratamentos + feriados + **adequação EC 141** | Regras com vigência (44h → 42h → 40h), jornada do funcionário com validação, horário da filial, atestados/abonos, **verificador de adequação à EC 141**, **apuração diária automática** (motor testado com os exemplos acima) | 4–5 sessões |
| 2 | **C + D** | Banco de horas (extrato, vencimentos), horas extras por percentual e custo em R$, alerta 30 min antes do limite | 3 sessões |
| 3 | **F** | **PDF mensal + planilha**, envio por e-mail (Resend), fechamento do mês, perfil contador | 3–4 sessões |
| 4 | **B** | Escala de folgas com **2 repousos/semana**, gerador automático, calendário, regras de domingo (3 semanas comércio / 4 semanas demais), **quadro mensal para fiscalização** | 3 sessões |
| 5 | **E** | Rankings (pontualidade, atrasos, faltas) e indicadores | 1–2 sessões |
| 6 | **G** | WhatsApp (UAZAPI via adaptador), cartões, opt-in, fila e log | 2–3 sessões |
| 7 | **H** | Portal do funcionário (banco, folgas, assinatura do espelho, atestado pelo app) | 3–4 sessões |

\* "Sessão" = um bloco de trabalho como os que fizemos até aqui.

## 6. Decisões pendentes (do dono do produto)
1. **Padrão do saldo positivo:** banco de horas, pagar como extra ou misto? (vira o padrão para novos clientes; cada empresa pode mudar)
2. **WhatsApp:** seguir com a **UAZAPI** (como no prompt, com o aviso de risco) usando o adaptador, ou já mirar a **API oficial da Meta**?
3. **Agendador:** usar o **pg_cron do Supabase** (sem custo) para as tarefas automáticas? (recomendado)
4. **E-mail (Resend):** criar a conta para o envio do PDF à contabilidade (necessário na Fase 3).
5. **Validação jurídica:** revisar estas regras com um contador antes do primeiro cliente pagante — em especial a regra transitória de 8h24 (liminar do STF, não confirmada em fonte oficial) e o critério do DSR (1/6 da Portaria × entendimentos sindicais).
6. **Prazo comercial:** a EC 141 vale a partir de **16/12/2026**. Priorizar o verificador de adequação na Fase 1 dá um argumento de venda imediato.
