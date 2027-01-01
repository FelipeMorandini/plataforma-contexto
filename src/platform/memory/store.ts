import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * MEMÓRIA.
 *
 * Um arquivo JSON por usuário, com três níveis:
 *   perfil     quem é a pessoa; estável
 *   registros  fatos duráveis, um por registro; o que o assistente "lembra"
 *   sessões    transcrição de cada conversa; fonte da consolidação e trilha de auditoria
 *
 * Um fato que muda não é editado: a versão antiga vira `substituida` e uma nova
 * é criada. Só registros `ativa` entram no contexto.
 */

export interface UserProfile {
  id: string;
  nome: string;
  /** Uma linha sobre a pessoa, vinda do cadastro da empresa. */
  descricao: string;
}

/** Tipo reservado para o resumo de cada conversa. Os demais tipos vêm da política da aplicação. */
export const SUMMARY_TYPE = 'interacao';

export interface MemoryItem {
  /** Identificador curto e sequencial por usuário: m1, m2... */
  id: string;
  type: string;
  /** Frase autossuficiente, em terceira pessoa, com datas absolutas. */
  content: string;
  /** Identificador externo citável: número de chamado, de pedido. */
  ref?: string;
  /** Para pendências: false enquanto estiver em aberto. */
  resolved?: boolean;
  status: 'ativa' | 'substituida';
  /** Data do fato ou da última mudança (AAAA-MM-DD). */
  eventDate: string;
  createdAt: string;
  /** "cadastro" ou o id da sessão em que o registro nasceu. */
  source: string;
  supersedes?: string;
  supersededBy?: string;
}

export interface SessionMessage {
  role: 'user' | 'assistant';
  content: string;
  at: string;
  /** Como a resposta saiu do pipeline. */
  route?: string;
}

export interface SessionRecord {
  id: string;
  startedAt: string;
  endedAt?: string;
  /** Ausente enquanto a conversa não foi transformada em memória. */
  consolidatedAt?: string;
  messages: SessionMessage[];
}

export interface UserFile {
  version: 1;
  profile: UserProfile;
  nextMemoryNumber: number;
  memories: MemoryItem[];
  sessions: SessionRecord[];
}

export interface SeedUser {
  profile: UserProfile;
  memories: Array<Pick<MemoryItem, 'type' | 'content' | 'eventDate'> & Pick<Partial<MemoryItem>, 'ref' | 'resolved'>>;
}

export class UnknownUserError extends Error {
  constructor(id: string, known: string[]) {
    super(`Usuário "${id}" não existe. Disponíveis: ${known.join(', ')}.`);
  }
}

export function activeMemories(file: UserFile): MemoryItem[] {
  return file.memories.filter((m) => m.status === 'ativa');
}

export class MemoryStore {
  private readonly dir: string;
  private readonly seedPath: string;

  constructor(options: { dir: string; seedPath: string }) {
    this.dir = options.dir;
    this.seedPath = options.seedPath;
  }

  private seed(): SeedUser[] {
    return JSON.parse(readFileSync(this.seedPath, 'utf8')) as SeedUser[];
  }

  users(): UserProfile[] {
    return this.seed().map((u) => u.profile);
  }

  /** Carrega o arquivo do usuário; na primeira vez, cria a partir do cadastro inicial. */
  load(userId: string): UserFile {
    const path = join(this.dir, `${userId}.json`);
    if (existsSync(path)) return JSON.parse(readFileSync(path, 'utf8')) as UserFile;

    const seed = this.seed();
    const found = seed.find((u) => u.profile.id === userId);
    if (!found) throw new UnknownUserError(userId, seed.map((u) => u.profile.id));

    const memories: MemoryItem[] = found.memories.map((m, i) => ({
      id: `m${i + 1}`,
      type: m.type,
      content: m.content,
      ...(m.ref ? { ref: m.ref } : {}),
      ...(m.resolved !== undefined ? { resolved: m.resolved } : {}),
      status: 'ativa',
      eventDate: m.eventDate,
      createdAt: `${m.eventDate}T12:00:00.000Z`,
      source: 'cadastro',
    }));
    const file: UserFile = { version: 1, profile: found.profile, nextMemoryNumber: memories.length + 1, memories, sessions: [] };
    this.save(file);
    return file;
  }

  /** Grava em arquivo temporário e renomeia: uma queda no meio não corrompe a memória. */
  save(file: UserFile): void {
    mkdirSync(this.dir, { recursive: true });
    const path = join(this.dir, `${file.profile.id}.json`);
    writeFileSync(`${path}.tmp`, JSON.stringify(file, null, 2) + '\n');
    renameSync(`${path}.tmp`, path);
  }
}
