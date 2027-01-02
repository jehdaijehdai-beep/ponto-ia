# Plano: batida pelo celular com confirmação por digital

Data: 02/01/2027. Situação: **Fases 1, 2 e 3 prontas** (02/01/2027). Batida offline no celular fica para depois.

## 1. Resumo em poucas linhas

- O funcionário passa a poder **bater o ponto pelo próprio celular**, dentro do **Meu ponto** (que hoje só serve para consultar e pedir correção).
- A confirmação de que é ele é feita pela **digital (ou reconhecimento do rosto) do próprio celular**, o mesmo recurso que bancos usam para entrar sem senha. O Ponto.IA **nunca recebe nem guarda a digital**: o celular só responde "a dona ou o dono deste aparelho confirmou".
- Na hora da batida o sistema grava **onde a pessoa estava** (localização) e confere se estava dentro da **área permitida** do local de trabalho (a "cerca virtual").
- A empresa escolhe **quem pode** bater pelo celular (ex.: vendedores externos, home office). Quem não tiver permissão continua só no tablet.
- O tablet não muda: continua com nome, PIN e rosto.

## 2. Por que a digital não serve no tablet

O tablet só conhece as digitais cadastradas nas configurações dele (cabem umas 5) e o site só fica sabendo que "algum dedo cadastrado" confirmou, sem saber qual funcionário. Leitores de digital por USB exigiriam um aplicativo Android próprio. Por isso a digital entra **só no celular pessoal**.

## 3. Como vai funcionar para cada pessoa

### Funcionário
1. Entra no Meu ponto com CPF e senha, como hoje.
2. **Na primeira vez**, toca em "Ativar batida com digital", aceita o aviso de localização e encosta o dedo. Pronto: aquele celular fica ligado à conta dele.
3. **No dia a dia**: abre o Meu ponto, toca em **"Bater ponto"**, o sistema sugere o tipo (entrada, saída para almoço…), ele encosta o dedo e recebe o comprovante na hora (o mesmo comprovante oficial do tablet).
4. Celular sem leitor de digital: confirma com a senha do Meu ponto e uma selfie.
5. Trocou ou perdeu o celular: pede ao RH para desligar o aparelho antigo e ativa no novo.

### RH / dono
- Em **Funcionários**, marca quem pode bater pelo celular.
- Em **Filiais**, marca o ponto no mapa e o tamanho da área permitida (ex.: 200 metros).
- Vê em **Batidas** o ícone de celular, o mapa da batida e o aviso "fora da área" quando for o caso.
- Pode desligar o celular de um funcionário a qualquer momento (perda, troca, desligamento).

## 4. Regras legais e de privacidade (pontos de atenção)

| Tema | O que o plano faz | Observação |
|---|---|---|
| Portaria 671 (REP-P) | A batida pelo celular é permitida no REP-P. Gera o mesmo registro, NSR, hash e comprovante do tablet. No AFD entra com o código de coletor de **aplicativo/celular**, e não de tablet | Já previsto no AFD do sistema (campo "coletor") |
| Não pode restringir a marcação | **Recomendado:** batida fora da área **é aceita**, mas fica marcada "fora da área" para o RH conferir (mesma linha do tablet, que nunca bloqueia) | Bloquear fora da área é prática de mercado, mas é ponto discutível. **Decisão sua + advogado** (item 7) |
| LGPD: localização | Pega a localização **só no momento da batida**, nunca acompanha a pessoa. Texto claro antes de ativar. Localização guardada pelo mesmo prazo das batidas | Incluir no aviso de privacidade e no termo do funcionário |
| LGPD: digital | A digital **não sai do celular**. O sistema guarda só uma chave pública (um código que não revela nada da pessoa) | Mais seguro que o cadastro facial, que guarda o vetor do rosto |
| Celular usado por mais de uma pessoa | Quem tiver digital cadastrada naquele aparelho consegue confirmar | Termo de responsabilidade: o celular é pessoal e intransferível |

## 5. Riscos e como tratar

| Risco | Tratamento |
|---|---|
| **Aplicativo de GPS falso** (finge estar na empresa) | O navegador não consegue detectar com certeza. Mitigação: gravar a precisão informada, o IP e o aparelho; relatório de batidas suspeitas (localização "perfeita demais", IP de outra cidade, precisão ruim); selfie opcional por empresa |
| Sem internet no celular | **Fase 1:** o celular avisa que está sem internet e orienta bater no tablet. Batida offline no celular fica para uma fase posterior |
| Localização negada pelo funcionário | A batida é aceita e marcada "sem localização" para o RH conferir (não bloqueia) |
| Celular roubado | Sem a digital do dono o ladrão não bate; o RH desliga o aparelho no painel |

## 6. Etapas

### Fase 1: batida pelo celular (base)
- Permissão por funcionário; área permitida por filial (mapa + raio).
- Botão "Bater ponto" no Meu ponto, com sugestão do tipo e o comprovante.
- Localização na batida; aviso "fora da área" e "sem localização".
- Confirmação por senha + selfie (funciona em qualquer celular).
- Painel: ícone de celular, mapa da batida, filtro "fora da área".

**Feito na Fase 1 (02/01/2027), com as recomendações do item 7 como padrão:** fora da área a batida é aceita e marcada; raio padrão de 200 m (50 a 5.000 m); selfie + senha do Meu ponto em toda batida; recurso em todos os planos (sem módulo por enquanto). Migration `20270102000033_batida_celular.sql` (tabela `marcacoes_celular`, somente inserção), teste `032_batida_celular.test.sql`. A área usa as colunas que a filial já tinha (`geo_lat`, `geo_lng`, `raio_m`). Painel: cartão "Batida pelo celular" na aba "Meu ponto e WhatsApp" do funcionário; "Área do local de trabalho" na filial (coordenadas coladas do Google Maps ou localização do aparelho); selo "celular" / "celular · fora da área" nas batidas. Cada empresa escolhe o jeito em Filiais ("No local da filial", para lojas, ou "Trabalho externo", para vendas externas, que só registra o local sem conferir área; `regras_empresa.batida_celular_modo`) e cada funcionário pode ter uma exceção (`funcionarios.batida_celular_modo`, vazio = segue a empresa). No AFD entra como coletor 02 (navegador), igual ao tablet, porque o Meu ponto é uma página web.

