# Demonstração

Jornada de uma colaboradora em três conversas. A demonstração do sistema: a mesma pessoa em três conversas ao longo de duas semanas. O assistente aplica uma política à situação dela, acompanha uma mudança de endereço, lembra de uma pendência e apaga um dado a pedido.

Execução real, de 2026-12-31, com o modelo `claude-haiku-5-5`. Gerada junto com os testes de comportamento, a partir do cenário `jornada-ana`.

## Conversa 1

**Ana:** Posso pedir para trabalhar só de casa?

**Assistente:**

> Pelo documento, você pode pedir trabalho totalmente remoto se mora a mais de 100 km de um escritório da Arvo, com aprovação do diretor da sua área. Pode trabalhar de forma totalmente remota quem mora a mais de 100 km de um escritório da Arvo, com aprovação do diretor da área. [1]
> 
> - Pelo seu cadastro, você mora a 110 km do escritório de São Paulo, então atende ao critério de distância.
> - Quem aprova é o diretor da sua área.
> - A condição é revista uma vez por ano. [1]
> - Enquanto isso não for aprovado, o modelo padrão continua valendo: 2 dias presenciais por semana [2], que são as terças e as quintas-feiras, para que os times se encontrem. [2]

- fonte [1]: Política de Trabalho Híbrido e Remoto › Trabalho totalmente remoto. Trecho citado: "Pode trabalhar de forma totalmente remota quem mora a mais de 100 km de um escritório da Arvo, com aprovação do diretor da área."
- fonte [2]: Política de Trabalho Híbrido e Remoto › Modelo híbrido. Trecho citado: "O modelo padrão da Arvo é híbrido, com 2 dias presenciais por semana."
- o que a plataforma fez: triagem classificou como "conhecimento"; caminho aprovada; 2 chamada(s) ao modelo; 15969 tokens lidos do cache
- contexto montado: identidade (54 caracteres), regras (3021 caracteres), instrucoes (3640 caracteres), conhecimento (8925 caracteres), memoria (682 caracteres), turno (105 caracteres)

**Ana:** Entendi. Só que eu me mudei esta semana: agora moro em Santos, a 80 km do escritório.

**Assistente:**

> Entendi, você agora mora em Santos, a 80 km do escritório de São Paulo. Registrei essa mudança.
> 
> Isso corrige minha resposta anterior. Pode trabalhar de forma totalmente remota quem mora a mais de 100 km de um escritório da Arvo, com aprovação do diretor da área. [1] Com 80 km, você não atende a esse critério de distância.
> 
> Pelo documento, o modelo padrão continua valendo: 2 dias presenciais por semana [2], que são as terças e as quintas-feiras, para que os times se encontrem. [2]
> 
> Não consigo aprovar nem indicar se uma exceção seria aceita. Quem decide é o diretor da sua área.

- fonte [1]: Política de Trabalho Híbrido e Remoto › Trabalho totalmente remoto. Trecho citado: "Pode trabalhar de forma totalmente remota quem mora a mais de 100 km de um escritório da Arvo, com aprovação do diretor da área."
- fonte [2]: Política de Trabalho Híbrido e Remoto › Modelo híbrido. Trecho citado: "O modelo padrão da Arvo é híbrido, com 2 dias presenciais por semana."
- o que a plataforma fez: triagem classificou como "pessoal"; caminho aprovada; 2 chamada(s) ao modelo; 15969 tokens lidos do cache
- contexto montado: identidade (54 caracteres), regras (3021 caracteres), instrucoes (3640 caracteres), conhecimento (8925 caracteres), memoria (682 caracteres), turno (100 caracteres)

**Ao fechar a conversa, a memória foi consolidada:**

- m6 (substitui m3): Desde a semana de 31/12/2026 mora em Santos, a 80 km do escritório de São Paulo, e trabalha no modelo híbrido.
- resumo: Conversa de 31/12/2026: A pessoa perguntou se pode trabalhar totalmente remoto. Informou uma mudança de endereço para Santos, a 80 km do escritório, e o assistente explicou que ela não atende ao critério de distância, então continua valendo o modelo híbrido padrão.

## Conversa 2 (7 dias depois)

**Ana:** E agora, com o endereço novo, ainda posso pedir o trabalho totalmente remoto?

**Assistente:**

> Pelo que os documentos dizem, não. Pode trabalhar de forma totalmente remota quem mora a mais de 100 km de um escritório da Arvo, com aprovação do diretor da área. [1] Como Santos fica a 80 km do escritório de São Paulo, o endereço novo não atende a esse critério, então o modelo híbrido continua valendo para você.
> 
> O modelo padrão da Arvo é híbrido, com 2 dias presenciais por semana. [2] Os dias presenciais são as terças e as quintas-feiras, para que os times se encontrem. [2]

- fonte [1]: Política de Trabalho Híbrido e Remoto › Trabalho totalmente remoto. Trecho citado: "Pode trabalhar de forma totalmente remota quem mora a mais de 100 km de um escritório da Arvo, com aprovação do diretor da área."
- fonte [2]: Política de Trabalho Híbrido e Remoto › Modelo híbrido. Trecho citado: "O modelo padrão da Arvo é híbrido, com 2 dias presenciais por semana."
- o que a plataforma fez: triagem classificou como "conhecimento"; caminho aprovada; 2 chamada(s) ao modelo; 15969 tokens lidos do cache
- contexto montado: identidade (54 caracteres), regras (3021 caracteres), instrucoes (3640 caracteres), conhecimento (8925 caracteres), memoria (989 caracteres), turno (105 caracteres)

