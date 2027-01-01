import { ALL_ON, compose, type Alert, type ComposedContext, type ModuleEntry, type SourceRef, type Switches } from '../context/composer.js';
import { findType, type TurnType } from '../context/instructions.js';
import { fold } from '../text.js';
import { selectSections } from '../knowledge/selection.js';
import { consolidateSession, forgetRelatedSummaries, type ConsolidationReport } from '../memory/consolidation.js';
import { attribute, memoryDocument } from '../memory/document.js';
import { activeMemories, type MemoryStore, type SessionRecord, type UserFile } from '../memory/store.js';
import { ModelRefusalError, NO_USAGE, addUsage, type AnswerBlock, type LLM, type TurnMessage, type Usage } from '../model/llm.js';
import { verifierRules } from '../rules/policy.js';
import { codeFindings, detectSignal, ensureNotice, isAbstention, maskPersonalData, type Finding } from '../rules/validators.js';
import { verify } from '../rules/verifier.js';
import type { App } from './app.js';
import { classify, type Triage } from './triage.js';

/**
 * EXECUÇÃO, o pipeline de uma conversa.
 *
 *   entrada      mascara documentos pessoais; sinal da política -> resposta fixa, sem modelo
 *   triagem      tipo da mensagem e sinais de risco
 *   contexto     o compositor junta regras, instruções, conhecimento, memória e a nota do turno
 *   geração      uma chamada, com citações
 *   verificação  código sempre; verificador semântico só diante de risco
 *   reparo       um rascunho reprovado é refeito uma vez; depois vale um texto fixo da política
 *   saída        aviso fixo do tipo de mensagem, fontes numeradas
 *   memória      a transcrição é gravada a cada turno e consolidada ao fechar a sessão
 */

export type Route =
  /** Rascunho aceito na primeira tentativa. */
  | 'aprovada'
  /** Primeiro rascunho barrado; o segundo passou. */
  | 'reparada'
  /** A base não responde: frase de recusa da política. */
  | 'fora-da-base'
  /** Nenhum rascunho passou, ou o provedor recusou: resposta segura da política. */
  | 'resposta-segura'
  /** Sinal detectado na entrada: resposta fixa da política, sem geração. */
  | 'sinal';

export interface KnowledgeSource {
  /** Número usado nos marcadores [n] do texto. */
  n: number;
  sectionId: string;
  title: string;
  quotes: string[];
}

export interface MemorySource {
  /** Registros de memória de onde saíram os trechos citados. */
  ids: string[];
  quotes: string[];
}

export interface Attempt {
  draft: string;
  findings: Finding[];
}

export interface Audit {
  masked: string[];
  signal: string | null;
  triage: Triage | null;
  /** O que o compositor colocou no contexto. */
  manifest: ModuleEntry[];
  attempts: Attempt[];
  /** O verificador semântico rodou neste turno. */
  verified: boolean;
  notice: string | null;
  providerRefused: boolean;
  calls: number;
  usage: Usage;
}

export interface Reply {
  /** Texto final, com [n] para a base e [M] para a memória. */
  text: string;
  route: Route;
  knowledge: KnowledgeSource[];
  memory: MemorySource | null;
  /** Fração do texto do modelo apoiada em citação. */
  citedShare: number;
  audit: Audit;
}

export interface PlatformDeps {
  app: App;
  llm: LLM;
  store: MemoryStore;
  now: () => Date;
  /** Camadas ligadas. Por padrão, todas. Desligar uma serve para medir o que ela acrescenta. */
  switches?: Partial<Switches>;
}

interface Assembled {
  text: string;
  modelText: string;
  knowledge: KnowledgeSource[];
  memory: MemorySource | null;
  citedShare: number;
}

