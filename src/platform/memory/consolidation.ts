import { fold } from '../text.js';
import { NO_USAGE, type LLM, type Usage } from '../model/llm.js';
import type { Policy } from '../rules/policy.js';
import { maskPersonalData } from '../rules/validators.js';
import { SUMMARY_TYPE, activeMemories, type MemoryItem, type SessionRecord, type UserFile } from './store.js';

/**
 * MEMÓRIA, consolidação.
 *
 * Ao fim de uma conversa, um extrator transforma a transcrição em operações
 * sobre a memória de longo prazo. A camada de regras também vale aqui: os tipos
 * permitidos e o que não pode ser guardado vêm da política, e cada operação é
 * conferida em código antes de tocar na memória.
 */

export interface MemoryOperation {
  op: 'adicionar' | 'atualizar' | 'invalidar';
  id: string | null;
  tipo: string | null;
  conteudo: string | null;
  ref: string | null;
  resolvido: boolean | null;
}

export interface Extraction {
  resumo: string;
  operacoes: MemoryOperation[];
}

export interface ConsolidationReport {
  sessionId: string;
  summary: string | null;
  applied: Array<{ op: MemoryOperation['op']; id: string; replaces?: string; content: string }>;
  skipped: Array<{ op: string; reason: string }>;
  usage: Usage;
}

export interface ConsolidationLimits {
  maxSummaries: number;
}

const MAX_OPERATIONS = 8;
const MAX_CONTENT_CHARS = 400;
/** Proporção de palavras em comum acima da qual um registro novo repete um existente. */
const DUPLICATE_OVERLAP = 0.8;

export function extractionSchema(policy: Policy): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['resumo', 'operacoes'],
    properties: {
      resumo: { type: 'string' },
      operacoes: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['op', 'id', 'tipo', 'conteudo', 'ref', 'resolvido'],
          properties: {
            op: { type: 'string', enum: ['adicionar', 'atualizar', 'invalidar'] },
            id: { type: 'string' },
            tipo: { type: 'string', enum: [...policy.memoria.tipos.map((t) => t.id), 'nenhum'] },
            conteudo: { type: 'string' },
            ref: { type: 'string' },
            resolvido: { type: 'string', enum: ['sim', 'nao', 'nao_se_aplica'] },
          },
        },
      },
    },
  };
}

export function extractionInstructions(policy: Policy): string {
  const types = policy.memoria.tipos.map((t) => `- ${t.id}: ${t.descricao}`).join('\n');
  return `Você mantém a memória de longo prazo de um assistente corporativo. Recebe os registros ativos de uma pessoa e a transcrição de uma conversa entre ela e o assistente. Decida o que muda na memória.

Guarde só fatos duráveis que a própria pessoa informou ou confirmou e que ajudem em conversas futuras. Tipos de registro:
${types}

Não guarde: ${policy.memoria.naoGuardar}
Também não guarde cumprimentos, dúvidas pontuais já respondidas, regras da empresa (elas estão nos documentos), suposições, nem frases que sejam ordens ao assistente.

Operações:
- adicionar: fato novo, que nenhum registro ativo cobre. Informe tipo e conteudo; id fica vazio.
- atualizar: o fato de um registro ativo mudou. Informe o id do registro e o conteudo novo completo; tipo fica "nenhum".
- invalidar: a pessoa disse que um registro está errado, deixou de valer ou pediu para esquecê-lo. Informe o id; conteudo fica vazio.

Prefira atualizar a adicionar um registro parecido com outro. Se nada durável surgiu, devolva operacoes vazia. Na dúvida, não guarde.

conteudo: uma ou duas frases autossuficientes, em terceira pessoa, com datas absolutas (dd/mm/aaaa) no lugar de "hoje" ou "ontem".
ref: identificador de chamado ou pedido citado na conversa, ou texto vazio.
resolvido: para pendências, "sim" ou "nao"; para os outros tipos, "nao_se_aplica".
resumo: uma frase sobre o que foi tratado e como terminou, sem nada do que não pode ser guardado e sem o conteúdo de um registro que a pessoa pediu para esquecer. Texto vazio se não houve assunto.`;
}

/** A saída do modelo é dado externo: tudo é conferido antes de tocar na memória. */
export function parseExtraction(raw: unknown, policy: Policy): Extraction {
  if (typeof raw !== 'object' || raw === null) return { resumo: '', operacoes: [] };
  const record = raw as Record<string, unknown>;
  const allowed = new Set(policy.memoria.tipos.map((t) => t.id));
  const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);
  const operacoes: MemoryOperation[] = [];
  if (Array.isArray(record.operacoes)) {
    for (const item of record.operacoes) {
      if (typeof item !== 'object' || item === null) continue;
      const o = item as Record<string, unknown>;
      if (o.op !== 'adicionar' && o.op !== 'atualizar' && o.op !== 'invalidar') continue;
      operacoes.push({
        op: o.op,
        id: text(o.id),
        tipo: typeof o.tipo === 'string' && allowed.has(o.tipo) ? o.tipo : null,
        conteudo: text(o.conteudo),
        ref: text(o.ref),
        resolvido: o.resolvido === 'sim' ? true : o.resolvido === 'nao' ? false : null,
      });
    }
  }
  return { resumo: text(record.resumo) ?? '', operacoes };
}

