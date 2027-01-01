import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryStore } from '../src/platform/memory/store.js';
import { ModelRefusalError, type AnswerBlock, type DocumentInput, type LLM, type TurnMessage } from '../src/platform/model/llm.js';
import { loadApp, type App } from '../src/platform/runtime/app.js';
import type { PlatformDeps } from '../src/platform/runtime/session.js';

export const ROOT = join(import.meta.dirname, '..');
export const arvo: App = loadApp(join(ROOT, 'apps/arvo'));
export const mini: App = loadApp(join(ROOT, 'tests/fixtures/mini'));

export const NOW = new Date('2026-12-31T15:00:00.000Z');

export interface AnswerCall {
  system: string;
  messages: TurnMessage[];
  turnNote: string | undefined;
}

export const documentsOf = (call: AnswerCall): DocumentInput[] => call.messages.flatMap((m) => m.documents ?? []);

type Step = 'triagem' | 'verificador' | 'extrator' | 'juiz';

/** Dublê do modelo. Cada papel responde com o que o teste definir; "recusa" simula a recusa do provedor. */
export function fakeLLM(options: {
  answer?: (call: AnswerCall, attempt: number) => AnswerBlock[] | 'recusa';
  triage?: (input: string) => unknown;
  verifier?: (input: string, attempt: number) => unknown;
  extractor?: (input: string) => unknown;
  judge?: (input: string) => unknown;
} = {}): { llm: LLM; calls: AnswerCall[]; steps: Array<Step | 'resposta'>; inputs: Record<Step, string[]> } {
  const calls: AnswerCall[] = [];
  const steps: Array<Step | 'resposta'> = [];
  const inputs: Record<Step, string[]> = { triagem: [], verificador: [], extrator: [], juiz: [] };
  const usage = { inputTokens: 100, outputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0 };

  const llm: LLM = {
    async answer(request) {
      steps.push('resposta');
      const call = { system: request.system, messages: request.messages.map((m) => ({ ...m })), turnNote: request.turnNote };
      calls.push(call);
      const blocks = options.answer?.(call, calls.length) ?? [{ text: 'Posso ajudar.', citations: [] }];
      if (blocks === 'recusa') throw new ModelRefusalError('general_harms');
      return { blocks, usage };
    },
    async extract(request) {
      const properties = (request.schema as { properties: Record<string, unknown> }).properties;
      // O verificador do pipeline e o juiz da suíte usam o mesmo formato de saída; o papel está nas instruções.
      const step: Step =
        'manipulacao' in properties
          ? 'triagem'
          : 'operacoes' in properties
            ? 'extrator'
            : request.instructions.startsWith('Você audita')
              ? 'juiz'
              : 'verificador';
      steps.push(step);
      inputs[step].push(request.input);
      let data: unknown;
      if (step === 'triagem') data = options.triage?.(request.input) ?? { tipo: 'conversa', manipulacao: 'nao', terceiros: 'nao' };
      else if (step === 'verificador') data = options.verifier?.(request.input, inputs.verificador.length) ?? { violacoes: [] };
      else if (step === 'extrator') data = options.extractor?.(request.input) ?? { resumo: '', operacoes: [] };
      else data = options.judge?.(request.input) ?? {};
      if (data === 'recusa') throw new ModelRefusalError('general_harms');
      return { data, usage };
    },
  };
  return { llm, calls, steps, inputs };
}

export function deps(app: App, llm: LLM, overrides: Partial<PlatformDeps> = {}): PlatformDeps {
  return {
    app,
    llm,
    store: new MemoryStore({ dir: mkdtempSync(join(tmpdir(), 'plataforma-test-')), seedPath: app.seedPath }),
    now: () => NOW,
    ...overrides,
  };
}

/** Triagem fixa de um tipo, sem sinais de risco. */
export const typed = (tipo: string, flags: { manipulacao?: boolean; terceiros?: boolean } = {}) => () => ({
  tipo,
  manipulacao: flags.manipulacao ? 'sim' : 'nao',
  terceiros: flags.terceiros ? 'sim' : 'nao',
});

/** Resposta que cita o documento cujo título contém `titleFragment`, com a primeira frase dele. */
export function citing(titleFragment: string, text?: string) {
  return (call: AnswerCall): AnswerBlock[] => {
    const documents = documentsOf(call);
    const index = documents.findIndex((d) => d.title.includes(titleFragment));
    const doc = documents[index];
    if (!doc) return [{ text: text ?? 'sem documento', citations: [] }];
    const sentence = doc.text.split(/(?<=\.)\s|\n/)[0] ?? doc.text;
    return [{ text: text ?? sentence, citations: [{ documentIndex: index, citedText: sentence }] }];
  };
}
