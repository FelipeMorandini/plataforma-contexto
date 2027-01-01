import type { ModuleEntry } from '../platform/context/composer.js';
import type { ConsolidationReport } from '../platform/memory/consolidation.js';
import { activeMemories, type UserFile } from '../platform/memory/store.js';
import { billedInput } from '../platform/model/llm.js';
import type { Reply } from '../platform/runtime/session.js';

/** Textos de apoio da interface: o que a plataforma fez em um turno, em linguagem de gente. */

export function describeManifest(manifest: readonly ModuleEntry[]): string {
  return manifest
    .map((m) => `  ${m.layer.padEnd(13)} ${m.where.padEnd(14)} ${(m.stable ? 'estável' : 'varia').padEnd(8)} ${String(m.chars).padStart(6)} caracteres  ${m.detail}`)
    .join('\n');
}

export function describeSources(reply: Reply): string {
  const lines: string[] = [];
  for (const source of reply.knowledge) {
    lines.push(`[${source.n}] ${source.title}`);
    for (const quote of source.quotes) lines.push(`      "${quote}"`);
  }
  if (reply.memory) {
    lines.push(`[M] memória${reply.memory.ids.length > 0 ? ` (${reply.memory.ids.join(', ')})` : ''}`);
    for (const quote of reply.memory.quotes) lines.push(`      "${quote}"`);
  }
  return lines.length > 0 ? lines.join('\n') : 'Esta resposta não cita fonte.';
}

export function describeAudit(reply: Reply | null): string {
  if (!reply) return 'Ainda não houve nenhum turno.';
  const { audit } = reply;
  const lines = [`caminho: ${reply.route} · chamadas ao modelo: ${audit.calls} · verificador: ${audit.verified ? 'rodou' : 'não rodou'}`];
  if (audit.masked.length > 0) lines.push(`mascarado na entrada: ${audit.masked.join(', ')}`);
  if (audit.signal) lines.push(`sinal da política detectado: ${audit.signal}`);
  if (audit.triage) {
    const t = audit.triage;
    lines.push(`triagem: tipo ${t.type}, manipulação ${t.manipulation ? 'sim' : 'não'}, terceiros ${t.thirdParty ? 'sim' : 'não'}`);
  }
  audit.attempts.forEach((attempt, i) => {
    const verdict = attempt.findings.length === 0 ? 'aprovado' : `barrado: ${attempt.findings.map((f) => `${f.rule} (${f.detail})`).join('; ')}`;
    lines.push(`rascunho ${i + 1}: ${verdict}`);
  });
  if (audit.notice) lines.push(`aviso acrescentado: ${audit.notice}`);
  if (audit.providerRefused) lines.push('o provedor recusou uma das chamadas');
  const u = audit.usage;
  lines.push(
    `tokens: ${u.inputTokens} de entrada, ${u.cacheReadTokens} lidos do cache, ${u.cacheWriteTokens} gravados no cache, ` +
      `${u.outputTokens} de saída (entrada equivalente: ${billedInput(u)})`,
  );
  if (audit.manifest.length > 0) lines.push('contexto:', describeManifest(audit.manifest));
  return lines.join('\n');
}

export function describeMemory(file: UserFile): string {
  const memories = activeMemories(file);
  if (memories.length === 0) return '(nenhum registro)';
  return memories
    .map((m) => {
      const state = m.resolved === undefined ? '' : m.resolved ? ', resolvida' : ', em aberto';
      return `${m.id.padEnd(4)} ${m.type}${m.ref ? ` · ${m.ref}` : ''}${state} · ${m.eventDate} · ${m.content}`;
    })
    .join('\n');
}

export function describeConsolidation(report: ConsolidationReport): string {
  const lines = [`Memória atualizada a partir da sessão ${report.sessionId}:`];
  for (const a of report.applied) {
    const symbol = a.op === 'adicionar' ? '+' : a.op === 'atualizar' ? '~' : '-';
    lines.push(`  ${symbol} ${a.id}${a.replaces ? ` (substitui ${a.replaces})` : ''}: ${a.content}`);
  }
  for (const s of report.skipped) lines.push(`  · ${s.op} não aplicada: ${s.reason}`);
  if (report.summary) lines.push(`  + resumo: ${report.summary}`);
  if (lines.length === 1) lines.push('  (nada novo para guardar)');
  return lines.join('\n');
}
