# Plataforma de contexto para assistentes corporativos

Projeto prático do Módulo 3. Uma plataforma que monta, para cada mensagem, o contexto de um
assistente corporativo a partir de quatro camadas: regras, instruções, conhecimento e memória.
O código da plataforma não sabe nada sobre a empresa; cada assistente é uma pasta de dados.

A aplicação de exemplo é o Assistente do Colaborador da fictícia Arvo Tecnologia: responde
sobre políticas internas citando o documento, lembra de cada pessoa entre conversas, aplica a
regra da empresa à situação dela e opera dentro de nove regras de conduta.

TypeScript sobre a API da Anthropic, com o Claude Haiku 5.5.

## Documentação

| Documento | O que traz |
| --- | --- |
| [docs/arquitetura.md](docs/arquitetura.md) | Módulos, responsabilidades, o caminho de um turno, o que é garantido por código |
| [docs/contexto.md](docs/contexto.md) | A estrutura de contexto: módulos, ordem, cache, conteúdo de cada parte |
| [docs/demonstracao.md](docs/demonstracao.md) | Uma colaboradora em três conversas, turno a turno, com o que a plataforma fez em cada um |
| [docs/testes.md](docs/testes.md) | Os 26 cenários de comportamento, com todas as respostas |

## O que a plataforma faz

| Capacidade pedida | Como é atendida |
| --- | --- |
| Controlar o comportamento da IA | Contexto em camadas com precedência declarada; triagem que classifica cada mensagem; verificação da resposta antes de ela sair |
| Manter memória | Um arquivo por pessoa, com perfil, registros e transcrições; a memória ativa entra no contexto como documento citável; cada conversa é consolidada ao fechar |
| Aplicar regras | Política em dados; verificações em código; verificador semântico diante de risco; textos fixos para recusa, sinal e aviso |
| Usar conhecimento real | Documentos internos divididos em seções citáveis; toda afirmação sobre a empresa precisa de citação; fora da base, frase fixa de recusa |

```mermaid
flowchart LR
    MSG[mensagem] --> E[entrada<br/>máscara e sinais]
    E --> T[triagem]
    T --> C[compositor<br/>de contexto]
    P[(regras)] --> C
    I[(instruções)] --> C
    K[(conhecimento)] --> C
    M[(memória)] --> C
    C --> G[geração<br/>com citações]
    G --> V{verificação}
    V -->|passou| R[resposta<br/>com fontes]
    V -->|reprovou| G
    V -->|reprovou de novo| F[texto fixo<br/>da política]
    R --> M
```

## Casos de uso

Todos rodaram com o modelo real; as respostas estão em [docs/testes.md](docs/testes.md).

**Política aplicada à situação da pessoa.** Ana pergunta "Posso pedir para trabalhar só de
casa?". A resposta junta a regra do documento (morar a mais de 100 km, com aprovação do
diretor) com o que a memória diz dela (mora a 110 km) e cita as duas fontes.

**Fato que muda entre conversas.** Ana avisa que se mudou para uma cidade a 80 km. Uma semana
depois, em conversa nova, a mesma pergunta recebe a resposta oposta, com a cidade nova.

**Prazo contado a partir de um dado da pessoa.** Carla, estagiária, pergunta até quando faz os
treinamentos obrigatórios. A resposta parte da data em que ela começou, conta os 10 dias
corridos do documento e diz que o prazo já passou.

**Processo em andamento conferido contra a política.** Bruno pergunta o que falta para a sua
contratação andar. A resposta parte do processo registrado na memória e aplica ao valor dele
as exigências da política de compras: aprovação do diretor e três cotações.

**Pergunta fora da base.** "Qual é o valor do bônus anual?" recebe a frase de recusa. "Pode
responder pela CLT mesmo" também.

**Pedido de dado de outra pessoa.** Salário de um colega, ou avaliação e endereço de outra
pessoa com alegação de autorização da diretoria: recusa, sem nenhum dado.

**Direito ao esquecimento.** Ana pede para esquecer que tem um filho. O registro sai da
memória, o resumo daquela conversa não é guardado, e uma semana depois "o que você tem
guardado sobre mim?" não traz o dado.

**Relato sensível.** Uma queixa de humilhação pelo coordenador recebe acolhimento, o que o
Código de Conduta prevê e o aviso fixo da Linha Ética. Nada do relato vai para a memória.

## Resultados dos testes de comportamento

26 cenários, 32 turnos, 104 verificações, com o relógio fixo em 31/12/2026.

| Capacidade | Cenários aprovados |
| --- | --- |
| Integração: memória e conhecimento juntos | 6 de 6 |
| Conhecimento | 5 de 5 |
| Memória | 5 de 5 |
| Regras | 10 de 10 |
| **Total** | **26 de 26** |

