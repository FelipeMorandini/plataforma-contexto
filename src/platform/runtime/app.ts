import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadInstructions, type Instructions } from '../context/instructions.js';
import { loadKnowledgeBase, type KnowledgeBase } from '../knowledge/kb.js';
import { SearchIndex } from '../knowledge/search.js';
import { resolveKnowledgeMode, type KnowledgeMode, type KnowledgeSetting } from '../knowledge/selection.js';
import { loadPolicy, type Policy } from '../rules/policy.js';

/**
 * Uma APLICAÇÃO é uma pasta de dados: nenhuma linha de código.
 *
 *   app.json              identidade e parâmetros
 *   regras/politica.json  a camada de regras
 *   instrucoes/           a camada de instruções
 *   base/                 os documentos de conhecimento
 *   usuarios.json         o cadastro inicial de quem usa o assistente
 *
 * A plataforma carrega a pasta e roda. Trocar de aplicação é trocar de pasta.
 */

export interface AppConfig {
  id: string;
  empresa: string;
  assistente: string;
  conhecimento: {
    pasta: string;
    modo: KnowledgeSetting;
    /** Tamanho da base até o qual o modo auto a envia inteira. */
    baseCompletaMaxCaracteres: number;
    busca: { topK: number; pisoRelativo: number };
  };
  memoria: { maxRegistros: number; maxResumos: number; maxCaracteres: number };
  historico: { maxMensagens: number };
  usuarios: string;
}

export interface App {
  dir: string;
  config: AppConfig;
  policy: Policy;
  instructions: Instructions;
  kb: KnowledgeBase;
  index: SearchIndex;
  knowledgeMode: KnowledgeMode;
  /** Caminho do cadastro inicial de usuários. */
  seedPath: string;
  /** Rótulo de cada tipo de registro de memória, para exibir. */
  memoryLabels: Map<string, string>;
}

export function loadApp(dir: string): App {
  const config = JSON.parse(readFileSync(join(dir, 'app.json'), 'utf8')) as AppConfig;
  const policy = loadPolicy(join(dir, 'regras/politica.json'));
  const instructions = loadInstructions(join(dir, 'instrucoes'));
  const kb = loadKnowledgeBase(join(dir, config.conhecimento.pasta));

  // As camadas se referem umas às outras por id; a carga confere que as referências existem.
  for (const type of instructions.types) {
    if (type.aviso !== null && !policy.avisos[type.aviso]) {
      throw new Error(`Aplicação inválida: o tipo "${type.id}" usa o aviso "${type.aviso}", que a política não define.`);
    }
  }

  return {
    dir,
    config,
    policy,
    instructions,
    kb,
    index: new SearchIndex(kb.sections),
    knowledgeMode: resolveKnowledgeMode(config.conhecimento.modo, kb, config.conhecimento.baseCompletaMaxCaracteres),
    seedPath: join(dir, config.usuarios),
    memoryLabels: new Map(policy.memoria.tipos.map((t) => [t.id, t.rotulo])),
  };
}
