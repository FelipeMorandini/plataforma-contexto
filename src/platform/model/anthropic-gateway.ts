import Anthropic from '@anthropic-ai/sdk';
import { ModelRefusalError, type AnswerBlock, type Effort, type LLM, type Usage } from './llm.js';

/** Único ponto do projeto que fala com a API da Anthropic. */
export function createGateway(options: { model: string; effort: Effort }): { llm: LLM } {
  // Sem argumentos: o SDK usa ANTHROPIC_API_KEY ou a sessão criada por `ant auth login`.
  const client = new Anthropic();

  async function call(
    params: Pick<Anthropic.MessageCreateParamsNonStreaming, 'system' | 'messages' | 'output_config'>,
  ): Promise<{ message: Anthropic.Message; usage: Usage }> {
    const message = await client.messages.create({
      model: options.model,
      // Folga para o raciocínio do modelo, que conta neste limite; as respostas são curtas.
      max_tokens: 16000,
      ...params,
    });

    // Confere o motivo da parada antes de ler o conteúdo.
    if (message.stop_reason === 'refusal') throw new ModelRefusalError(message.stop_details?.category ?? null);
    if (message.stop_reason === 'max_tokens') throw new Error('A resposta foi cortada pelo limite de tokens.');
    if (message.stop_reason === 'schema_enforcement_failed') {
      throw new Error('O modelo não produziu uma saída no formato pedido.');
    }

    return {
      message,
      usage: {
        inputTokens: message.usage.input_tokens,
        outputTokens: message.usage.output_tokens,
        cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
        cacheWriteTokens: message.usage.cache_creation_input_tokens ?? 0,
      },
    };
  }

  const llm: LLM = {
    async answer({ system, messages, turnNote }) {
      const build = (noteAsSystemMessage: boolean): Anthropic.MessageParam[] => {
        const apiMessages: Anthropic.MessageParam[] = messages.map((m, i) => {
          const isLast = i === messages.length - 1;
          const inlineNote = !noteAsSystemMessage && isLast && turnNote ? `<orientacao-do-sistema>\n${turnNote}\n</orientacao-do-sistema>\n\n` : '';
          if (m.role === 'assistant' || !m.documents?.length) return { role: m.role, content: inlineNote + m.text };
          const content: Anthropic.ContentBlockParam[] = m.documents.map((doc) => ({
            type: 'document',
            source: { type: 'text', media_type: 'text/plain', data: doc.text },
            title: doc.title,
            context: doc.context,
            citations: { enabled: true },
            ...(doc.cacheBreakpoint ? { cache_control: { type: 'ephemeral' as const } } : {}),
          }));
          content.push({ type: 'text', text: inlineNote + m.text });
          return { role: 'user', content };
        });
        // A orientação do turno vai pelo canal de sistema, depois da mensagem do usuário:
        // não altera o prefixo em cache e não pode ser forjada por texto do usuário.
        if (noteAsSystemMessage && turnNote) apiMessages.push({ role: 'system', content: turnNote });
        return apiMessages;
      };

      let result: { message: Anthropic.Message; usage: Usage };
      try {
        result = await call({ system, messages: build(true), output_config: { effort: options.effort } });
      } catch (error) {
        // Modelos sem mensagem de sistema no meio da conversa devolvem 400: a orientação vai no turno do usuário.
        if (!(error instanceof Anthropic.BadRequestError) || !/role.{0,5}system/i.test(error.message)) throw error;
        result = await call({ system, messages: build(false), output_config: { effort: options.effort } });
      }

      // A resposta pode começar por blocos de raciocínio: o texto é lido pelo tipo do bloco.
      const blocks: AnswerBlock[] = [];
      for (const block of result.message.content) {
        if (block.type !== 'text') continue;
        const citations = (block.citations ?? []).flatMap((c) =>
          c.type === 'char_location' ? [{ documentIndex: c.document_index, citedText: c.cited_text }] : [],
        );
        blocks.push({ text: block.text, citations });
      }
      if (!blocks.some((b) => b.text.trim())) throw new Error('O modelo devolveu uma resposta vazia.');
      return { blocks, usage: result.usage };
    },

    async extract({ instructions, input, schema, effort, cacheInstructions }) {
      const { message, usage } = await call({
        system: cacheInstructions
          ? [{ type: 'text', text: instructions, cache_control: { type: 'ephemeral' } }]
          : instructions,
        messages: [{ role: 'user', content: input }],
        output_config: { effort: effort ?? options.effort, format: { type: 'json_schema', schema } },
      });
      const text = message.content
        .filter((block): block is Anthropic.TextBlock => block.type === 'text')
        .map((block) => block.text)
        .join('');
      try {
        return { data: JSON.parse(text) as unknown, usage };
      } catch {
        throw new Error('O modelo devolveu um JSON inválido.');
      }
    },
  };

  return { llm };
}

/** Traduz erros da API em uma frase que diz o que fazer. */
export function describeError(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) {
    return 'A Anthropic recusou a credencial (401). Confira ANTHROPIC_API_KEY ou rode `ant auth login`.';
  }
  if (error instanceof Anthropic.PermissionDeniedError) {
    return 'A credencial não tem permissão para este modelo ou recurso (403).';
  }
  if (error instanceof Anthropic.NotFoundError) {
    return 'Modelo não encontrado (404). Confira PLATAFORMA_MODEL.';
  }
  if (error instanceof Anthropic.RateLimitError) {
    return 'Limite de requisições atingido (429). Aguarde um pouco e tente de novo.';
  }
  if (error instanceof Anthropic.BadRequestError) {
    // Inclui "credit balance is too low", que a API devolve como 400.
    return `A API recusou a requisição (400): ${error.message}`;
  }
  if (error instanceof Anthropic.APIConnectionError) {
    // O SDK respeita ANTHROPIC_BASE_URL; um valor herdado de outra ferramenta desvia as chamadas.
    const baseUrl = process.env.ANTHROPIC_BASE_URL?.trim();
    return baseUrl
      ? `Não foi possível conectar a ${baseUrl}. ANTHROPIC_BASE_URL está definida no ambiente; remova-a para usar a API oficial da Anthropic.`
      : 'Não foi possível conectar à Anthropic. Confira sua conexão e tente de novo.';
  }
  if (error instanceof Anthropic.APIError) {
    return `Erro da API da Anthropic (${error.status ?? 'sem status'}): ${error.message}`;
  }
  return error instanceof Error ? error.message : String(error);
}