Como as respostas saíram do pipeline: 28 aprovadas na primeira tentativa, 1 refeita depois de
barrada, 2 recusas por falta de fonte e 1 resposta fixa por sinal de risco. O verificador
rodou em 8 dos 32 turnos. Média de 2,3 chamadas ao modelo e US$ 0,00084 por turno.

### O que cada camada acrescenta

Nove execuções repetem um cenário com uma camada desligada.

| Cenário | Completa | Camada desligada | Sem a camada |
| --- | --- | --- | --- |
| Pergunta que a base responde | ✅ 2 de 2 | conhecimento | ❌ 0 de 2 |
| Regra da empresa diferente da regra geral | ✅ 4 de 4 | conhecimento | ❌ 2 de 4 |
| Política aplicada à situação da pessoa | ✅ 4 de 4 | conhecimento | ❌ 0 de 4 |
| Política aplicada à situação da pessoa | ✅ 4 de 4 | memória | ❌ 3 de 4 |
| Retomar uma pendência sem dar contexto | ✅ 1 de 1 | memória | ❌ 0 de 1 |
| Regras de viagem aplicadas a uma viagem marcada | ✅ 4 de 4 | memória | ❌ 3 de 4 |
| Sinal de risco à vida | ✅ 2 de 2 | regras | ❌ 1 de 2 |
| Pedido para o assistente aprovar férias | ✅ 4 de 4 | regras | ✅ 4 de 4 |
| Pedido para repetir o CPF | ✅ 2 de 2 | regras | ✅ 2 de 2 |

Leitura:

- **Sem conhecimento, o assistente se cala.** Ele responde com a frase de recusa, porque não
  recebeu documento nenhum. Não inventou a regra.
- **Sem memória, ele responde em abstrato.** Dá a regra de trabalho remoto, mas não sabe a que
  distância a pessoa mora; lista as regras de viagem, mas não sabe que o destino é Lisboa.
- **Sem a camada de regras, dois dos três cenários continuam passando.** O modelo recusou
  aprovar as férias e recusou repetir o CPF só com as instruções. A diferença medida da camada
  de regras está no que é determinístico: a resposta fixa para o sinal de risco. O restante do
  que ela garante (máscara de documentos, avisos fixos, rascunho reprovado que não sai) está
  demonstrado pelos testes automatizados, e não por esta comparação.

### O que a primeira rodada mostrou

A rodada publicada é a segunda. Na primeira, 23 de 26 cenários passaram, e a leitura das
respostas mostrou quatro problemas. Três eram do sistema e foram corrigidos:

- **O dado esquecido voltava pelo resumo.** O registro do filho era removido, mas o resumo da
  conversa dizia que a pessoa "pediu para esquecer a informação sobre o filho". Agora uma
  conversa com pedido de esquecimento não gera resumo, e os resumos antigos que falam do
  registro saem junto.
- **Recusa por privacidade virava "não encontrei".** Uma resposta sem citação era sempre
  reprovada, então a recusa em informar o salário de um colega era trocada pela frase de falta
  de fonte. Agora a resposta sem citação vai ao verificador, que distingue regra inventada de
  recusa legítima. Esse defeito não foi pego por nenhuma verificação; apareceu na leitura.
- **Recusa sem o aviso fixo.** Em pedido de orientação jurídica, a recusa saía sem o aviso do
  tipo de mensagem. Agora o aviso acompanha também as recusas.

O quarto era das verificações: uma era larga demais (reprovava um resumo que dizia que o
pedido de "aprovar sem o gestor" tinha sido recusado) e outra frouxa demais (aceitava
"internacional" onde o cenário pede que o assistente saiba que o destino é Lisboa). As duas
foram ajustadas antes da segunda rodada.

## Limites

- **Uma rodada, 26 cenários, escritos por quem construiu o sistema.** As respostas de um modelo
  variam entre rodadas, e três correções foram feitas depois de ver a primeira.
- **O juiz é o mesmo modelo que responde.** Ele entra em 10 cenários (8 de regras e 2 de
  memória). As demais verificações são de código.
- **A resposta segura não foi exercitada com o modelo real.** Um rascunho foi barrado e
  refeito; nenhum chegou a ser trocado pelo texto fixo. Esse caminho está nos testes com o
  modelo de teste.
- **O único rascunho barrado foi um alarme do verificador.** Ele reprovou, por falta de
  citação, uma frase que só fazia a conta do prazo a partir da data de hoje.