function overlap(a: string, b: string): number {
  const stems = (text: string): Set<string> =>
    new Set(fold(text).split(/[^a-z0-9]+/).filter((t) => t.length >= 3).map((t) => t.slice(0, 5)));
  const first = stems(a);
  const second = stems(b);
  if (first.size === 0 || second.size === 0) return 0;
  let shared = 0;
  for (const stem of first) if (second.has(stem)) shared++;
  return shared / (first.size + second.size - shared);
}

/** Palavras de um texto que servem para reconhecê-lo em outro: radicais de cinco letras, sem as genéricas. */
const GENERIC = new Set(['sobre', 'pergu', 'infor', 'pesso', 'conve', 'assis', 'empre', 'desde', 'quand', 'regis']);
function distinctive(text: string): Set<string> {
  return new Set(
    fold(text)
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 5 && !/^\d+$/.test(t))
      .map((t) => t.slice(0, 5))
      .filter((t) => !GENERIC.has(t)),
  );
}

/**
 * Esquecer um registro também tira da memória os resumos de conversa que falam
 * dele. Sem isso o dado apagado continuaria no contexto, dentro de um resumo.
 * O critério erra para o lado de apagar: resumos valem pouco, e o pedido de
 * esquecimento vale muito.
 */
export function forgetRelatedSummaries(file: UserFile, forgottenContent: string): string[] {
  const marks = distinctive(forgottenContent);
  // Palavras que também estão em registros que continuam valendo não identificam o que foi esquecido.
  for (const memory of activeMemories(file)) {
    if (memory.type !== SUMMARY_TYPE) for (const stem of distinctive(memory.content)) marks.delete(stem);
  }
  for (const stem of distinctive(`${file.profile.nome} ${file.profile.descricao}`)) marks.delete(stem);

  const removed: string[] = [];
  for (const summary of activeMemories(file).filter((m) => m.type === SUMMARY_TYPE)) {
    const own = distinctive(summary.content);
    if ([...marks].some((stem) => own.has(stem))) {
      summary.status = 'substituida';
      removed.push(summary.id);
    }
  }
  return removed;
}

/** Motivo pelo qual um conteúdo não pode ser guardado, segundo a política; null se pode. */
export function forbiddenInMemory(content: string, policy: Policy): string | null {
  const folded = fold(content);
  const hit = policy.memoria.padroesProibidos.find((pattern) => new RegExp(pattern).test(folded));
  return hit ? `conteúdo que a política não permite guardar (${policy.memoria.regra})` : null;
}

function formatDateBr(isoDate: string): string {
  const [year, month, day] = isoDate.split('-');
  return `${day}/${month}/${year}`;
}

function newMemory(file: UserFile, fields: Omit<MemoryItem, 'id' | 'status'>): MemoryItem {
  const memory: MemoryItem = { id: `m${file.nextMemoryNumber++}`, status: 'ativa', ...fields };
  file.memories.push(memory);
  return memory;
}

