import type { Effort } from '../platform/model/llm.js';

export interface Config {
  model: string;
  effort: Effort;
  /** Pasta da aplicação a carregar. */
  appDir: string;
  /** Pasta onde a memória dos usuários é gravada. */
  dataDir: string;
}

export class ConfigError extends Error {}

const EFFORTS: readonly Effort[] = ['low', 'medium', 'high'];

/** A credencial não é lida aqui: o SDK da Anthropic a resolve (ANTHROPIC_API_KEY ou `ant auth login`). */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const effort = (env.PLATAFORMA_EFFORT?.trim() || 'medium') as Effort;
  if (!EFFORTS.includes(effort)) {
    throw new ConfigError(`PLATAFORMA_EFFORT deve ser um de: ${EFFORTS.join(', ')} (recebido: "${env.PLATAFORMA_EFFORT}").`);
  }
  const appDir = env.APP_DIR?.trim() || 'apps/arvo';
  return {
    model: env.PLATAFORMA_MODEL?.trim() || 'claude-haiku-5-5',
    effort,
    appDir,
    dataDir: env.DATA_DIR?.trim() || `data/store/${appDir.split('/').filter(Boolean).at(-1)}`,
  };
}
