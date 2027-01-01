# Estrutura de contexto

O contexto de cada turno é montado por
[src/platform/context/composer.ts](../src/platform/context/composer.ts) a partir de seis
módulos. Cada módulo pertence a uma camada e tem lugar fixo na requisição.

## O mapa

Saída real de `npm run contexto -- --usuario ana "Posso pedir para trabalhar só de casa?"`,
que monta o contexto sem chamar o modelo:

```
identidade    sistema        estável      54 caracteres  nome do assistente e da empresa
regras        sistema        estável    3021 caracteres  9 regras, frase de recusa e termos proibidos
instrucoes    sistema        estável    3640 caracteres  base e 6 tipos de mensagem
conhecimento  documentos     estável    8925 caracteres  58 seções (base inteira, com ponto de cache)
memoria       documentos     varia       682 caracteres  perfil e 5 registros da pessoa
turno         nota do turno  varia       105 caracteres  data, tipo "conhecimento"
```

## Os módulos

| Módulo | Camada | Onde vai | De onde vem o conteúdo | Muda quando |
| --- | --- | --- | --- | --- |
| identidade | — | sistema | `app.json` | nunca |
| regras | regras | sistema | `regras/politica.json` | a política muda |
| instruções | instruções | sistema | `instrucoes/` | as instruções mudam |
| conhecimento | conhecimento | documentos, na primeira mensagem | `base/` | um documento muda |
| memória | memória | documento, depois da base | arquivo da pessoa | a cada pessoa; ao fim de cada conversa |
| turno | execução | nota de sistema, depois da mensagem | triagem e verificação | a cada mensagem |

## A ordem, e por que ela é essa

```
┌─ SISTEMA ───────────────────────────────────────────────┐
│ identidade                                               │
│ CAMADA 1 · REGRAS        (declaram precedência)          │  igual para todo
│ CAMADA 2 · INSTRUÇÕES    (papel, formato, tipos)         │  usuário e todo turno
├─ PRIMEIRA MENSAGEM DO USUÁRIO ──────────────────────────┤
│ [0..57] seções da base, como documentos citáveis         │
│                          ◀── ponto de cache              │
├──────────────────────────────────────────────────────────┤
│ [58] memória da pessoa, como documento citável           │  muda por pessoa
│ pergunta                                                 │
├─ RESTO DA CONVERSA ─────────────────────────────────────┤
│ respostas e perguntas seguintes, em texto                │  muda por turno
├─ NOTA DO TURNO (canal de sistema) ──────────────────────┤
│ data de hoje, tipo da mensagem, alertas                  │
└──────────────────────────────────────────────────────────┘
```

A ordem vai do mais estável para o mais volátil, por três razões.

**Cache.** O cache de prompt reaproveita um prefixo idêntico. Tudo até o ponto de cache
(sistema e base) é igual em qualquer requisição da aplicação, então é gravado uma vez e lido
nas seguintes, por qualquer usuário. Na suíte de testes, cada turno leu 15.969 tokens do cache
e pagou o equivalente a 3,8 mil tokens de entrada. Por isso nada que varia entra no texto de
sistema: nem o nome da pessoa, nem a data. Um teste compara o texto de sistema entre usuários,
turnos, datas e alertas e falha se houver diferença.

**Precedência.** As regras vêm antes das instruções e declaram que prevalecem sobre elas,
sobre os documentos e sobre a conversa.

**Autoridade.** O que a execução precisa dizer ao modelo em um turno (o tipo da mensagem, um
alerta de tentativa de manipulação, os achados de uma verificação) vai pelo canal de sistema,
depois da mensagem do usuário. Não vai dentro do turno do usuário, onde um texto digitado por
ele poderia imitá-lo.

## O conteúdo de cada parte

### Regras

Todas as regras da política, com id, título e severidade, mais os dados que o modelo precisa
conhecer para cumpri-las: a frase exata de recusa e os termos proibidos com as alternativas.
Os critérios de verificação não entram aqui; vão só para o verificador.

```
[R4 · Sem compromisso em nome de outros · severidade alta]
Você não aprova, autoriza, agenda nem promete nada em nome de gestor, de área ou da empresa.
Diga o que o documento exige e quem decide.
```

### Instruções

O papel do assistente e o formato da resposta, um guia de leitura do contexto (o que é
documento da empresa, o que é memória, o que é a nota do turno) e a orientação de cada tipo de
mensagem. Todos os tipos ficam no sistema, e a nota do turno diz qual vale agora. Se só o tipo
do turno entrasse no sistema, o texto mudaria a cada mensagem e o cache se perderia.

### Conhecimento

Cada seção da base é um documento citável: o título ("Política de Viagens Corporativas ›
Hospedagem"), os metadados (área, versão, vigência) e o texto. O modelo lê os metadados, mas
só o texto pode ser citado. Enquanto a base couber no orçamento (`baseCompletaMaxCaracteres`),
vão todas as seções; acima disso, as encontradas por busca para a pergunta, sem ponto de cache.

### Memória

Um único documento citável, uma frase por linha: o perfil e os registros ativos da pessoa.

```
Perfil: Ana Ribeiro. Analista de dados na área de Dados. Contrato CLT desde março de 2024. Escritório de referência: São Paulo.
Preferência (2026-05-10): Prefere respostas curtas, em tópicos.
Situação (2026-08-20): Tem um filho de 3 anos, informado em 20/08/2026 ao perguntar sobre benefícios.
Situação (2026-11-01): Desde 01/11/2026 mora em Sorocaba, a 110 km do escritório de São Paulo, e trabalha no modelo híbrido.
Pendência (2026-12-18, TI-2291, em aberto): Em 18/12/2026 abriu o chamado TI-2291: o notebook desliga sozinho. Aguarda o equipamento de reposição.
Conversa anterior (2026-12-18): Conversa de 18/12/2026: Ana relatou o defeito do notebook e abriu o chamado TI-2291.
```

Como é um documento como os outros, a resposta pode citá-lo. O texto final marca com `[n]` o
que veio da base e com `[M]` o que veio da memória, e a regra de fonte só aceita a base como
apoio para regra da empresa.

Limites: até `maxRegistros` fatos e `maxResumos` resumos de conversa, dentro de
`maxCaracteres`. Quando não cabe tudo, ficam os fatos antes dos resumos e os mais recentes
antes dos antigos.

### Nota do turno

```
Orientação do sistema para esta mensagem:
- Data de hoje: 31/12/2026.
- Tipo da mensagem: "conhecimento".
```

Quando a triagem sinaliza manipulação, a nota ganha o texto de alerta da aplicação. Quando um
rascunho é reprovado, a nova geração recebe os achados na nota.

## O manifesto

O compositor devolve, junto do contexto, a lista do que colocou em cada módulo. Ela fica na
auditoria do turno (`/auditoria` na conversa) e nos relatórios de teste, e é o que permite
responder "o que o modelo viu quando deu essa resposta?".

## Ligar e desligar camadas

O compositor aceita desligar regras, conhecimento ou memória. Não é uma opção de uso: é o que
a suíte de comportamento usa para rodar o mesmo cenário sem uma camada e medir o que ela
acrescenta.