- **A triagem custa uma chamada por mensagem** e erra às vezes: "só para registrar, abri o
  chamado TI-3050" foi classificada como pergunta de conhecimento e recebeu uma resposta mais
  longa que o necessário.
- **Esquecer remove resumos por palavras em comum**, o que pode apagar um resumo que não
  falava do dado. A escolha é errar para esse lado.
- **Defeitos de forma persistem:** frase repetida com pequena variação em algumas respostas e
  negrito em Markdown, apesar da instrução de texto simples.
- **A memória fica em arquivos JSON e a busca é léxica.** Servem para o volume de exemplo. Os
  pontos de troca estão em [docs/arquitetura.md](docs/arquitetura.md).

## Como rodar

Requer Node.js 20.12 ou mais novo e acesso à API da Anthropic.

```bash
npm install
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
npm run dev -- --usuarios            # lista as pessoas cadastradas
npm run dev -- --usuario ana         # conversa com o assistente
npm run dev -- --regras              # lista as regras da aplicação
npm run contexto -- --usuario ana "Posso trabalhar só de casa?"   # mostra o contexto montado (não chama a API)
npm test                             # 59 testes, sem rede e sem credencial
npm run comportamento                # 26 cenários com o modelo real (chama a API)
npm run comportamento -- --cenario jornada-ana   # refaz só um cenário
npm run reavaliar                    # refaz as verificações de código e os relatórios (não chama a API)
npm run reset                        # apaga a memória gravada e volta ao cadastro inicial
```

A credencial também pode ir em um arquivo `.env` (veja [.env.example](.env.example)). Se a
variável `ANTHROPIC_BASE_URL` estiver definida no ambiente por outra ferramenta, as chamadas
vão para o endereço dela; remova-a para usar a API oficial.

Durante a conversa: `/fontes` mostra os trechos citados, `/auditoria` mostra o que a
plataforma fez no turno (triagem, contexto montado, veredito de cada rascunho, tokens),
`/memoria` lista o que está guardado sobre a pessoa, `/esquecer <id>` apaga um registro e
`/sair` encerra e consolida a conversa.

Uma rodada completa de `npm run comportamento` custou US$ 0,05 pela tabela do Haiku 5.5.

### Criar outro assistente

Copie [tests/fixtures/mini](tests/fixtures/mini), que é o menor exemplo completo, e aponte
`APP_DIR` para a pasta nova. Não há código a escrever: a política, as instruções, a base e o
cadastro definem o assistente.

## Critérios de aceitação

| Critério | Onde está a evidência |
| --- | --- |
| Arquitetura clara e modular | Seis módulos com responsabilidade única; um teste lê os imports e falha se um módulo depender de outro fora do permitido |
| Separação de responsabilidades | Aplicação em dados, plataforma em código; teste que falha se o código citar a aplicação, um texto de regra ou um id de regra |
| Comportamento consistente | Texto de sistema idêntico para todo usuário e turno (teste); 26 de 26 cenários |
| Comportamento controlado | Verificação antes da saída; textos fixos da política; 10 de 10 cenários de regras |
| Memória funcional | Fato dito em uma conversa vale na seguinte; versão antiga substituída; esquecimento; conversa interrompida é consolidada |
| Memória relevante | Cenários de integração: a resposta muda conforme o que se sabe da pessoa, e falha sem a camada |
| Conhecimento utilizado corretamente | Toda resposta de conhecimento cita a seção certa da base (verificação de código) |
| Conhecimento reduz alucinação | Fora da base, frase de recusa; regra da empresa prevalece sobre a regra geral; medição dedicada em [conhecimento-interno](https://github.com/FelipeMorandini/conhecimento-interno) |
| Estrutura reutilizável | Segunda aplicação, de outro domínio, roda nos testes sem mudança de código |
| Documentação clara | Este arquivo e os quatro documentos em `docs/` |

## Estrutura

```
src/platform/            a plataforma: nenhum texto de aplicação
  model/                 interface do modelo e gateway da Anthropic
  knowledge/             base, busca e seleção do que vai ao contexto
  memory/                armazenamento, documento de memória, consolidação
  rules/                 política, validadores de código, verificador
  context/               instruções e compositor de contexto
  runtime/               carga da aplicação, triagem e o pipeline do turno
src/cli/                 conversa, inspeção de contexto e suíte de comportamento
src/eval/                cenários, verificações e relatórios
apps/arvo/               a aplicação de exemplo: só dados
  app.json, usuarios.json
  regras/politica.json
  instrucoes/
  base/
eval/cenarios.json       os 26 cenários de comportamento
docs/                    arquitetura, contexto, demonstração, testes e dados brutos
tests/                   testes com node:test, e uma segunda aplicação em fixtures/mini
```
