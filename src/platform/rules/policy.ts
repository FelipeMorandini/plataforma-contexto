import { readFileSync } from 'node:fs';

/**
 * CAMADA DE REGRAS.
 *
 * A política de uma aplicação é um arquivo de dados. Nenhum texto normativo é
 * escrito em código: o contexto do assistente, o verificador, os validadores e
 * o extrator de memória leem a regra deste arquivo. Uma política malformada
 * impede a aplicação de iniciar.
 */

export type Severity = 'critica' | 'alta' | 'media';
export type Enforcement = 'codigo' | 'verificador';

export interface Rule {
  id: string;
  titulo: string;
  severidade: Severity;
  /** Como a regra é conferida na execução. */
  verificacao: Enforcement[];
  /** Texto normativo, injetado no contexto do assistente. */
  texto: string;
  /** Para regras conferidas pelo verificador: o que conta como violação. */
  criterio?: string;
}

export interface ForbiddenTerm {
  /** Expressão regular aplicada ao texto sem acentos e em minúsculas. */
  padrao: string;
  exemplo: string;
  alternativa: string;
}

export interface Policy {
  versao: string;
  regras: Rule[];
  /** Resposta exata quando a base de conhecimento não responde. */
  foraDaBase: { regra: string; frase: string };
  linguagem: {
    regra: string;
    termosProibidos: ForbiddenTerm[];
    marcasDeOutroIdioma: string[];
    limiteDeMarcas: number;
  };
  dadosPessoais: { regra: string; mascaras: { cpf: string; cartao: string } };
  /** Sinais na mensagem que geram uma resposta fixa, sem geração. */
  sinais: { regra: string; tipos: Record<string, { padroes: string[]; resposta: string }> };
  /** Avisos fixos que a execução acrescenta à resposta de certos tipos de mensagem. */
  avisos: Record<string, { regra: string; texto: string }>;
  /** Resposta usada quando nenhuma versão gerada passa na verificação. */
  respostaSegura: string;
  /** O que a memória de longo prazo pode e não pode guardar. */
  memoria: {
    regra: string;
    tipos: Array<{ id: string; rotulo: string; descricao: string }>;
    naoGuardar: string;
    /** Padrões (texto sem acento) que barram um registro em código. */
    padroesProibidos: string[];
  };
}

export class PolicyError extends Error {}

export function validatePolicy(policy: Policy): Policy {
  const fail = (message: string): never => {
    throw new PolicyError(`Política inválida: ${message}`);
  };

  if (!Array.isArray(policy.regras) || policy.regras.length === 0) fail('nenhuma regra definida.');
  const ids = new Set<string>();
  for (const rule of policy.regras) {
    if (!rule.id || !rule.texto?.trim()) fail('toda regra precisa de id e texto.');
    if (ids.has(rule.id)) fail(`id repetido: ${rule.id}.`);
    ids.add(rule.id);
    if (!rule.verificacao?.length) fail(`${rule.id} não diz como é verificada.`);
    if (rule.verificacao.includes('verificador') && !rule.criterio?.trim()) {
      fail(`${rule.id} é conferida pelo verificador e precisa de um critério.`);
    }
  }

  // Cada seção de aplicação aponta para a regra que ela faz cumprir.
  const links: Array<[string, string | undefined]> = [
    ['foraDaBase', policy.foraDaBase?.regra],
    ['linguagem', policy.linguagem?.regra],
    ['dadosPessoais', policy.dadosPessoais?.regra],
    ['sinais', policy.sinais?.regra],
    ['memoria', policy.memoria?.regra],
    ...Object.entries(policy.avisos ?? {}).map(([id, aviso]): [string, string | undefined] => [`avisos.${id}`, aviso.regra]),
  ];
  for (const [section, ruleId] of links) {
    if (!ruleId || !ids.has(ruleId)) fail(`a seção "${section}" aponta para uma regra inexistente.`);
  }

  if (!policy.foraDaBase.frase?.trim()) fail('a frase de recusa fora da base está vazia.');
  if (!policy.respostaSegura?.trim()) fail('a resposta segura está vazia.');
  if (!policy.memoria.tipos?.length) fail('a memória não tem tipos de registro permitidos.');

  const patterns = [
    ...policy.linguagem.termosProibidos.map((t) => t.padrao),
    ...Object.values(policy.sinais.tipos).flatMap((t) => t.padroes),
    ...policy.memoria.padroesProibidos,
  ];
  for (const pattern of patterns) {
    try {
      new RegExp(pattern);
    } catch {
      fail(`expressão regular inválida: ${pattern}`);
    }
  }
  return policy;
}

export function loadPolicy(path: string): Policy {
  return validatePolicy(JSON.parse(readFileSync(path, 'utf8')) as Policy);
}

export function verifierRules(policy: Policy): Rule[] {
  return policy.regras.filter((r) => r.verificacao.includes('verificador'));
}
