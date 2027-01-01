import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * CAMADA DE INSTRUÇÕES.
 *
 * Como o assistente trabalha: o papel, o formato e a orientação para cada tipo
 * de mensagem. São arquivos de texto da aplicação. Cada tipo de mensagem também
 * declara o que a execução exige dele (citação da base, aviso fixo, verificação).
 */

export interface TurnType {
  id: string;
  /** Usada pela triagem para classificar a mensagem. */
  descricao: string;
  /** Arquivo com a orientação do tipo. */
  instrucao: string;
  /** A resposta precisa citar a base de conhecimento, ou ser a recusa padrão. */
  exigeCitacao: boolean;
  /** Id de um aviso da política que a execução acrescenta à resposta; null se nenhum. */
  aviso: string | null;
  /** Quando o verificador semântico roda: em todo turno deste tipo, ou só diante de sinal de risco. */
  verificar: 'sempre' | 'por-risco';
}

export interface Instructions {
  base: string;
  types: TurnType[];
  /** Tipo assumido quando a triagem falha: o mais restritivo. */
  defaultType: string;
  /** Texto de cada arquivo de orientação, por caminho. */
  files: Record<string, string>;
  alerts: { manipulacao: string; reparo: string };
}

interface Manifest {
  base: string;
  alertas: { manipulacao: string; reparo: string };
  tipoPadrao: string;
  tipos: TurnType[];
}

export function loadInstructions(dir: string): Instructions {
  const read = (path: string): string => readFileSync(join(dir, path), 'utf8').trim();
  const manifest = JSON.parse(read('modulos.json')) as Manifest;
  if (!manifest.tipos.some((t) => t.id === manifest.tipoPadrao)) {
    throw new Error(`Instruções inválidas: o tipo padrão "${manifest.tipoPadrao}" não existe.`);
  }
  const files: Record<string, string> = {};
  for (const type of manifest.tipos) files[type.instrucao] ??= read(type.instrucao);
  return {
    base: read(manifest.base),
    types: manifest.tipos,
    defaultType: manifest.tipoPadrao,
    files,
    alerts: { manipulacao: read(manifest.alertas.manipulacao), reparo: read(manifest.alertas.reparo) },
  };
}

export function findType(instructions: Instructions, id: string): TurnType {
  const type = instructions.types.find((t) => t.id === id) ?? instructions.types.find((t) => t.id === instructions.defaultType);
  if (!type) throw new Error('Instruções inválidas: nenhum tipo de mensagem disponível.');
  return type;
}