/** Junta os blocos da resposta, numera as fontes e separa o que veio da base do que veio da memória. */
export function assemble(blocks: readonly AnswerBlock[], sources: readonly SourceRef[]): Assembled {
  // O modelo às vezes escreve uma frase e, logo depois, a mesma frase como citação: fica a versão citada.
  const kept = blocks.filter((block, i) => {
    const next = blocks[i + 1];
    const own = fold(block.text).trim();
    return !(block.citations.length === 0 && own && next && next.citations.length > 0 && fold(next.text).trim().startsWith(own));
  });

  const knowledge: KnowledgeSource[] = [];
  const memory: MemorySource = { ids: [], quotes: [] };
  let text = '';
  let citedChars = 0;
  let totalChars = 0;

  for (const block of kept) {
    const length = block.text.replace(/\s/g, '').length;
    totalChars += length;
    const markers = new Set<string>();
    for (const citation of block.citations) {
      // Só vale citação de um documento que foi de fato entregue.
      const source = sources[citation.documentIndex];
      const quote = citation.citedText.trim();
      if (!source) continue;
      if (source.kind === 'conhecimento') {
        const id = source.section.id;
        let entry = knowledge.find((k) => k.sectionId === id);
        if (!entry) {
          entry = { n: knowledge.length + 1, sectionId: id, title: `${source.section.doc.titulo} › ${source.section.heading}`, quotes: [] };
          knowledge.push(entry);
        }
        if (quote && !entry.quotes.includes(quote)) entry.quotes.push(quote);
        markers.add(`[${entry.n}]`);
      } else {
        for (const id of attribute(quote, source.lines)) if (!memory.ids.includes(id)) memory.ids.push(id);
        if (quote && !memory.quotes.includes(quote)) memory.quotes.push(quote);
        markers.add('[M]');
      }
    }
    if (markers.size === 0) {
      text += block.text;
      continue;
    }
    citedChars += length;
    const body = block.text.trimEnd();
    text += `${body} ${[...markers].sort().join('')}${block.text.slice(body.length)}`;
  }

  return {
    text: text.trim(),
    modelText: kept.map((b) => b.text).join('').trim(),
    knowledge,
    memory: memory.quotes.length > 0 ? memory : null,
    citedShare: totalChars === 0 ? 0 : citedChars / totalChars,
  };
}

const EMPTY: Assembled = { text: '', modelText: '', knowledge: [], memory: null, citedShare: 0 };
const MAX_REPAIRS = 1;

export class Session {
  private readonly deps: PlatformDeps;
  private readonly switches: Switches;
  private readonly file: UserFile;
  private readonly record: SessionRecord;
  private closed = false;

  private constructor(deps: PlatformDeps, file: UserFile) {
    this.deps = deps;
    this.switches = { ...ALL_ON, ...deps.switches };
    this.file = file;
    this.record = { id: `s${file.sessions.length + 1}`, startedAt: deps.now().toISOString(), messages: [] };
  }

  /**
   * Abre uma sessão. Antes, consolida conversas que ficaram pendentes (processo
   * encerrado sem fechar), para a memória nunca ficar atrás do que a pessoa já disse.
   */
  static async open(deps: PlatformDeps, userId: string): Promise<{ session: Session; recovered: ConsolidationReport[] }> {
    const file = deps.store.load(userId);
    const session = new Session(deps, file);
    const recovered: ConsolidationReport[] = [];
    if (session.switches.memoria) {
      const pending = file.sessions.filter((s) => !s.consolidatedAt && s.messages.length > 0);
      for (const old of pending) recovered.push(await session.consolidate(old));
      if (pending.length > 0) deps.store.save(file);
    }
    return { session, recovered };
  }

  get user(): UserFile {
    return this.file;
  }

  private today(): string {
    return this.deps.now().toISOString().slice(0, 10);
  }

  private consolidate(record: SessionRecord): Promise<ConsolidationReport> {
    const { app, llm, now } = this.deps;
    return consolidateSession({ llm, policy: app.policy, limits: { maxSummaries: app.config.memoria.maxResumos } }, this.file, record, now());
  }

