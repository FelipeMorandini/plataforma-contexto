import type { DocumentInput } from '../model/llm.js';
import type { KnowledgeBase, Section } from './kb.js';
import type { SearchIndex, SearchOptions } from './search.js';

/**
 * CONHECIMENTO, o que vai para o contexto.
 *
 *   completa     todas as seções, com ponto de cache no fim: a base é igual em
 *                toda requisição e é reaproveitada entre turnos e entre usuários
 *   recuperacao  só as seções que a busca encontra para a pergunta
 *   auto         completa enquanto a base couber no orçamento; depois, recuperacao
 *
 * Medido no capstone de conhecimento interno: para uma base que cabe no contexto,
 * enviar tudo respondeu mais perguntas (27 de 28 contra 24) e custou menos.
 */
export type KnowledgeMode = 'completa' | 'recuperacao';
export type KnowledgeSetting = KnowledgeMode | 'auto';

export function resolveKnowledgeMode(setting: KnowledgeSetting, kb: KnowledgeBase, maxChars: number): KnowledgeMode {
  if (setting !== 'auto') return setting;
  return kb.sections.reduce((sum, s) => sum + s.text.length, 0) <= maxChars ? 'completa' : 'recuperacao';
}

export function selectSections(
  mode: KnowledgeMode,
  kb: KnowledgeBase,
  index: SearchIndex,
  query: string,
  options: SearchOptions,
): Section[] {
  return mode === 'completa' ? kb.sections : index.search(query, options).map((hit) => hit.section);
}

/** Uma seção da base no formato de documento citável. */
export function sectionDocument(section: Section): DocumentInput {
  return {
    title: `${section.doc.titulo} › ${section.heading}`,
    context: `Documento interno. Área: ${section.doc.area}. Versão ${section.doc.versao}, vigente desde ${section.doc.vigencia}.`,
    text: section.text,
  };
}
