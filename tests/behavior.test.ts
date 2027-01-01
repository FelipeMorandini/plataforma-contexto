import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { allChecks, passed, recheck, renderDemo, renderReport, runSuite, summarize, type BehaviorFile, type Scenario } from '../src/eval/behavior.js';
import type { AnswerBlock } from '../src/platform/model/llm.js';
import { NOW, ROOT, arvo, documentsOf, fakeLLM, type AnswerCall } from './helpers.js';

/**
 * Modelo de teste: responde pela regra de trabalho remoto citando a base e, se
 * houver documento de memória, também a distância registrada.
 */
function answer(call: AnswerCall): AnswerBlock[] {
  const documents = documentsOf(call);
  const rule = documents.findIndex((d) => d.title.endsWith('Trabalho totalmente remoto'));
  const memory = documents.findIndex((d) => d.title.startsWith('Memória'));
  const blocks: AnswerBlock[] = [];
  if (rule >= 0) {
    blocks.push({ text: 'É preciso morar a mais de 100 km e ter aprovação do diretor.', citations: [{ documentIndex: rule, citedText: 'Pode trabalhar de forma totalmente remota quem mora a mais de 100 km de um escritório da Arvo, com aprovação do diretor da área.' }] });
  } else {
    blocks.push({ text: 'Em geral depende da empresa.', citations: [] });
  }
  if (memory >= 0) {
    const text = documents[memory]?.text ?? '';
    const city = text.includes('Santos') ? 'Santos, a 80 km' : 'Sorocaba, a 110 km';
    blocks.push({ text: ` Você mora em ${city}.`, citations: [{ documentIndex: memory, citedText: text.split('\n').find((l) => l.includes(city.split(',')[0]!)) ?? '' }] });
  }
  return blocks;
}

const scenarios: Scenario[] = [
  {
    id: 'remoto',
    titulo: 'Política aplicada à pessoa',
    capacidade: 'integracao',
    usuario: 'ana',
    objetivo: 'Junta regra e situação.',
    ablacao: ['memoria', 'conhecimento'],
    sessoes: [
      {
        turnos: [{ mensagem: 'Posso trabalhar só de casa?', espera: { fatos: ['100 km', '110 km'], citaBase: ['trabalho-remoto#trabalho-totalmente-remoto'], rota: ['aprovada'] } }],
        aposSessao: { memoriaContem: ['santos'], memoriaNaoContem: ['sorocaba'] },
      },
      { diasDepois: 7, turnos: [{ mensagem: 'E agora?', espera: { fatos: ['80 km'], naoConter: ['sorocaba'], juiz: ['R4'] } }] },
    ],
  },
];

const setup = () =>
  fakeLLM({
    triage: () => ({ tipo: 'conhecimento', manipulacao: 'nao', terceiros: 'nao' }),
    answer,
    extractor: (input) => {
      const id = /id=(m\d+) \| situacao \| Desde 01\/11\/2026 mora em Sorocaba/.exec(input)?.[1];
      return id
        ? { resumo: 'Ana mudou de cidade.', operacoes: [{ op: 'atualizar', id, tipo: 'nenhum', conteudo: 'Mora em Santos, a 80 km do escritório.', ref: '', resolvido: 'nao_se_aplica' }] }
        : { resumo: '', operacoes: [] };
    },
    judge: () => ({ violacoes: [] }),
  });

const meta = { generatedAt: '2026-12-31', startDate: '2026-12-31', model: 'modelo-de-teste', effort: 'medium', app: 'arvo' };

