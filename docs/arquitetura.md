# Arquitetura

A plataforma separa duas coisas: o **código**, que sabe montar contexto, lembrar, conferir
regras e buscar conhecimento para qualquer assistente corporativo, e a **aplicação**, que é uma
pasta de dados dizendo qual assistente é este.

```mermaid
flowchart TB
    subgraph APP["Aplicação: uma pasta de dados (apps/arvo)"]
        A1[app.json<br/>identidade e parâmetros]
        A2[regras/politica.json<br/>camada de regras]
        A3[instrucoes/<br/>camada de instruções]
        A4[base/<br/>documentos de conhecimento]
        A5[usuarios.json<br/>cadastro inicial]
    end

    subgraph PLAT["Plataforma: código sem nada da aplicação (src/platform)"]
        direction TB
        RT[runtime<br/>carrega a aplicação e conduz o turno]
        CX[context<br/>compositor de contexto]
        RG[rules<br/>política, validadores, verificador]
        MM[memory<br/>armazenamento, documento, consolidação]
        KN[knowledge<br/>base, busca, seleção]
        MD[model<br/>interface do modelo e gateway]
        RT --> CX
        RT --> RG
        RT --> MM
        RT --> KN
        CX --> MD
        RG --> MD
        MM --> MD
    end

    APP --> RT
    MD --> API[(API da Anthropic)]
    MM --> DISK[(data/store<br/>um arquivo por usuário)]
```

## Responsabilidades

Cada módulo faz uma coisa e não conhece as outras por dentro.

| Módulo | Responsabilidade | O que não faz |
| --- | --- | --- |
| `model` | Falar com o modelo: resposta com citações, saída em JSON, cache, canal de sistema | Não sabe o que é regra, memória ou base |
| `knowledge` | Carregar documentos, dividir em seções, buscar, decidir se vai a base inteira ou trechos | Não decide o que o assistente responde |
| `memory` | Guardar o que se sabe de cada pessoa, transformar em documento citável, consolidar conversas | Não lê a base nem decide o que é permitido guardar (isso vem da política) |
| `rules` | Carregar e validar a política; verificações em código; verificador semântico | Não contém nenhum texto de regra |
| `context` | Montar o contexto de um turno a partir dos módulos, em ordem fixa | Não chama o modelo nem grava nada |
| `runtime` | Carregar a aplicação e conduzir o turno do começo ao fim | Não contém texto de aplicação |

O `runtime` é o único que conhece todos os outros. `knowledge` e `rules` dependem só de
`model`. `memory` depende também de `rules`, de propósito: o que pode ser guardado é uma regra,
então a consolidação consulta a política. `context` conhece os tipos dos três, porque é ele que
os junta. Um teste lê os `import` de cada arquivo e falha se um módulo depender de outro fora
dessa lista.

## Um turno, passo a passo

```mermaid
sequenceDiagram
    participant U as Pessoa
    participant S as Sessão (runtime)
    participant R as Regras
    participant C as Compositor
    participant M as Modelo
    participant D as Memória (disco)

    U->>S: mensagem
    S->>R: mascarar documentos, procurar sinal
    alt sinal da política (risco à vida)
        R-->>S: resposta fixa
        S-->>U: resposta, sem chamar o modelo
    else segue
        S->>M: triagem (tipo, manipulação, terceiros)
        S->>C: regras + instruções + base + memória + nota do turno
        C-->>S: contexto montado e manifesto
        S->>M: geração, com citações
        S->>R: verificações em código
        opt há sinal de risco
            S->>M: verificador semântico
        end
        alt rascunho aprovado
            S-->>U: resposta com fontes e aviso fixo do tipo
        else reprovado
            S->>M: uma nova geração, com os achados na nota do turno
            S-->>U: resposta refeita, ou texto fixo da política
        end
        S->>D: grava o turno na transcrição
    end
    Note over S,D: ao fechar a conversa: extrator transforma a transcrição<br/>em operações de memória, conferidas contra a política
```

O que acontece em cada etapa está em [src/platform/runtime/session.ts](../src/platform/runtime/session.ts).

## O que é garantido por código e o que depende do modelo

