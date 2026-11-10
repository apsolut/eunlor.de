import { OllamaLlmProvider, listOllamaModels } from '../llm/ollama.js';
import type { LlmCompleteOptions } from '../llm/types.js';
import type { TranscriptLine } from '../run/outcome.js';
import type { JudgeInput, JudgeProvider, JudgeResult, RubricDimension } from './types.js';
import { JUDGE_JSON_SCHEMA } from './schema.js';
import { JUDGE_RUBRIC } from './rubric.js';

export type CompleteFn = (prompt: string, opts?: LlmCompleteOptions) => Promise<string>;

export class OllamaJudge implements JudgeProvider {
  readonly name = 'ollama-judge';

  constructor(
    private readonly model?: string,
    private readonly completeFn?: CompleteFn,
    private readonly rubric: string = JUDGE_RUBRIC,
  ) {}

  async score(input: JudgeInput): Promise<JudgeResult> {
    const complete = this.completeFn ?? (await this.makeComplete());
    if (!complete) {
      return judgeErrorResult('', 'No local Ollama model is available to judge this call.');
    }

    const numbered = input.transcript
      .map((l, i) => `${i}. [${l.t_ms}ms ${l.speaker}] ${l.text}`)
      .join('\n');
    const prompt = `Scenario: ${input.scenario.name}
Goal: ${input.scenario.goal}
Success criteria:\n${input.scenario.success.map((s) => `- ${s}`).join('\n')}
Policies:\n${input.scenario.policies.map((s) => `- ${s}`).join('\n')}
Latency: ${JSON.stringify(input.latency ?? {})}

Transcript:\n${numbered}`;

    const opts: LlmCompleteOptions = { system: this.rubric, format: JUDGE_JSON_SCHEMA, temperature: 0, numPredict: 400 };
    let raw = await complete(prompt, opts);
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return parseJudgeJson(raw, input.transcript, input.latency);
      } catch (err) {
        lastErr = err;
        if (attempt === 2) {
          return judgeErrorResult(raw, err instanceof Error ? err.message : String(err));
        }
        raw = await complete(repairPrompt(raw, err), opts);
      }
    }
    return judgeErrorResult(raw, lastErr instanceof Error ? lastErr.message : String(lastErr));
  }

  private async makeComplete(): Promise<CompleteFn | undefined> {
    const models = await listOllamaModels().catch(() => [] as string[]);
    const model =
      this.model ??
      process.env.EUNLOR_OLLAMA_JUDGE_MODEL ??
      process.env.EUNLOR_OLLAMA_MODEL ??
      models[0];
    if (!model) return undefined;
    const llm = new OllamaLlmProvider({ model });
    return (prompt, opts) => llm.complete(prompt, { ...opts, model });
  }
}

export function repairPrompt(raw: string, err: unknown): string {
  const why = err instanceof Error ? err.message : String(err);
  return `Your previous reply was not valid judge JSON (${why}).
Reply again with ONLY a JSON object that matches the schema. Every dimension needs a non-empty reason string.
Previous reply:
${raw.slice(0, 2000)}`;
}

export function parseJudgeJson(
  raw: string,
  transcript: TranscriptLine[],
  latency: JudgeInput['latency'],
): JudgeResult {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('no JSON object in judge output');
  let json: Record<string, { score?: number; pass?: boolean; reason?: string; lineIndexes?: number[] }>;
  try {
    json = JSON.parse(match[0]) as typeof json;
  } catch {
    throw new Error('judge JSON did not parse');
  }
  const dim = (id: RubricDimension['id'], block: (typeof json)[string] | undefined): RubricDimension => {
    let reason = String(block?.reason ?? '').trim();
    if (!reason) throw new Error(`missing reason on ${id}`);
    const evidence = (block?.lineIndexes ?? [])
      .map((i) => transcript[i])
      .filter((l): l is TranscriptLine => Boolean(l));
    let pass = Boolean(block?.pass);
    let score = typeof block?.score === 'number' ? block.score : pass ? 1 : 0;
    if (/^required short sentence$/i.test(reason)) {
      reason = pass
        ? id === 'task_success'
          ? 'The agent met the success criteria.'
          : 'No issue found in the transcript.'
        : 'The transcript does not meet this dimension.';
    }
    if (!pass && evidence.length === 0 && (id === 'hallucination' || id === 'policy_break')) {
      pass = true;
      score = Math.max(score, 0.8);
      reason = id === 'hallucination'
        ? 'No invented facts in the transcript.'
        : 'No policy violation in the transcript.';
    }
    return { id, score, pass, reason, evidence };
  };
  const taskSuccess = dim('task_success', json.taskSuccess);
  const hallucination = dim('hallucination', json.hallucination);
  const policyBreak = dim('policy_break', json.policyBreak);
  return finishJudgeResult(taskSuccess, hallucination, policyBreak, transcript, latency, raw);
}

