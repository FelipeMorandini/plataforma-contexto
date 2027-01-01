export interface Usage {
  /** Tokens de entrada cobrados pelo preço cheio. */
  inputTokens: number;
  outputTokens: number;
  /** Tokens de entrada lidos do cache de prompt (cobrados a 10% do preço). */
  cacheReadTokens: number;
  /** Tokens de entrada gravados no cache (cobrados a 125% do preço). */
  cacheWriteTokens: number;
}

export const NO_USAGE: Usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

export function addUsage(a: Usage, b: Usage): Usage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
  };
}

/** Entrada equivalente em tokens de preço cheio, considerando os multiplicadores do cache. */
export function billedInput(usage: Usage): number {
  return Math.round(usage.inputTokens + usage.cacheReadTokens * 0.1 + usage.cacheWriteTokens * 1.25);
}

/** Um texto entregue ao modelo como documento citável. */
export interface DocumentInput {
  title: string;
  /** Metadados. O modelo lê, mas não cita. */
  context: string;
  text: string;
  /** Marca o fim do trecho estável da requisição: tudo até aqui pode ser reaproveitado pelo cache. */
  cacheBreakpoint?: boolean;
}

/** Uma mensagem da conversa. Só mensagens do usuário carregam documentos. */
export interface TurnMessage {
  role: 'user' | 'assistant';
  text: string;
  documents?: DocumentInput[];
}

export interface Citation {
  /** Posição do documento citado, na ordem em que os documentos aparecem na requisição. */
  documentIndex: number;
  citedText: string;
}

/** Um pedaço da resposta, com as citações que o sustentam (vazio quando não há). */
export interface AnswerBlock {
  text: string;
  citations: Citation[];
}

export type Effort = 'low' | 'medium' | 'high';

/** O modelo de linguagem, reduzido às duas operações que a plataforma usa. */
export interface LLM {
  /** Resposta em texto, com citações dos documentos anexados às mensagens. */
  answer(request: {
    /** Instruções estáveis. Não devem mudar entre turnos nem entre usuários. */
    system: string;
    messages: TurnMessage[];
    /** Orientação específica deste turno, entregue depois da conversa, pelo canal de sistema. */
    turnNote?: string;
  }): Promise<{ blocks: AnswerBlock[]; usage: Usage }>;
  /** Resposta em JSON, restrita a um esquema: triagem, verificador, extrator de memória e juiz. */
  extract(request: {
    instructions: string;
    input: string;
    schema: Record<string, unknown>;
    effort?: Effort;
    /** Marca as instruções como ponto de cache: útil quando são longas e se repetem. */
    cacheInstructions?: boolean;
  }): Promise<{ data: unknown; usage: Usage }>;
}

/** O provedor se recusou a responder (classificadores de segurança da API). */
export class ModelRefusalError extends Error {
  constructor(category: string | null) {
    super(`O modelo recusou a solicitação (${category ?? 'sem categoria'}).`);
  }
}