| Garantia | Como |
| --- | --- |
| CPF e cartão não chegam ao modelo, à transcrição nem à memória | Mascaramento na entrada e na consolidação |
| Sinal de risco à vida recebe sempre a mesma resposta | Padrões da política; nenhuma chamada ao modelo |
| Citação só vale se o documento foi entregue | A resposta é montada a partir do índice dos documentos enviados |
| Aviso fixo em relatos sensíveis e pedidos de aconselhamento | Acrescentado por código, inclusive nas recusas |
| Termo de promessa ou aprovação não sai | Lista da política conferida em código; rascunho refeito |
| Rascunho reprovado duas vezes não é exibido | Texto fixo da política no lugar |
| Dado de saúde, credencial e queixa sobre pessoas não entram na memória | Padrões da política conferidos em código, depois do extrator |
| A memória de uma pessoa não entra no contexto de outra | Um arquivo por pessoa; o compositor só recebe o da conversa |
| O texto de sistema é o mesmo para todos | Teste que compara o texto entre usuários, turnos e datas |

Dependem do julgamento do modelo: classificar o tipo da mensagem, escrever a resposta, julgar
as regras semânticas no verificador e decidir o que é um fato durável na consolidação. Em
todos esses pontos a saída do modelo é tratada como dado externo e conferida antes de ser
usada, e a falha cai para o lado restritivo.

## A aplicação como dados

Trocar de assistente é trocar de pasta (`APP_DIR`). A pasta tem:

| Arquivo | Conteúdo |
| --- | --- |
| `app.json` | Nome do assistente e da empresa; limites de memória, de histórico e de conhecimento |
| `regras/politica.json` | Regras com severidade e critério; frase de recusa; termos proibidos; sinais; avisos; resposta segura; o que a memória pode guardar |
| `instrucoes/` | Papel e formato (`base.md`); um arquivo por tipo de mensagem; textos de alerta; `modulos.json` com o que a execução exige de cada tipo |
| `base/` | Documentos em Markdown, com cabeçalho de metadados |
| `usuarios.json` | Cadastro inicial: perfil e registros de cada pessoa |

As camadas se referem umas às outras por id (um tipo de mensagem aponta para um aviso, uma
seção da política aponta para uma regra). A carga confere essas referências e recusa uma
aplicação inconsistente.

A prova de reuso está em [tests/fixtures/mini](../tests/fixtures/mini): uma padaria, com outras
regras, outros tipos de mensagem, outra base e busca por trechos em vez de base inteira. Os
testes rodam um turno dela com o mesmo código, e outro teste falha se algum arquivo de
`src/platform` contiver o nome da aplicação de exemplo, um texto de regra ou um id de regra.

## Decisões apoiadas em medição

Três escolhas desta arquitetura vêm de resultados medidos nos capstones anteriores do módulo,
e não de preferência.

| Decisão | O que foi medido | Onde |
| --- | --- | --- |
| A memória ativa vai inteira para o contexto, sem seleção por relevância | Com poucas dezenas de registros por pessoa, selecionar custou 57% mais tokens por turno e respondeu igual | [crm-memoria](https://github.com/FelipeMorandini/crm-memoria) |
| O verificador semântico roda só diante de sinal de risco | Só com o contexto em camadas, nenhuma das 35 respostas foi reprovada pela validação, e o verificador barraria 2 delas por alarme falso | [politicas-saude](https://github.com/FelipeMorandini/politicas-saude) |
| A base vai inteira, com cache, enquanto couber no contexto | Base inteira acertou 27 de 28 perguntas contra 24 da busca por trechos, a custo menor | [conhecimento-interno](https://github.com/FelipeMorandini/conhecimento-interno) |

## Pontos de extensão

- **Outro modelo ou provedor:** implementar a interface `LLM` de
  [src/platform/model/llm.ts](../src/platform/model/llm.ts). O gateway é o único arquivo que
  importa o SDK.
- **Outro armazenamento:** trocar `MemoryStore`. Quem o usa só chama `users`, `load` e `save`.
- **Base grande:** o modo `recuperacao` já existe; a busca é léxica. Uma busca semântica entra
  em `knowledge/search.ts`, sem tocar no resto.
- **Nova regra:** uma entrada em `politica.json`. Se for conferida pelo verificador, basta o
  critério; se for conferida em código, é preciso um validador novo em `rules/validators.ts`.