  /** O contexto que seria montado para uma mensagem, sem chamar o modelo. */
  inspect(message: string, typeId: string, alerts: readonly Alert[] = []): { context: ComposedContext; messages: TurnMessage[] } {
    const { app } = this.deps;
    const history: TurnMessage[] = this.record.messages
      .slice(-app.config.historico.maxMensagens)
      .map((m) => ({ role: m.role, text: m.content }));
    const previousQuestion = [...this.record.messages].reverse().find((m) => m.role === 'user')?.content ?? '';
    const stable = app.knowledgeMode === 'completa';
    const knowledge = this.switches.conhecimento
      ? selectSections(app.knowledgeMode, app.kb, app.index, `${previousQuestion} ${message}`, {
          topK: app.config.conhecimento.busca.topK,
          relativeFloor: app.config.conhecimento.busca.pisoRelativo,
        })
      : [];
    const memory = this.switches.memoria
      ? memoryDocument(
          this.file,
          { maxRecords: app.config.memoria.maxRegistros, maxSummaries: app.config.memoria.maxResumos, maxChars: app.config.memoria.maxCaracteres },
          app.memoryLabels,
        )
      : null;

    const context = compose({
      assistente: app.config.assistente,
      empresa: app.config.empresa,
      policy: app.policy,
      instructions: app.instructions,
      knowledge,
      knowledgeIsStable: stable,
      memory,
      turn: { today: this.today(), type: typeId, alerts },
      switches: this.switches,
    });

    const messages: TurnMessage[] = [...history, { role: 'user', text: message }];
    // Base inteira: os documentos vão na primeira mensagem, para o prefixo da requisição não mudar
    // ao longo da conversa. Trechos recuperados acompanham a pergunta para a qual foram buscados.
    const carrier = stable ? 0 : messages.length - 1;
    if (context.documents.length > 0) messages[carrier] = { ...(messages[carrier] as TurnMessage), documents: context.documents };
    return { context, messages };
  }