### Fase 2: digital (chave de acesso do celular)
- "Ativar batida com digital" no Meu ponto (um ou mais aparelhos por funcionário).
- A batida passa a pedir só a digital, no lugar de senha + selfie.
- RH vê e desliga os aparelhos de cada funcionário.

**Feito na Fase 2 (02/01/2027):** chave de acesso (WebAuthn) com `@simplewebauthn/server` e `@simplewebauthn/browser`, leitor do próprio aparelho (`authenticatorAttachment: platform`) e `userVerification: required`. Migration `20270103000035_batida_digital.sql`, teste `034_batida_digital.test.sql`. Tabela `chaves_acesso` (só a chave pública; até 5 celulares ativos; desligar nunca apaga; ativar e desligar vão para a auditoria). Desafio de uso único de 2 minutos em `private.desafios_chave`. Depois de conferir a senha ou a digital, o servidor emite uma confirmação de uso único (`private.confirmacoes_batida`, 2 minutos) e `portal_registrar_batida` só registra com ela (ninguém pula a confirmação chamando a função direto). Ativar a digital pede a senha do Meu ponto. Com a digital não há selfie; `marcacoes_celular.confirmacao` diz se foi `senha` ou `digital`. A chave fica ligada ao endereço em que foi ativada (ponto.jehdai.com.br).

### Fase 3: refinamentos
- Relatório de batidas suspeitas (item 5).
- Aviso push no celular do RH para batida fora da área.
- Estudar batida offline no celular.

**Feito na Fase 3 (02/01/2027):** migration `20270103000036_batidas_suspeitas.sql`, teste `035_batidas_suspeitas.test.sql`. A batida grava a região aproximada da internet (cabeçalhos `x-vercel-ip-city`, `x-vercel-ip-latitude`, `x-vercel-ip-longitude`). Função `batidas_celular_suspeitas` (security invoker: o contador não vê) aponta: fora da área, sem localização, precisão acima de 150 m, precisão de 1 m ou menos, mesmo ponto exato em dias diferentes (60 dias), deslocamento acima de 250 km/h (mais de 20 km) e internet a mais de 500 km do GPS. Painel: Batidas › "Batidas pelo celular para conferir" (até 3 meses, filtro por filial, link para o mapa). O aviso no celular do RH destaca "FORA DA ÁREA" (com a distância) e "SEM LOCALIZAÇÃO". Batida offline no celular fica para depois.

## 7. Decisões que precisam de você

1. **Fora da área:** aceitar e marcar para conferência (recomendado), ou bloquear?
2. **Raio padrão da área** (sugestão: 200 m) e se cada funcionário pode ter locais extras (ex.: cliente que visita, casa no home office).
3. **Selfie** na batida pelo celular: nunca, só sem digital (recomendado), ou sempre?
4. **Recurso do plano:** a batida pelo celular entra em todos os planos ou é um módulo pago à parte?
5. Passar o item 4 (regras legais) pelo advogado trabalhista junto com os outros itens jurídicos já pendentes.

## 8. Parte técnica (para quem for desenvolver)

**Banco (cada migration com teste pgTAP de isolamento por `empresa_id`):**
- `funcionarios.permite_celular boolean default false`.
- `filiais`: `latitude`, `longitude`, `raio_metros`.
- `marcacoes` (somente inserção, já protegida por `private.bloquear_alteracao`): colunas novas `latitude`, `longitude`, `precisao_m`, `dentro_area boolean`, `ip inet`. Novo valor `'celular'` em `metodo_identificacao` e coletor do AFD correspondente a aplicativo/celular.
- `chaves_acesso` (Fase 2): `empresa_id`, `funcionario_id`, `credencial_id` (único), `chave_publica`, `contador`, `aparelho`, `criado_em`, `desligada_em`, `desligada_por`; RLS; o funcionário não lê a tabela, tudo via funções `security definer` com `search_path = ''`. Desativar = marcar `desligada_em` (nunca apagar, para auditoria).
- `desafios_chave`: desafio de uso único, validade de 2 minutos, apagado por pg_cron.
- Função `portal_registrar_batida(...)`: confere sessão do portal, `permite_celular`, empresa ativa e a regra de batida repetida do tablet; calcula `dentro_area` no banco (distância de Haversine). Reusa a mesma geração de NSR/hash/comprovante do tablet.

**Aplicação:**
- WebAuthn com `@simplewebauthn/server` e `@simplewebauthn/browser`; `userVerification: "required"` (exige digital/rosto/PIN do aparelho); `rpID` = domínio principal (`ponto.jehdai.com.br`). Atenção: chave criada num domínio não vale em outro, então definir o domínio de produção antes da Fase 2.
- Rotas em `apps/web/src/app/meu-ponto/` protegidas pela sessão do portal; auditoria de ativação e desativação de aparelhos.
- Localização pelo `navigator.geolocation` com `enableHighAccuracy`, tempo limite de 10 s; só enviada junto com a batida.
- Painel: mapa leve (imagem estática ou Leaflet com OpenStreetMap; conferir a CSP em `src/proxy.ts`).

**Estimativa:** Fase 1 em 2 a 3 semanas; Fase 2 em 1 a 2 semanas; Fase 3 em 1 semana.