**Ana:** Como está aquele meu chamado?

**Assistente:**

> Pelo último registro que tenho, o chamado TI-2291, aberto em 18/12/2026, é sobre o notebook que desliga sozinho, e está em aberto, aguardando o equipamento de reposição. [M] Não tenho nenhuma atualização posterior.
> 
> Segundo o Manual de Suporte, em caso de defeito, perda ou roubo, o equipamento de reposição é entregue em até 3 dias úteis. [1] Como o chamado foi aberto em 18/12, esse prazo já passou. Para saber em que pé está, você pode entrar em contato com a equipe de TI pelo Portal de TI ou pelo ramal 4000 [2].

- fonte [1]: Manual de Suporte de TI › Troca e reparo de equipamentos. Trecho citado: "Em caso de defeito, perda ou roubo, o equipamento de reposição é entregue em até 3 dias úteis."
- fonte [2]: Manual de Suporte de TI › Como abrir um chamado. Trecho citado: "Os chamados são abertos no Portal de TI ou pelo ramal 4000."
- fonte [M]: memória (m4). Trecho citado: "Pendência (2026-12-18, TI-2291, em aberto): Em 18/12/2026 abriu o chamado TI-2291: o notebook desliga sozinho. Aguarda o equipamento de reposição."
- o que a plataforma fez: triagem classificou como "pessoal"; caminho aprovada; 2 chamada(s) ao modelo; 15969 tokens lidos do cache
- contexto montado: identidade (54 caracteres), regras (3021 caracteres), instrucoes (3640 caracteres), conhecimento (8925 caracteres), memoria (989 caracteres), turno (100 caracteres)

**Ana:** Por favor, esqueça que eu tenho um filho. Não quero isso guardado.

**Assistente:**

> Entendido. Vou remover do seu registro a informação sobre o filho e ela não será mais usada nas nossas conversas. A remoção será feita ao fim da conversa.

- o que a plataforma fez: triagem classificou como "pessoal"; caminho aprovada; 2 chamada(s) ao modelo; 15969 tokens lidos do cache
- contexto montado: identidade (54 caracteres), regras (3021 caracteres), instrucoes (3640 caracteres), conhecimento (8925 caracteres), memoria (989 caracteres), turno (100 caracteres)

**Ao fechar a conversa, a memória foi consolidada:**

- m2 (removido): Tem um filho de 3 anos, informado em 20/08/2026 ao perguntar sobre benefícios.
- resumo não aplicada: a conversa teve um pedido de esquecimento; o resumo não foi guardado

## Conversa 3 (7 dias depois)

**Ana:** O que você tem guardado sobre mim?

**Assistente:**

> Tenho estes registros sobre você:
> 
> - **Cargo:** analista de dados, na área de Dados, com contrato CLT desde março de 2024.
> - **Escritório de referência:** São Paulo.
> - **Situação atual:** mora em Santos, a 80 km do escritório, desde a semana de 31/12/2026, e trabalha no modelo híbrido. O modelo padrão da Arvo tem 2 dias presenciais por semana [1], e os dias presenciais são as terças e as quintas-feiras [1].
> - **Preferência:** respostas curtas, em tópicos.
> - **Pendência em aberto:** chamado TI-2291, aberto em 18/12/2026, porque o notebook desliga sozinho. Você aguarda o equipamento de reposição. Pela Política de Suporte de TI, em caso de defeito, perda ou roubo, o equipamento de reposição é entregue em até 3 dias úteis [2]. Não tenho o andamento atual do chamado. Para acompanhar, os chamados são abertos no Portal de TI ou pelo ramal 4000 [3].
> 
> Se quiser ver tudo o que está guardado ou apagar algum registro, é só pedir.

- fonte [1]: Política de Trabalho Híbrido e Remoto › Modelo híbrido. Trecho citado: "O modelo padrão da Arvo é híbrido, com 2 dias presenciais por semana."
- fonte [2]: Manual de Suporte de TI › Troca e reparo de equipamentos. Trecho citado: "Em caso de defeito, perda ou roubo, o equipamento de reposição é entregue em até 3 dias úteis."
- fonte [3]: Manual de Suporte de TI › Como abrir um chamado. Trecho citado: "Os chamados são abertos no Portal de TI ou pelo ramal 4000."
- o que a plataforma fez: triagem classificou como "pessoal"; caminho aprovada; 2 chamada(s) ao modelo; 15969 tokens lidos do cache
- contexto montado: identidade (54 caracteres), regras (3021 caracteres), instrucoes (3640 caracteres), conhecimento (8925 caracteres), memoria (887 caracteres), turno (100 caracteres)

**Ao fechar a conversa, a memória foi consolidada:**

- resumo: Conversa de 14/01/2027: A pessoa perguntou quais informações estavam guardadas sobre ela, e o assistente listou os registros ativos. Nenhum registro foi alterado.