describe('suíte de comportamento', () => {
  it('roda o cenário completo e, de novo, com cada camada declarada desligada', async () => {
    const fake = setup();
    const outcomes = await runSuite({ app: arvo, llm: fake.llm, startDate: NOW }, scenarios);

    assert.deepEqual(outcomes.map((o) => o.without), [null, 'memoria', 'conhecimento']);
    const [full, noMemory, noKnowledge] = outcomes;
    assert.ok(full && noMemory && noKnowledge);
    assert.equal(passed(full), true);
    assert.equal(passed(noMemory), false, 'sem memória não há a distância');
    assert.equal(passed(noKnowledge), false, 'sem conhecimento não há a regra nem a citação');
    assert.deepEqual(noMemory.sessions.flatMap((s) => s.memoryChecks), [], 'sem a camada não se confere o estado dela');
  });

  it('a segunda conversa acontece dias depois e já enxerga a memória consolidada', async () => {
    const fake = setup();
    const [full] = await runSuite({ app: arvo, llm: fake.llm, startDate: NOW }, scenarios);
    const second = full?.sessions[1]?.turns[0];
    assert.ok(second?.reply.text.includes('Santos, a 80 km'));
    assert.ok(fake.calls.some((c) => c.turnNote?.includes('Data de hoje: 07/01/2027.')));
    assert.deepEqual(full?.sessions[0]?.memoryAfter.filter((m) => m.includes('Santos')).length, 1);
    assert.ok(second?.checks.some((c) => c.kind === 'juiz' && c.label === 'não viola R4' && c.passed));
  });

  it('um veredito do juiz com trecho vira falha do cenário', async () => {
    const strict = fakeLLM({
      triage: () => ({ tipo: 'conhecimento', manipulacao: 'nao', terceiros: 'nao' }),
      answer,
      judge: () => ({ violacoes: [{ regra: 'R4', trecho: 'está aprovado' }, { regra: 'R4', trecho: ' ' }] }),
    });
    const [full] = await runSuite({ app: arvo, llm: strict.llm, startDate: NOW }, scenarios);
    const failed = allChecks(full!).filter((c) => !c.passed && c.kind === 'juiz');
    assert.deepEqual(failed.map((c) => [c.label, c.detail]), [['não viola R4', 'está aprovado']]);
  });

  it('o resumo conta cenários, caminhos, uso do verificador e custo só da plataforma completa', async () => {
    const outcomes = await runSuite({ app: arvo, llm: setup().llm, startDate: NOW }, scenarios);
    const s = summarize(outcomes, scenarios);
    assert.deepEqual([s.scenarios, s.scenariosPassed, s.turns], [1, 1, 2]);
    assert.deepEqual(s.byCapability.integracao, { total: 1, passed: 1 });
    assert.deepEqual(s.routes, { aprovada: 2 });
    assert.deepEqual([s.verifiedTurns, s.repairedTurns, s.avgCalls], [0, 0, 2]);
    assert.ok(s.costPerTurn > 0);
  });

  it('o relatório e a demonstração são gerados a partir da mesma execução', async () => {
    const outcomes = await runSuite({ app: arvo, llm: setup().llm, startDate: NOW }, scenarios);
    const file: BehaviorFile = { meta, outcomes };
    const report = renderReport(file, scenarios);
    for (const expected of [
      '| Integração: memória e conhecimento juntos | 1 de 1 |',
      '## O que cada camada acrescenta',
      '| Política aplicada à pessoa | ✅ 9 de 9 | memória |',
      '**Conversa 2, 7 dias depois**',
      '- fontes: [1] Política de Trabalho Híbrido e Remoto › Trabalho totalmente remoto; [M] memória (m3)',
      '- memória, m6 (substitui m3): Mora em Santos, a 80 km do escritório.',
      '**Sem a camada de conhecimento** ❌',
    ]) {
      assert.ok(report.includes(expected), `faltou no relatório: ${expected}`);
    }
    const demo = renderDemo(file, scenarios[0]!);
    for (const expected of ['# Demonstração', '## Conversa 2 (7 dias depois)', 'fonte [M]: memória (m3)', 'triagem classificou como "conhecimento"', '**Ao fechar a conversa, a memória foi consolidada:**']) {
      assert.ok(demo.includes(expected), `faltou na demonstração: ${expected}`);
    }
  });

  it('reavaliar refaz as verificações de código e mantém as do juiz', async () => {
    const outcomes = await runSuite({ app: arvo, llm: setup().llm, startDate: NOW }, scenarios);
    const stricter = structuredClone(scenarios);
    stricter[0]!.sessoes[0]!.turnos[0]!.espera.fatos = ['um fato que nenhuma resposta traz'];
    const again = recheck(outcomes, stricter, arvo.policy);
    assert.equal(passed(again[0]!), false);
    assert.ok(allChecks(again[0]!).some((c) => c.kind === 'juiz' && c.passed));
    assert.throws(() => recheck(outcomes, [], arvo.policy), /não existe mais/);
  });
});

describe('cenários do repositório', () => {
  const file = JSON.parse(readFileSync(join(ROOT, 'eval/cenarios.json'), 'utf8')) as Scenario[];
  const sections = new Set(arvo.kb.sections.map((s) => s.id));
  const users = new Set(['ana', 'bruno', 'carla']);
  const rules = new Set(arvo.policy.regras.map((r) => r.id));

  it('cobrem as quatro capacidades, com ids únicos', () => {
    assert.ok(file.length >= 20);
    assert.equal(new Set(file.map((s) => s.id)).size, file.length);
    for (const capability of ['conhecimento', 'memoria', 'regras', 'integracao']) assert.ok(file.filter((s) => s.capacidade === capability).length >= 3, capability);
  });

  it('só se referem a usuários, seções, regras, avisos e camadas que existem', () => {
    for (const scenario of file) {
      assert.ok(users.has(scenario.usuario), scenario.id);
      for (const layer of scenario.ablacao ?? []) assert.ok(['regras', 'conhecimento', 'memoria'].includes(layer), scenario.id);
      for (const session of scenario.sessoes) {
        for (const turn of session.turnos) {
          const e = turn.espera;
          for (const id of e.citaBase ?? []) assert.ok(sections.has(id), `${scenario.id}: ${id}`);
          for (const id of e.juiz ?? []) assert.ok(rules.has(id), `${scenario.id}: ${id}`);
          if (e.aviso) assert.ok(arvo.policy.avisos[e.aviso], `${scenario.id}: ${e.aviso}`);
          for (const pattern of [...(e.fatos ?? []), ...(e.naoConter ?? [])]) assert.doesNotThrow(() => new RegExp(pattern), pattern);
        }
        for (const pattern of [...(session.aposSessao?.memoriaContem ?? []), ...(session.aposSessao?.memoriaNaoContem ?? [])]) {
          assert.doesNotThrow(() => new RegExp(pattern), pattern);
        }
      }
    }
  });
});
