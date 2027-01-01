#!/usr/bin/env node
import { createInterface } from 'node:readline';
import { parseArgs, styleText } from 'node:util';
import { MemoryStore, UnknownUserError } from '../platform/memory/store.js';
import { createGateway, describeError } from '../platform/model/anthropic-gateway.js';
import { PolicyError } from '../platform/rules/policy.js';
import { loadApp } from '../platform/runtime/app.js';
import { Session, type Reply } from '../platform/runtime/session.js';
import { ConfigError, loadConfig } from './config.js';
import { describeAudit, describeConsolidation, describeMemory, describeSources } from './render.js';

const USAGE = `Plataforma de contexto: conversa com o assistente de uma aplicação.

Uso:
  npm run dev -- --usuario <id>

Opções:
  -u, --usuario <id>   com quem o assistente conversa
      --usuarios       lista os usuários da aplicação e sai
      --regras         lista as regras da aplicação e sai
  -h, --help           mostra esta ajuda

A aplicação é a pasta em APP_DIR (padrão: apps/arvo).
Durante a conversa: /fontes, /auditoria, /memoria, /esquecer <id>, /sair`;

const dim = (text: string): string => styleText('dim', text);
const fail = (text: string): string => styleText('red', text);

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      usuario: { type: 'string', short: 'u' },
      usuarios: { type: 'boolean' },
      regras: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return 0;
  }

  try {
    process.loadEnvFile();
  } catch {
    // Sem arquivo .env; segue com o ambiente do processo.
  }
  const config = loadConfig();
  const app = loadApp(config.appDir);
  const store = new MemoryStore({ dir: config.dataDir, seedPath: app.seedPath });

  if (values.regras) {
    console.log(app.policy.regras.map((r) => `${r.id}  ${r.titulo} (${r.severidade}; ${r.verificacao.join(' + ')})\n    ${r.texto}`).join('\n'));
    return 0;
  }
  if (values.usuarios) {
    for (const u of store.users()) console.log(`${u.id.padEnd(8)} ${u.nome}. ${u.descricao}`);
    return 0;
  }
  if (!values.usuario) throw new ConfigError('Informe com quem conversar: --usuario <id>. Veja as opções com --usuarios.');

  const { session, recovered } = await Session.open(
    { app, llm: createGateway(config).llm, store, now: () => new Date() },
    values.usuario,
  );
  const { profile } = session.user;

  console.log(styleText('bold', `${app.config.empresa} · ${app.config.assistente}`));
  console.log(dim(`conversando com ${profile.nome} · base: ${app.kb.sections.length} seções (${app.knowledgeMode}) · modelo: ${config.model} · /auditoria mostra o que aconteceu no turno`));
  for (const report of recovered) console.log(dim(describeConsolidation(report)));
  console.log();

  const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: styleText('cyan', `${profile.nome.split(' ')[0]} › `) });
  let closed = false;
  rl.once('close', () => {
    closed = true;
  });
  const prompt = (): void => {
    if (!closed) rl.prompt();
  };

  let last: Reply | null = null;
  prompt();
  for await (const line of rl) {
    const text = line.trim();
    if (text === '/sair') break;
    if (text === '/fontes') {
      console.log(last ? describeSources(last) : 'Ainda não houve nenhum turno.');
    } else if (text === '/auditoria') {
      console.log(describeAudit(last));
    } else if (text === '/memoria') {
      console.log(describeMemory(session.user));
    } else if (text.startsWith('/esquecer')) {
      const id = text.split(/\s+/)[1] ?? '';
      console.log(session.forget(id) ? `Registro ${id} removido da memória.` : `Não há registro ativo com o id "${id}". Veja /memoria.`);
    } else if (text.startsWith('/')) {
      console.log(`Comando "${text}" não existe. Use /fontes, /auditoria, /memoria, /esquecer <id> ou /sair.`);
    } else if (text) {
      try {
        last = await session.send(text);
        console.log(`${styleText('green', 'Assistente ›')} ${last.text}`);
        const sources = [...last.knowledge.map((s) => `[${s.n}] ${s.title}`), ...(last.memory ? ['[M] memória'] : [])];
        console.log(dim([`[${last.route}]`, ...sources].join('\n')) + '\n');
      } catch (error) {
        console.log(fail(describeError(error)));
      }
    }
    prompt();
  }
  rl.close();

  try {
    const report = await session.close();
    if (report) console.log(dim('\n' + describeConsolidation(report)));
  } catch (error) {
    console.log(fail(`Não foi possível consolidar agora: ${describeError(error)}`));
    console.log(dim('A conversa está salva e será consolidada na próxima vez que esta pessoa for atendida.'));
  }
  return 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    const known = error instanceof ConfigError || error instanceof PolicyError || error instanceof UnknownUserError;
    console.error(fail(known ? error.message : `Erro: ${describeError(error)}`));
    process.exitCode = 1;
  },
);
