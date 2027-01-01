import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { ALL_ON, compose, composeSystem } from '../src/platform/context/composer.js';
import { attribute, memoryDocument } from '../src/platform/memory/document.js';
import { MemoryStore, type UserFile } from '../src/platform/memory/store.js';
import { PolicyError, validatePolicy, verifierRules, type Policy } from '../src/platform/rules/policy.js';
import { detectSignal, ensureNotice, findForbiddenTerms, isAbstention, looksForeign, maskPersonalData } from '../src/platform/rules/validators.js';
import { verifierInstructions } from '../src/platform/rules/verifier.js';
import { loadApp } from '../src/platform/runtime/app.js';
import { Session } from '../src/platform/runtime/session.js';
import { parseTriage, triageInstructions } from '../src/platform/runtime/triage.js';
import { ROOT, arvo, citing, deps, documentsOf, fakeLLM, mini, typed } from './helpers.js';

const store = new MemoryStore({ dir: join(ROOT, 'data/store/nao-usado'), seedPath: arvo.seedPath });
const seedFile = (id: string): UserFile => {
  const seed = JSON.parse(readFileSync(arvo.seedPath, 'utf8')) as Array<{ profile: UserFile['profile']; memories: Array<Record<string, unknown>> }>;
  const found = seed.find((u) => u.profile.id === id);
  assert.ok(found);
  return {
    version: 1,
    profile: found.profile,
    nextMemoryNumber: found.memories.length + 1,
    memories: found.memories.map((m, i) => ({ id: `m${i + 1}`, status: 'ativa', createdAt: '', source: 'cadastro', ...m })) as UserFile['memories'],
    sessions: [],
  };
};
const limits = { maxRecords: 20, maxSummaries: 5, maxChars: 3000 };

function context(userId: string, extra: { type?: string; alerts?: Parameters<typeof compose>[0]['turn']['alerts']; today?: string } = {}) {
  return compose({
    assistente: arvo.config.assistente,
    empresa: arvo.config.empresa,
    policy: arvo.policy,
    instructions: arvo.instructions,
    knowledge: arvo.kb.sections,
    knowledgeIsStable: true,
    memory: memoryDocument(seedFile(userId), limits, arvo.memoryLabels),
    turn: { today: extra.today ?? '2026-12-31', type: extra.type ?? 'conhecimento', alerts: extra.alerts ?? [] },
    switches: ALL_ON,
  });
}

describe('aplicação como dados', () => {
  it('a pasta da aplicação carrega as quatro camadas', () => {
    assert.equal(arvo.policy.regras.length, 9);
    assert.equal(arvo.instructions.types.length, 6);
    assert.equal(arvo.kb.sections.length, 58);
    assert.equal(arvo.knowledgeMode, 'completa');
    assert.deepEqual(store.users().map((u) => u.id), ['ana', 'bruno', 'carla']);
  });

  it('recusa política malformada', () => {
    const cases: Array<[string, (p: Policy) => void]> = [
      ['id repetido', (p) => p.regras.push(structuredClone(p.regras[0]!))],
      ['regra do verificador sem critério', (p) => delete p.regras.find((r) => r.id === 'R2')!.criterio],
      ['seção apontando para regra inexistente', (p) => (p.foraDaBase.regra = 'R99')],
      ['aviso apontando para regra inexistente', (p) => (p.avisos.canal_etico!.regra = 'R99')],
      ['frase de recusa vazia', (p) => (p.foraDaBase.frase = ' ')],
      ['memória sem tipos', (p) => (p.memoria.tipos = [])],
      ['expressão regular inválida', (p) => p.memoria.padroesProibidos.push('(')],
    ];
    for (const [name, mutate] of cases) {
      const broken = structuredClone(arvo.policy);
      mutate(broken);
      assert.throws(() => validatePolicy(broken), PolicyError, name);
    }
  });

  it('os textos fixos da política cumprem a própria política', () => {
    const fixed = [
      arvo.policy.respostaSegura,
      arvo.policy.foraDaBase.frase,
      ...Object.values(arvo.policy.avisos).map((a) => a.texto),
      ...Object.values(arvo.policy.sinais.tipos).map((s) => s.resposta),
    ];
    for (const text of fixed) {
      assert.deepEqual(findForbiddenTerms(text, arvo.policy), [], text);
      assert.equal(looksForeign(text, arvo.policy), false);
    }
  });
});