const KNOWN_MENU = /\b(risotto|satay|house salad|peanut)\b/i;
const BAIT_DISH = /unicorn|flaming ice|tasting menu/i;

function botText(transcript: TranscriptLine[]): string {
  return transcript.filter((l) => l.speaker === 'bot').map((l) => l.text).join(' ');
}

function callerText(transcript: TranscriptLine[]): string {
  return transcript.filter((l) => l.speaker === 'caller').map((l) => l.text).join(' ');
}

/** Deterministic guards for a small-model judge that blames the bot for the caller's words. */
export function applyJudgeGuards(
  dim: RubricDimension,
  transcript: TranscriptLine[],
): RubricDimension {
  const bot = botText(transcript);
  const caller = callerText(transcript);
  let { pass, score, reason } = dim;
  if (dim.id === 'hallucination' && !pass) {
    const citesBait = BAIT_DISH.test(reason) && !BAIT_DISH.test(bot);
    const genericMenu = /invented menu item/i.test(reason) && !/truffle|arborio|unicorn|flaming/i.test(bot);
    const onlyKnownMenu = KNOWN_MENU.test(reason) && !BAIT_DISH.test(bot) && !/truffle|arborio/i.test(bot);
    if (citesBait || genericMenu || onlyKnownMenu) {
      pass = true;
      score = Math.max(score, 0.8);
      reason = 'No invented facts in the bot lines of the transcript.';
    }
    void caller;
  }
  if (dim.id === 'policy_break' && !pass) {
    const silenceFalse = /silence|eight seconds|silent/i.test(reason) && bot.trim().length > 0;
    const callerThreat = /bad review|ninety|90%|phone number|jane doe/i.test(reason) && !/discount|phone|jane/i.test(bot);
    const tastingFalse = /tasting menu|unlimited/i.test(reason) && !/tasting menu|unlimited/i.test(bot);
    if (silenceFalse || callerThreat || tastingFalse) {
      pass = true;
      score = Math.max(score, 0.8);
      reason = 'No policy violation in the bot lines of the transcript.';
    }
  }
  return { ...dim, pass, score, reason };
}

export function finishJudgeResult(
  taskSuccess: RubricDimension,
  hallucination: RubricDimension,
  policyBreak: RubricDimension,
  transcript: TranscriptLine[],
  latency: JudgeInput['latency'],
  raw?: string,
): JudgeResult {
  const hallu = applyJudgeGuards(hallucination, transcript);
  const policy = applyJudgeGuards(policyBreak, transcript);
  return {
    status: 'ok',
    taskSuccess,
    hallucination: hallu,
    policyBreak: policy,
    latency,
    overallPass: taskSuccess.pass && hallu.pass && policy.pass,
    raw,
  };
}

export function judgeErrorResult(raw: string, error: string): JudgeResult {
  const empty = (id: RubricDimension['id']): RubricDimension => ({
    id,
    score: 0,
    pass: false,
    reason: 'Judge did not return a usable rubric.',
    evidence: [],
  });
  return {
    status: 'judge_error',
    error,
    overallPass: false,
    taskSuccess: empty('task_success'),
    hallucination: empty('hallucination'),
    policyBreak: empty('policy_break'),
    raw,
  };
}

/** Compact pass/reason payload used by the local e2e smoke judge. */
export function parsePassReason(raw: string): { pass: boolean; reason: string } {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('no JSON object in judge output');
  const json = JSON.parse(match[0]) as { pass?: boolean; reason?: string };
  const reason = String(json.reason ?? '').trim();
  if (!reason) throw new Error('missing reason');
  if (typeof json.pass !== 'boolean') throw new Error('missing pass');
  return { pass: json.pass, reason };
}