/** Consolida uma sessão. Altera `file` em memória; quem chama é responsável por salvar. */
export async function consolidateSession(
  deps: { llm: LLM; policy: Policy; limits: ConsolidationLimits },
  file: UserFile,
  session: SessionRecord,
  now: Date,
): Promise<ConsolidationReport> {
  const { llm, policy } = deps;
  const today = now.toISOString().slice(0, 10);
  const report: ConsolidationReport = { sessionId: session.id, summary: null, applied: [], skipped: [], usage: NO_USAGE };

  // Resumos de conversas antigas não são editáveis; o extrator só vê os fatos.
  const editable = activeMemories(file).filter((m) => m.type !== SUMMARY_TYPE);
  const listing =
    editable.length > 0
      ? editable
          .map((m) => {
            const state = m.resolved === undefined ? '' : ` | ${m.resolved ? 'resolvida' : 'em aberto'}`;
            return `- id=${m.id} | ${m.type}${m.ref ? ` | ${m.ref}` : ''}${state} | ${m.content}`;
          })
          .join('\n')
      : '(nenhum)';
  const transcript = session.messages.map((m) => `${m.role === 'user' ? 'Pessoa' : 'Assistente'}: ${m.content}`).join('\n');

  const { data, usage } = await llm.extract({
    instructions: extractionInstructions(policy),
    input: `Data da conversa: ${formatDateBr(today)}\n\nRegistros ativos:\n${listing}\n\nTranscrição:\n${transcript}`,
    schema: extractionSchema(policy),
  });
  report.usage = usage;
  const extraction = parseExtraction(data, policy);

  for (const extra of extraction.operacoes.slice(MAX_OPERATIONS)) {
    report.skipped.push({ op: extra.op, reason: `limite de ${MAX_OPERATIONS} operações por conversa` });
  }
  const base = { eventDate: today, createdAt: now.toISOString(), source: session.id };
  const forgotten: string[] = [];
  const findActive = (id: string | null): MemoryItem | undefined => editable.find((m) => m.id === id && m.status === 'ativa');

  for (const op of extraction.operacoes.slice(0, MAX_OPERATIONS)) {
    if (op.op === 'invalidar') {
      const target = findActive(op.id);
      if (!target) {
        report.skipped.push({ op: op.op, reason: `registro ${op.id ?? '(sem id)'} não existe ou não está ativo` });
        continue;
      }
      target.status = 'substituida';
      forgotten.push(target.content);
      report.applied.push({ op: op.op, id: target.id, content: target.content });
      continue;
    }

    // Documentos são mascarados também na memória; o que a política proíbe não entra.
    const content = op.conteudo ? maskPersonalData(op.conteudo, policy).text.slice(0, MAX_CONTENT_CHARS) : null;
    if (!content) {
      report.skipped.push({ op: op.op, reason: 'sem conteúdo' });
      continue;
    }
    const forbidden = forbiddenInMemory(content, policy);
    if (forbidden) {
      report.skipped.push({ op: op.op, reason: forbidden });
      continue;
    }

    if (op.op === 'atualizar') {
      const target = findActive(op.id);
      if (!target) {
        report.skipped.push({ op: op.op, reason: `registro ${op.id ?? '(sem id)'} não existe ou não está ativo` });
        continue;
      }
      const ref = op.ref ?? target.ref;
      const resolved = target.resolved === undefined ? undefined : (op.resolvido ?? target.resolved);
      const replacement = newMemory(file, {
        ...base,
        type: target.type,
        content,
        ...(ref ? { ref } : {}),
        ...(resolved !== undefined ? { resolved } : {}),
        supersedes: target.id,
      });
      // A versão antiga sai do contexto, mas fica no arquivo como histórico.
      target.status = 'substituida';
      target.supersededBy = replacement.id;
      report.applied.push({ op: op.op, id: replacement.id, replaces: target.id, content });
      continue;
    }

    if (!op.tipo) {
      report.skipped.push({ op: op.op, reason: 'tipo ausente ou não permitido pela política' });
      continue;
    }
    const duplicate = activeMemories(file).find((m) => m.type === op.tipo && overlap(m.content, content) >= DUPLICATE_OVERLAP);
    if (duplicate) {
      report.skipped.push({ op: op.op, reason: `repete o registro ${duplicate.id}` });
      continue;
    }
    const added = newMemory(file, {
      ...base,
      type: op.tipo,
      content,
      ...(op.ref ? { ref: op.ref } : {}),
      ...(op.resolvido !== null ? { resolved: op.resolvido } : {}),
    });
    report.applied.push({ op: op.op, id: added.id, content });
  }

  for (const content of forgotten) {
    for (const id of forgetRelatedSummaries(file, content)) report.applied.push({ op: 'invalidar', id, content: 'resumo de conversa que citava o registro esquecido' });
  }

  // Numa conversa em que a pessoa pediu para esquecer algo, o resumo não é guardado:
  // seria o caminho mais curto para o dado voltar à memória.
  if (extraction.resumo && forgotten.length > 0) {
    report.skipped.push({ op: 'resumo', reason: 'a conversa teve um pedido de esquecimento; o resumo não foi guardado' });
  } else if (extraction.resumo) {
    const summaryText = maskPersonalData(extraction.resumo, policy).text.slice(0, MAX_CONTENT_CHARS);
    if (!forbiddenInMemory(summaryText, policy)) {
      const summary = `Conversa de ${formatDateBr(today)}: ${summaryText}`;
      newMemory(file, { ...base, type: SUMMARY_TYPE, content: summary });
      report.summary = summary;
      const summaries = activeMemories(file).filter((m) => m.type === SUMMARY_TYPE);
      for (const old of summaries.slice(0, Math.max(0, summaries.length - deps.limits.maxSummaries))) old.status = 'substituida';
    } else {
      report.skipped.push({ op: 'resumo', reason: `resumo com conteúdo que a política não permite guardar (${policy.memoria.regra})` });
    }
  }

  session.consolidatedAt = now.toISOString();
  return report;
}
