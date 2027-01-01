import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { passed, recheck, renderDemo, renderReport, runSuite, summarize, type BehaviorFile, type Scenario, type ScenarioOutcome } from '../eval/behavior.js';
import { createGateway, describeError } from '../platform/model/anthropic-gateway.js';
import { loadApp } from '../platform/runtime/app.js';
import { ConfigError, loadConfig } from './config.js';

const REPORT = 'docs/testes.md';
const DEMO = 'docs/demonstracao.md';
const DATA = 'docs/testes.json';
/** O cenário que vira a demonstração. */
const DEMO_SCENARIO = 'jornada-ana';
/** Relógio da suíte: fixo, para os cenários darem o mesmo contexto em qualquer dia. */
const START_DATE = '2026-12-31T12:00:00.000Z';

/**
 * `npm run comportamento`                  roda todos os cenários (chama a API)
 * `npm run comportamento -- --cenario id`  roda só um cenário e atualiza os relatórios
 * `npm run reavaliar`                      refaz as verificações de código e os relatórios, sem chamar a API
 */
async function main(): Promise<void> {
  const { values } = parseArgs({ options: { reavaliar: { type: 'boolean' }, cenario: { type: 'string', multiple: true } } });
  const config = loadConfig();
  const app = loadApp(config.appDir);
  const scenarios = JSON.parse(readFileSync('eval/cenarios.json', 'utf8')) as Scenario[];
  const saved = existsSync(DATA) ? (JSON.parse(readFileSync(DATA, 'utf8')) as BehaviorFile) : null;
  let file: BehaviorFile;

  if (values.reavaliar) {
    if (!saved) throw new ConfigError(`Não há ${DATA}. Rode \`npm run comportamento\` primeiro.`);
    file = { meta: saved.meta, outcomes: recheck(saved.outcomes, scenarios, app.policy) };
    console.log('Verificações de código refeitas sobre as respostas gravadas; nenhuma chamada ao modelo.');
  } else {
    try {
      process.loadEnvFile();
    } catch {
      // Sem arquivo .env; segue com o ambiente do processo.
    }
    const { llm } = createGateway(config);
    const selected = values.cenario ? scenarios.filter((s) => values.cenario?.includes(s.id)) : scenarios;
    if (selected.length === 0) throw new ConfigError('Nenhum cenário corresponde ao filtro.');

    const fresh = await runSuite({ app, llm, startDate: new Date(START_DATE) }, selected, (done, total) => {
      if (done % 5 === 0 || done === total) console.log(`${done} de ${total} execuções concluídas`);
    });

    // Uma rodada parcial substitui só os cenários refeitos; os demais são mantidos.
    const key = (o: ScenarioOutcome): string => `${o.scenarioId}|${o.without ?? ''}`;
    const replacedScenarios = new Set(fresh.map((o) => o.scenarioId));
    const kept = (saved?.outcomes ?? []).filter((o) => !replacedScenarios.has(o.scenarioId) && scenarios.some((s) => s.id === o.scenarioId));
    const order = new Map(scenarios.map((s, i) => [s.id, i]));
    file = {
      meta: { generatedAt: new Date().toISOString().slice(0, 10), startDate: START_DATE.slice(0, 10), model: config.model, effort: config.effort, app: app.config.id },
      outcomes: [...kept, ...fresh].sort((a, b) => (order.get(a.scenarioId) ?? 0) - (order.get(b.scenarioId) ?? 0) || key(a).localeCompare(key(b))),
    };
  }

  mkdirSync('docs', { recursive: true });
  writeFileSync(REPORT, renderReport(file, scenarios) + '\n');
  writeFileSync(DATA, JSON.stringify(file, null, 2) + '\n');
  const demo = scenarios.find((s) => s.id === DEMO_SCENARIO);
  if (demo) {
    const text = renderDemo(file, demo);
    if (text) writeFileSync(DEMO, text + '\n');
  }

  const s = summarize(file.outcomes, scenarios);
  console.log(`\nCenários aprovados: ${s.scenariosPassed} de ${s.scenarios} · verificações: ${s.checksPassed} de ${s.checks} · US$ ${s.costPerTurn.toFixed(5)} por turno`);
  for (const outcome of file.outcomes.filter((o) => o.without === null && !passed(o))) console.log(`  falhou: ${outcome.scenarioId}`);
  console.log(`\nRelatórios em ${REPORT} e ${DEMO}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof ConfigError ? error.message : `Erro: ${describeError(error)}`);
  process.exitCode = 1;
});
