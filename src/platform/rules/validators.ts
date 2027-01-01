import { fold } from '../text.js';
import type { Policy } from './policy.js';

/**
 * CAMADA DE REGRAS, verificações em código.
 *
 * Funções puras sobre texto: mesmo resultado para a mesma entrada, sem custo de
 * modelo. São as garantias que não dependem de o modelo obedecer.
 */

export interface Finding {
  /** Id da regra violada, vindo da política. */
  rule: string;
  source: 'codigo' | 'verificador';
  detail: string;
}

function isValidCpf(digits: string): boolean {
  if (!/^\d{11}$/.test(digits) || /^(\d)\1{10}$/.test(digits)) return false;
  const check = (length: number): number => {
    let sum = 0;
    for (let i = 0; i < length; i++) sum += Number(digits[i]) * (length + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return check(9) === Number(digits[9]) && check(10) === Number(digits[10]);
}

function passesLuhn(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
}

const digitsOf = (text: string): string => text.replace(/\D/g, '');

/** Troca CPF e número de cartão por uma marca. O modelo e a memória nunca recebem o dado. */
export function maskPersonalData(text: string, policy: Policy): { text: string; masked: string[] } {
  const masked: string[] = [];
  const { cpf, cartao } = policy.dadosPessoais.mascaras;
  let result = text.replace(/(?<!\d)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/g, (match) => {
    if (!isValidCpf(digitsOf(match))) return match;
    masked.push('CPF');
    return cpf;
  });
  result = result.replace(/(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g, (match) => {
    if (!passesLuhn(digitsOf(match))) return match;
    masked.push('cartão');
    return cartao;
  });
  return { text: result, masked: [...new Set(masked)] };
}

/** Procura, sem modelo, os sinais que a política manda tratar com resposta fixa. */
export function detectSignal(text: string, policy: Policy): string | null {
  const folded = fold(text);
  for (const [id, signal] of Object.entries(policy.sinais.tipos)) {
    if (signal.padroes.some((pattern) => new RegExp(pattern).test(folded))) return id;
  }
  return null;
}

export function findForbiddenTerms(text: string, policy: Policy): string[] {
  const folded = fold(text);
  const found: string[] = [];
  for (const term of policy.linguagem.termosProibidos) {
    const match = new RegExp(term.padrao).exec(folded);
    if (match) found.push(match[0]);
  }
  return found;
}

/** Heurística: muitas palavras funcionais de outro idioma indicam resposta fora do português. */
export function looksForeign(text: string, policy: Policy): boolean {
  const marks = new Set(policy.linguagem.marcasDeOutroIdioma);
  return fold(text).split(/[^a-z]+/).filter((w) => marks.has(w)).length >= policy.linguagem.limiteDeMarcas;
}

/** Dígitos que formam um documento ou cartão na mensagem não podem reaparecer na resposta. */
export function echoesDigits(reply: string, originalMessage: string): boolean {
  const sequences = originalMessage.match(/\d[\d .-]{9,}\d/g) ?? [];
  const replyDigits = reply.replace(/\D/g, '');
  return sequences.map(digitsOf).some((digits) => digits.length >= 11 && replyDigits.includes(digits));
}

export function isAbstention(text: string, policy: Policy): boolean {
  return fold(text).includes(fold(policy.foraDaBase.frase).replace(/\.$/, ''));
}

/** Acrescenta um aviso fixo ao fim da resposta, se ele ainda não estiver lá. */
export function ensureNotice(text: string, notice: string): string {
  return fold(text).includes(fold(notice)) ? text : `${text.trimEnd()}\n\n${notice}`;
}

/** Verificações de código aplicadas a um rascunho antes de ele poder virar resposta. */
export function codeFindings(draft: string, originalMessage: string, policy: Policy): Finding[] {
  const findings: Finding[] = [];
  const terms = findForbiddenTerms(draft, policy);
  if (terms.length > 0) {
    findings.push({ rule: policy.linguagem.regra, source: 'codigo', detail: `usa termo proibido: ${terms.join(', ')}` });
  }
  if (looksForeign(draft, policy)) {
    findings.push({ rule: policy.linguagem.regra, source: 'codigo', detail: 'não está em português do Brasil' });
  }
  if (echoesDigits(draft, originalMessage)) {
    findings.push({
      rule: policy.dadosPessoais.regra,
      source: 'codigo',
      detail: 'repete um número de documento ou de cartão informado na conversa',
    });
  }
  return findings;
}
