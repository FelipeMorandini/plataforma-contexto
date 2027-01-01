import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { MemoryStore } from '../platform/memory/store.js';
import type { LLM } from '../platform/model/llm.js';
import { loadApp } from '../platform/runtime/app.js';
import { Session } from '../platform/runtime/session.js';
import { loadConfig } from './config.js';
import { describeManifest } from './render.js';

/**
 * Mostra o contexto que a plataforma montaria para uma mensagem, sem chamar o
 * modelo e sem gravar nada. Serve para documentar e depurar a estrutura de contexto.
 *
 *   npm run contexto -- --usuario ana "Posso trabalhar só de casa?"
 *   npm run contexto -- --usuario ana --tipo pessoal --documentos "mensagem"
 */
async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      usuario: { type: 'string', short: 'u' },
      tipo: { type: 'string', short: 't' },
      documentos: { type: 'boolean' },
    },
  });
  const config = loadConfig();
  const app = loadApp(config.appDir);
  const message = positionals.join(' ') || 'Olá';
  const type = values.tipo ?? app.instructions.defaultType;

  // Cópia descartável do cadastro: inspecionar não altera a memória de ninguém.
  const dir = mkdtempSync(join(tmpdir(), 'contexto-'));
  const offline: LLM = {
    answer: async () => Promise.reject(new Error('inspeção não chama o modelo')),
    extract: async () => Promise.reject(new Error('inspeção não chama o modelo')),
  };
  try {
    const store = new MemoryStore({ dir, seedPath: app.seedPath });
    const { session } = await Session.open(
      { app, llm: offline, store, now: () => new Date(), switches: { memoria: Boolean(values.usuario) } },
      values.usuario ?? store.users()[0]?.id ?? '',
    );
    const { context, messages } = session.inspect(message, type);

    console.log('════════ MAPA DO CONTEXTO ════════');
    console.log(describeManifest(context.manifest));
    console.log('\n════════ 1. SISTEMA (estável) ════════');
    console.log(context.system);
    console.log('\n════════ 2. DOCUMENTOS (na primeira mensagem do usuário) ════════');
    context.documents.forEach((doc, i) => {
      const cache = doc.cacheBreakpoint ? '   ◀── ponto de cache: tudo até aqui é reaproveitado' : '';
      console.log(`[${i}] ${doc.title}${cache}`);
      if (values.documentos || context.sources[i]?.kind === 'memoria') console.log(`    (${doc.context})\n${doc.text.split('\n').map((l) => `    ${l}`).join('\n')}`);
    });
    if (!values.documentos) console.log('(use --documentos para ver o texto das seções da base)');
    console.log('\n════════ 3. CONVERSA ════════');
    for (const m of messages) console.log(`${m.role === 'user' ? 'usuário' : 'assistente'}: ${m.text}`);
    console.log('\n════════ 4. NOTA DO TURNO (canal de sistema, depois da mensagem) ════════');
    console.log(context.turnNote);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
