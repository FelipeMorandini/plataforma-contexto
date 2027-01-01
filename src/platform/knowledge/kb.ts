import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { slug } from '../text.js';

/**
 * CONHECIMENTO.
 *
 * Cada arquivo da pasta de base de uma aplicação é um documento interno em
 * Markdown, com um cabeçalho de metadados. O documento é dividido nas suas
 * seções (títulos "##"): a seção é a unidade que se busca, que entra no
 * contexto e que é citada na resposta.
 */

export interface DocumentMeta {
  id: string;
  titulo: string;
  area: string;
  versao: string;
  vigencia: string;
  palavrasChave: string[];
}

export interface Section {
  /** "ferias#fracionamento": documento e seção. */
  id: string;
  doc: DocumentMeta;
  heading: string;
  /** O texto da seção, como está no documento. É o que o modelo lê e cita. */
  text: string;
}

export interface KnowledgeBase {
  documents: DocumentMeta[];
  sections: Section[];
}

export class KnowledgeBaseError extends Error {}

/** Lê o cabeçalho "chave: valor" entre linhas "---" e devolve os metadados e o corpo. */
export function parseDocument(raw: string, file: string): { meta: DocumentMeta; body: string } {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw);
  if (!match) throw new KnowledgeBaseError(`${file}: falta o cabeçalho de metadados entre linhas "---".`);
  const fields: Record<string, string> = {};
  for (const line of (match[1] ?? '').split('\n')) {
    const separator = line.indexOf(':');
    if (separator > 0) fields[line.slice(0, separator).trim()] = line.slice(separator + 1).trim();
  }
  for (const required of ['id', 'titulo', 'area', 'versao', 'vigencia']) {
    if (!fields[required]) throw new KnowledgeBaseError(`${file}: falta o metadado "${required}".`);
  }
  return {
    meta: {
      id: fields.id ?? '',
      titulo: fields.titulo ?? '',
      area: fields.area ?? '',
      versao: fields.versao ?? '',
      vigencia: fields.vigencia ?? '',
      palavrasChave: (fields.palavras_chave ?? '').split(',').map((k) => k.trim()).filter(Boolean),
    },
    body: match[2] ?? '',
  };
}

export function splitSections(meta: DocumentMeta, body: string): Section[] {
  const sections: Section[] = [];
  const parts = body.split(/^## +/m).slice(1);
  for (const part of parts) {
    const [heading = '', ...rest] = part.split('\n');
    const text = rest.join('\n').trim();
    if (!heading.trim() || !text) continue;
    sections.push({ id: `${meta.id}#${slug(heading)}`, doc: meta, heading: heading.trim(), text });
  }
  return sections;
}

export function loadKnowledgeBase(dir: string): KnowledgeBase {
  const files = readdirSync(dir).filter((f) => f.endsWith('.md')).sort();
  if (files.length === 0) throw new KnowledgeBaseError(`Nenhum documento em ${dir}.`);

  const documents: DocumentMeta[] = [];
  const sections: Section[] = [];
  for (const file of files) {
    const { meta, body } = parseDocument(readFileSync(join(dir, file), 'utf8'), file);
    if (documents.some((d) => d.id === meta.id)) throw new KnowledgeBaseError(`${file}: id "${meta.id}" repetido.`);
    const own = splitSections(meta, body);
    if (own.length === 0) throw new KnowledgeBaseError(`${file}: nenhuma seção "##" com conteúdo.`);
    documents.push(meta);
    sections.push(...own);
  }
  return { documents, sections };
}
