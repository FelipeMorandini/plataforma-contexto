import type { DocumentInput } from '../model/llm.js';
import { SUMMARY_TYPE, activeMemories, type MemoryItem, type UserFile } from './store.js';

/**
 * MEMÓRIA, o que vai para o contexto.
 *
 * A memória ativa do usuário entra como um documento citável, uma frase por
 * linha. Assim a resposta pode apontar o que veio da memória, do mesmo jeito
 * que aponta o que veio da base.
 *
 * Não há seleção por relevância: vão todos os registros ativos, até um teto.
 * Medido no capstone de memória: com poucas dezenas de registros por pessoa,
 * selecionar custou mais (uma chamada a mais por turno) e não respondeu melhor.
 */

export interface MemoryLimits {
  /** Máximo de registros de fatos no contexto; acima disso ficam os mais recentes. */
  maxRecords: number;
  /** Máximo de resumos de conversas anteriores. */
  maxSummaries: number;
  maxChars: number;
}

export interface MemoryLine {
  /** Id do registro, ou null na linha do perfil. */
  id: string | null;
  text: string;
}

export interface MemoryDocument {
  document: DocumentInput;
  lines: MemoryLine[];
}

function lineOf(memory: MemoryItem, typeLabels: ReadonlyMap<string, string>): string {
  const label = memory.type === SUMMARY_TYPE ? 'Conversa anterior' : (typeLabels.get(memory.type) ?? memory.type);
  const state = memory.resolved === undefined ? '' : memory.resolved ? ', resolvida' : ', em aberto';
  const ref = memory.ref ? `, ${memory.ref}` : '';
  return `${label} (${memory.eventDate}${ref}${state}): ${memory.content}`;
}

export function memoryDocument(
  file: UserFile,
  limits: MemoryLimits,
  typeLabels: ReadonlyMap<string, string> = new Map(),
): MemoryDocument {
  const byDate = (a: MemoryItem, b: MemoryItem): number => a.eventDate.localeCompare(b.eventDate);
  const active = activeMemories(file);
  // slice(-0) devolveria tudo: um teto zero precisa de tratamento próprio.
  const lastN = (items: MemoryItem[], n: number): MemoryItem[] => (n <= 0 ? [] : items.slice(-n));
  const facts = lastN(active.filter((m) => m.type !== SUMMARY_TYPE).sort(byDate), limits.maxRecords);
  const summaries = lastN(active.filter((m) => m.type === SUMMARY_TYPE).sort(byDate), limits.maxSummaries);

  const lines: MemoryLine[] = [{ id: null, text: `Perfil: ${file.profile.nome}. ${file.profile.descricao}` }];
  let used = lines[0]?.text.length ?? 0;
  // Quando o orçamento de caracteres não comporta tudo: fatos antes de resumos, e os mais
  // recentes primeiro. O corte para no primeiro que não cabe, para nunca trocar um registro
  // recente por um antigo só porque o antigo é mais curto.
  const kept: MemoryItem[] = [];
  for (const group of [facts, summaries]) {
    for (const memory of [...group].reverse()) {
      const size = lineOf(memory, typeLabels).length;
      if (used + size > limits.maxChars) break;
      used += size;
      kept.push(memory);
    }
  }
  for (const memory of kept.sort(byDate)) lines.push({ id: memory.id, text: lineOf(memory, typeLabels) });

  return {
    document: {
      title: `Memória: o que já se sabe sobre ${file.profile.nome}`,
      context: 'Cadastro e registros de conversas anteriores com esta pessoa. Não é documento da empresa: serve para aplicar as regras ao caso dela.',
      text: lines.map((l) => l.text).join('\n'),
    },
    lines,
  };
}

/** Ids dos registros de memória de onde saiu um trecho citado. */
export function attribute(citedText: string, lines: readonly MemoryLine[]): string[] {
  const quote = citedText.trim();
  if (!quote) return [];
  const ids = lines
    .filter((line) => line.id !== null && (line.text.includes(quote) || quote.includes(line.text)))
    .map((line) => line.id as string);
  return [...new Set(ids)];
}