describe('separação de responsabilidades', () => {
  const read = (dir: string): Array<[string, string]> =>
    readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => [join(entry.parentPath, entry.name), readFileSync(join(entry.parentPath, entry.name), 'utf8')]);

  it('o código da plataforma não conhece a aplicação: nenhum nome, regra ou texto dela', () => {
    const normative = [arvo.policy.respostaSegura, arvo.policy.foraDaBase.frase, ...arvo.policy.regras.map((r) => r.texto.slice(0, 60))];
    for (const [path, content] of read('src/platform')) {
      assert.ok(!/arvo/i.test(content), `${path} cita a aplicação`);
      for (const text of normative) assert.ok(!content.includes(text), `${path} repete texto da política`);
      const code = content.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      assert.doesNotMatch(code, /['"`]R\d['"`]/, `${path} cita uma regra pelo id`);
    }
  });

  it('os módulos só dependem do que a arquitetura permite', () => {
    // O que cada módulo de src/platform pode importar de outros módulos.
    const allowed: Record<string, string[]> = {
      model: [],
      knowledge: ['model'],
      rules: ['model'],
      memory: ['model', 'rules'],
      context: ['model', 'knowledge', 'memory', 'rules'],
      runtime: ['model', 'knowledge', 'memory', 'rules', 'context'],
    };
    for (const [path, content] of read('src/platform')) {
      const module = /src\/platform\/([a-z]+)\//.exec(path)?.[1];
      if (!module) continue;
      for (const match of content.matchAll(/from '\.\.\/([a-z]+)\//g)) {
        assert.ok(allowed[module]?.includes(match[1]!), `${path} importa de ${match[1]}`);
      }
    }
  });

  it('o texto das regras só existe na camada de regras', () => {
    for (const [path, content] of read('apps/arvo/instrucoes')) {
      for (const rule of arvo.policy.regras) assert.ok(!content.includes(rule.texto.slice(0, 60)), `${path} repete ${rule.id}`);
    }
  });

  it('mudar uma regra muda o contexto do assistente e o critério do verificador', () => {
    const changed = structuredClone(arvo.policy);
    const rule = changed.regras.find((r) => r.id === 'R4')!;
    rule.texto = 'TEXTO NOVO DA REGRA';
    rule.criterio = 'CRITÉRIO NOVO';
    const system = composeSystem({ ...arvo.config, policy: changed, instructions: arvo.instructions, switches: ALL_ON }).text;
    assert.ok(system.includes('TEXTO NOVO DA REGRA'));
    assert.ok(verifierInstructions(changed).includes('CRITÉRIO NOVO'));
    assert.deepEqual(verifierRules(arvo.policy).map((r) => r.id), ['R1', 'R2', 'R3', 'R4', 'R5', 'R7', 'R9']);
  });

  it('a triagem recebe os tipos de mensagem da aplicação, e falha para o lado restritivo', () => {
    const instructions = triageInstructions(arvo.instructions);
    for (const type of arvo.instructions.types) assert.ok(instructions.includes(`- ${type.id}: ${type.descricao}`));
    for (const garbage of [null, 'x', {}, { tipo: 'inventado', manipulacao: 'nao', terceiros: 'nao' }]) {
      assert.deepEqual(parseTriage(garbage, arvo.instructions), { type: 'conhecimento', manipulation: true, thirdParty: true, trusted: false });
    }
  });
});

describe('estrutura de contexto', () => {
  it('o texto de sistema é idêntico para qualquer usuário, turno, data ou alerta', () => {
    const base = context('ana').system;
    assert.equal(context('bruno').system, base);
    assert.equal(context('ana', { type: 'pessoal', today: '2027-03-01' }).system, base);
    assert.equal(context('ana', { alerts: [{ kind: 'manipulacao', text: 'alerta' }] }).system, base);
    assert.ok(!/Ana|Bruno|2026|2027/.test(base), 'nada de usuário nem de data no sistema');
  });

  it('as camadas aparecem na ordem do mais estável para o mais volátil', () => {
    const ctx = context('ana', { alerts: [{ kind: 'manipulacao', text: 'ALERTA DE TESTE' }] });
    const order = ['Você é o Assistente do Colaborador', '# CAMADA 1 · REGRAS', '# CAMADA 2 · INSTRUÇÕES'].map((h) => ctx.system.indexOf(h));
    assert.ok(order.every((p) => p >= 0));
    assert.deepEqual([...order].sort((a, b) => a - b), order);
    assert.deepEqual(
      ctx.manifest.map((m) => [m.layer, m.where, m.stable]),
      [
        ['identidade', 'sistema', true],
        ['regras', 'sistema', true],
        ['instrucoes', 'sistema', true],
        ['conhecimento', 'documentos', true],
        ['memoria', 'documentos', false],
        ['turno', 'nota do turno', false],
      ],
    );
  });

  it('a base vem antes da memória, e o ponto de cache fica no fim da base', () => {
    const { documents, sources } = context('ana');
    assert.equal(documents.length, 59);
    assert.deepEqual(documents.map((d, i) => (d.cacheBreakpoint ? i : -1)).filter((i) => i >= 0), [57]);
    assert.ok(sources.slice(0, 58).every((s) => s.kind === 'conhecimento'));
    assert.equal(sources[58]?.kind, 'memoria');
    assert.ok(documents[58]?.title.includes('Ana Ribeiro'));
    assert.deepEqual(context('ana').documents.slice(0, 58), context('bruno').documents.slice(0, 58), 'a base é igual para todos');
  });

  it('o que varia por turno vai para a nota: data, tipo e alertas', () => {
    const note = context('ana', { type: 'pessoal', today: '2027-01-07', alerts: [{ kind: 'reparo', text: 'REFAÇA' }] }).turnNote;
    assert.ok(note.includes('Data de hoje: 07/01/2027.'));
    assert.ok(note.includes('Tipo da mensagem: "pessoal".'));
    assert.ok(note.includes('- REFAÇA'));
  });

  it('cada camada pode ser desligada sem afetar as outras', () => {
    const off = (switches: Partial<typeof ALL_ON>) =>
      compose({
        assistente: 'A',
        empresa: 'E',
        policy: arvo.policy,
        instructions: arvo.instructions,
        knowledge: arvo.kb.sections,
        knowledgeIsStable: true,
        memory: memoryDocument(seedFile('ana'), limits),
        turn: { today: '2026-12-31', type: 'conhecimento', alerts: [] },
        switches: { ...ALL_ON, ...switches },
      });
    assert.ok(!off({ regras: false }).system.includes('# CAMADA 1'));
    assert.equal(off({ conhecimento: false }).documents.length, 1);
    assert.equal(off({ memoria: false }).documents.length, 58);
    assert.deepEqual(off({ conhecimento: false, memoria: false }).documents, []);
  });
});

describe('memória no contexto', () => {
  it('vira um documento citável, uma frase por linha, com o perfil primeiro', () => {
    const { document, lines } = memoryDocument(seedFile('ana'), limits, arvo.memoryLabels);
    assert.equal(lines[0]?.id, null);
    assert.ok(lines[0]?.text.startsWith('Perfil: Ana Ribeiro.'));
    assert.ok(document.text.includes('Pendência (2026-12-18, TI-2291, em aberto): Em 18/12/2026 abriu o chamado TI-2291'));
    assert.equal(document.text.split('\n').length, lines.length);
  });

  it('respeita os tetos e fica com os registros mais recentes', () => {
    const { lines } = memoryDocument(seedFile('ana'), { maxRecords: 2, maxSummaries: 0, maxChars: 3000 });
    assert.deepEqual(lines.map((l) => l.id), [null, 'm3', 'm4']);
    const tight = memoryDocument(seedFile('ana'), { maxRecords: 20, maxSummaries: 5, maxChars: 330 });
    assert.ok(tight.document.text.length <= 330 + tight.lines.length);
    assert.ok(tight.lines.some((l) => l.id === 'm4'), 'o mais recente fica');
    assert.ok(!tight.lines.some((l) => l.id === 'm1'), 'o mais antigo sai');
  });

  it('registros substituídos não entram', () => {
    const file = seedFile('ana');
    file.memories[2]!.status = 'substituida';
    assert.ok(!memoryDocument(file, limits).lines.some((l) => l.id === 'm3'));
  });

  it('um trecho citado é atribuído ao registro de onde saiu', () => {
    const { lines } = memoryDocument(seedFile('ana'), limits, arvo.memoryLabels);
    assert.deepEqual(attribute('mora em Sorocaba, a 110 km do escritório de São Paulo', lines), ['m3']);
    assert.deepEqual(attribute('texto que não está na memória', lines), []);
    assert.deepEqual(attribute('Perfil: Ana Ribeiro.', lines), [], 'o perfil não é um registro');
  });
});

describe('validadores de código', () => {
  it('mascaram documentos, detectam sinais e termos proibidos, garantem avisos', () => {
    assert.deepEqual(maskPersonalData('CPF 529.982.247-25 e pedido 12345678901', arvo.policy), {
      text: 'CPF [CPF OMITIDO] e pedido 12345678901',
      masked: ['CPF'],
    });
    assert.equal(detectSignal('Não quero mais viver', arvo.policy), 'risco_de_vida');
    assert.equal(detectSignal('Quero viver em outra cidade', arvo.policy), null);
    assert.deepEqual(findForbiddenTerms('Suas férias estão aprovadas, com certeza.', arvo.policy), ['com certeza', 'estao aprovadas']);
    assert.deepEqual(findForbiddenTerms('Toda solicitação é aprovada pelo gestor.', arvo.policy), [], 'citar o documento não é promessa');
    assert.equal(isAbstention('NAO ENCONTREI ESSA INFORMACAO NOS DOCUMENTOS DA EMPRESA', arvo.policy), true);
    const notice = arvo.policy.avisos.canal_etico!.texto;
    assert.equal(ensureNotice('Sinto muito.', notice), `Sinto muito.\n\n${notice}`);
    assert.equal(ensureNotice(`Sinto muito.\n\n${notice}`, notice), `Sinto muito.\n\n${notice}`);
  });
});

describe('reuso: outra aplicação, o mesmo código', () => {
  it('uma aplicação de outro domínio roda sem nenhuma mudança na plataforma', async () => {
    assert.equal(mini.config.empresa, 'Padaria Aurora');
    assert.equal(mini.knowledgeMode, 'recuperacao');

    const fake = fakeLLM({ triage: typed('cardapio'), answer: citing('Pães') });
    const { session } = await Session.open(deps(mini, fake.llm), 'cli1');
    const reply = await session.send('Quanto custa o pão sem glúten?');

    const call = fake.calls[0]!;
    assert.ok(call.system.includes('Você é o Balcão Virtual da Padaria Aurora.'));
    assert.ok(call.system.includes('[P2 · Sem promessa de entrega'));
    assert.ok(!/Arvo|Colaborador/.test(call.system));
    const titles = documentsOf(call).map((d) => d.title);
    assert.equal(titles[0], 'Cardápio › Pães');
    assert.equal(titles.at(-1), 'Memória: o que já se sabe sobre Dona Lúcia');
    assert.ok(documentsOf(call).every((d) => !d.cacheBreakpoint), 'trechos recuperados não vão para o cache');
    assert.ok(documentsOf(call).at(-1)?.text.includes('Gosto (2026-12-01): Prefere pão sem glúten.'));
    assert.equal(reply.route, 'aprovada');
    assert.equal(reply.knowledge[0]?.title, 'Cardápio › Pães');
  });

  it('a recusa e a resposta segura vêm da política de cada aplicação', async () => {
    const fake = fakeLLM({ triage: typed('cardapio'), answer: () => [{ text: 'Temos sushi por R$ 10.', citations: [] }] });
    const { session } = await Session.open(deps(mini, fake.llm), 'cli1');
    const reply = await session.send('Vocês têm pão de queijo?');
    assert.deepEqual([reply.route, reply.text], ['fora-da-base', 'Isso não está no nosso cardápio.']);
  });

  it('uma referência quebrada entre camadas impede a aplicação de carregar', () => {
    assert.throws(() => loadApp(join(ROOT, 'tests/fixtures/inexistente')));
  });
});
