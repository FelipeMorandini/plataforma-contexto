import type { Section } from './kb.js';
import { terms } from '../text.js';

/**
 * CONHECIMENTO, recuperação.
 *
 * Busca léxica BM25 sobre as seções. Roda em memória, sem chamada externa e sem
 * custo por consulta, e dá sempre o mesmo resultado para a mesma pergunta. O
 * ponto fraco é conhecido: se a pergunta usa palavras que o documento não usa,
 * o trecho não é encontrado. As palavras-chave de cada documento existem para
 * reduzir esse problema.
 */

export interface SearchHit {
  section: Section;
  score: number;
}

export interface SearchOptions {
  /** Máximo de seções devolvidas. */
  topK: number;
  /** Uma seção só entra se pontuar ao menos esta fração da melhor colocada. */
  relativeFloor: number;
}

const K1 = 1.2;
const B = 0.75;
/** O título da seção e o do documento pesam mais que o corpo. */
const HEADING_WEIGHT = 3;
const TITLE_WEIGHT = 2;

interface Entry {
  section: Section;
  frequency: Map<string, number>;
  length: number;
}

export class SearchIndex {
  private readonly entries: Entry[];
  private readonly documentFrequency = new Map<string, number>();
  private readonly averageLength: number;

  constructor(sections: readonly Section[]) {
    this.entries = sections.map((section) => {
      const frequency = new Map<string, number>();
      const add = (text: string, weight: number): void => {
        for (const term of terms(text)) frequency.set(term, (frequency.get(term) ?? 0) + weight);
      };
      add(section.text, 1);
      add(section.heading, HEADING_WEIGHT);
      add(section.doc.titulo, TITLE_WEIGHT);
      add(section.doc.palavrasChave.join(' '), 1);
      const length = [...frequency.values()].reduce((sum, n) => sum + n, 0);
      return { section, frequency, length };
    });

    for (const entry of this.entries) {
      for (const term of entry.frequency.keys()) {
        this.documentFrequency.set(term, (this.documentFrequency.get(term) ?? 0) + 1);
      }
    }
    const total = this.entries.reduce((sum, e) => sum + e.length, 0);
    this.averageLength = this.entries.length > 0 ? total / this.entries.length : 0;
  }

  get size(): number {
    return this.entries.length;
  }

  /** Pontuação BM25 de cada seção que compartilha algum termo com a consulta, da maior para a menor. */
  rank(query: string): SearchHit[] {
    const queryTerms = [...new Set(terms(query))];
    const hits: SearchHit[] = [];
    for (const entry of this.entries) {
      let score = 0;
      for (const term of queryTerms) {
        const tf = entry.frequency.get(term);
        if (!tf) continue;
        const df = this.documentFrequency.get(term) ?? 0;
        const idf = Math.log(1 + (this.entries.length - df + 0.5) / (df + 0.5));
        score += (idf * (tf * (K1 + 1))) / (tf + K1 * (1 - B + (B * entry.length) / this.averageLength));
      }
      if (score > 0) hits.push({ section: entry.section, score });
    }
    return hits.sort((a, b) => b.score - a.score);
  }

  /** As seções que entram no contexto: as melhores, sem as que ficam muito abaixo da primeira. */
  search(query: string, options: SearchOptions): SearchHit[] {
    const ranked = this.rank(query);
    const best = ranked[0]?.score ?? 0;
    return ranked.filter((hit) => hit.score >= best * options.relativeFloor).slice(0, options.topK);
  }
}