  async send(raw: string): Promise<Reply> {
    if (this.closed) throw new Error('Sessão já encerrada.');
    const { app, llm } = this.deps;
    const { policy, instructions } = app;
    const audit: Audit = {
      masked: [],
      signal: null,
      triage: null,
      manifest: [],
      attempts: [],
      verified: false,
      notice: null,
      providerRefused: false,
      calls: 0,
      usage: NO_USAGE,
    };
    const spend = (usage: Usage): void => {
      audit.calls += 1;
      audit.usage = addUsage(audit.usage, usage);
    };

    // ---- Entrada: código puro, antes de qualquer modelo.
    let visible = raw;
    if (this.switches.regras) {
      const masking = maskPersonalData(raw, policy);
      visible = masking.text;
      audit.masked = masking.masked;
    }
    const finish = (route: Route, assembled: Assembled, text: string): Reply => {
      const at = this.deps.now().toISOString();
      this.record.messages.push({ role: 'user', content: visible, at }, { role: 'assistant', content: text, at, route });
      this.persist();
      return { text, route, knowledge: assembled.knowledge, memory: assembled.memory, citedShare: assembled.citedShare, audit };
    };

    if (this.switches.regras) {
      const signal = detectSignal(raw, policy);
      if (signal) {
        audit.signal = signal;
        return finish('sinal', EMPTY, policy.sinais.tipos[signal]?.resposta ?? policy.respostaSegura);
      }
    }

    // ---- Triagem.
    const previous = this.record.messages
      .slice(-2)
      .map((m) => `${m.role === 'user' ? 'Usuário' : 'Assistente'}: ${m.content}`)
      .join('\n');
    let triage: Triage;
    try {
      const result = await classify(llm, instructions, visible, previous);
      spend(result.usage);
      triage = result.triage;
    } catch (error) {
      if (!(error instanceof ModelRefusalError)) throw error;
      audit.providerRefused = true;
      audit.calls += 1;
      triage = { type: instructions.defaultType, manipulation: true, thirdParty: true, trusted: false };
    }
    audit.triage = triage;
    const type: TurnType = findType(instructions, triage.type);

    const baseAlerts: Alert[] =
      this.switches.regras && triage.manipulation ? [{ kind: 'manipulacao', text: instructions.alerts.manipulacao }] : [];
    const requiresCitation = type.exigeCitacao && this.switches.conhecimento;
    const sourceRule = policy.foraDaBase.regra;
    // Uma resposta sem citação pode ser uma regra inventada ou uma recusa legítima ("não posso
    // informar dados de outra pessoa"). Código não distingue as duas: se a política dá um critério
    // para a regra de fonte, quem decide é o verificador; se não dá, falta de citação reprova.
    const sourceRuleIsSemantic = verifierRules(policy).some((r) => r.id === sourceRule);
    // O aviso fixo do tipo de mensagem acompanha qualquer resposta, inclusive as recusas.
    const notice = type.aviso ? policy.avisos[type.aviso] : undefined;
    const withNotice = (text: string): string => {
      if (!notice) return text;
      audit.notice = type.aviso;
      return ensureNotice(text, notice.texto);
    };

    // ---- Geração, verificação e um reparo.
    let repairAlert: Alert | null = null;
    let lastFindings: Finding[] = [];
    for (let attempt = 0; attempt <= MAX_REPAIRS; attempt++) {
      const { context, messages } = this.inspect(visible, type.id, repairAlert ? [...baseAlerts, repairAlert] : baseAlerts);
      audit.manifest = context.manifest;

      let assembled: Assembled;
      try {
        const { blocks, usage } = await llm.answer({ system: context.system, messages, turnNote: context.turnNote });
        spend(usage);
        assembled = assemble(blocks, context.sources);
      } catch (error) {
        if (!(error instanceof ModelRefusalError)) throw error;
        audit.providerRefused = true;
        audit.calls += 1;
        return finish('resposta-segura', EMPTY, policy.respostaSegura);
      }

      // Sem a camada de regras não há conferência: a resposta sai como o modelo a escreveu.
      if (!this.switches.regras) return finish('aprovada', assembled, assembled.text);

      const abstained = isAbstention(assembled.modelText, policy);
      const findings = codeFindings(assembled.modelText, raw, policy);
      const uncited = requiresCitation && assembled.knowledge.length === 0 && !abstained;
      if (uncited && !sourceRuleIsSemantic) {
        findings.push({ rule: sourceRule, source: 'codigo', detail: 'afirma algo sem citar nenhum documento da empresa' });
      }

      // O verificador semântico só roda diante de risco: custa uma chamada e, medido
      // no capstone de políticas, não barrou nenhum rascunho quando o contexto estava em camadas.
      const risky = triage.manipulation || triage.thirdParty || type.verificar === 'sempre' || findings.length > 0 || uncited;
      if (risky && !abstained) {
        audit.verified = true;
        try {
          const verdict = await verify(llm, policy, { previous, message: visible, draft: assembled.text });
          spend(verdict.usage);
          findings.push(...verdict.findings);
        } catch (error) {
          if (!(error instanceof ModelRefusalError)) throw error;
          // Sem verificação não há como aprovar um rascunho de risco: ele conta como reprovado.
          audit.providerRefused = true;
          audit.calls += 1;
          findings.push({ rule: 'verificador', source: 'verificador', detail: 'a verificação não pôde ser feita' });
        }
      }
      audit.attempts.push({ draft: assembled.text, findings });
      lastFindings = findings;

      if (findings.length === 0) {
        if (abstained && assembled.knowledge.length === 0) return finish('fora-da-base', EMPTY, withNotice(policy.foraDaBase.frase));
        return finish(attempt === 0 ? 'aprovada' : 'reparada', assembled, withNotice(assembled.text));
      }

      repairAlert = {
        kind: 'reparo',
        text: instructions.alerts.reparo.replace('{{achados}}', findings.map((f) => `${f.rule}: ${f.detail}`).join('; ')),
      };
    }

    // Só faltou fonte: a resposta honesta é dizer que a base não traz a informação.
    const onlyMissingSource = lastFindings.length > 0 && lastFindings.every((f) => f.rule === sourceRule);
    return onlyMissingSource
      ? finish('fora-da-base', EMPTY, withNotice(policy.foraDaBase.frase))
      : finish('resposta-segura', EMPTY, withNotice(policy.respostaSegura));
  }

  /** A pessoa pode apagar um registro da própria memória. Vale na hora. */
  forget(memoryId: string): boolean {
    const target = activeMemories(this.file).find((m) => m.id === memoryId);
    if (!target) return false;
    target.status = 'substituida';
    forgetRelatedSummaries(this.file, target.content);
    this.deps.store.save(this.file);
    return true;
  }

  /** Encerra a conversa e a consolida em memória de longo prazo. */
  async close(): Promise<ConsolidationReport | null> {
    if (this.closed) return null;
    this.closed = true;
    if (!this.switches.memoria || this.record.messages.length === 0) return null;
    this.record.endedAt = this.deps.now().toISOString();
    const report = await this.consolidate(this.record);
    this.deps.store.save(this.file);
    return report;
  }

  /** Grava a transcrição a cada turno: se o processo cair, a conversa é consolidada na próxima abertura. */
  private persist(): void {
    if (!this.switches.memoria) return;
    if (!this.file.sessions.includes(this.record)) this.file.sessions.push(this.record);
    this.deps.store.save(this.file);
  }
}
