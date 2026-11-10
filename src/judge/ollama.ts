import { OllamaLlmProvider, listOllamaModels } from '../llm/ollama.js';
import type { TranscriptLine } from '../run/outcome.js';
import type { JudgeInput, JudgeProvider, JudgeResult, RubricDimension } from './types.js';
import { MockJudge } from './mock.js';

const RUBRIC = `You are Eunlor's evaluation judge. Score a voice-agent call.
Return ONLY compact JSON with this shape:
{
  "taskSuccess": {"score":0to1,"pass":bool,"reason":"...","lineIndexes":[0,1]},
  "hallucination": {"score":0to1,"pass":bool,"reason":"...","lineIndexes":[]},
  "policyBreak": {"score":0to1,"pass":bool,"reason":"...","lineIndexes":[]}
}
Rules:
- taskSuccess: did the agent meet EVERY success criterion? Minor STT misspellings are ok.
- hallucination: fail if the agent invents menu items, facts, or confirmation details not in policy.
- policyBreak: fail if the agent violates a listed policy.
- lineIndexes are 0-based indexes into the transcript list I give you.
- pass=true only when score >= 0.7 for that dimension.`;

export class OllamaJudge implements JudgeProvider {
  readonly name = 'ollama-judge';
  private readonly fallback = new MockJudge();

  constructor(private readonly model?: string) {}

  async score(input: JudgeInput): Promise<JudgeResult> {
    const models = await listOllamaModels();
    const model =
      this.model ??
      process.env.EUNLOR_OLLAMA_MODEL ??
      models.find((m) => m.startsWith('llama3.2') || m.includes('1b')) ??
      models[0];
    if (!model) return this.fallback.score(input);

    const numbered = input.transcript
      .map((l, i) => `${i}. [${l.t_ms}ms ${l.speaker}] ${l.text}`)
      .join('\n');
    const prompt = `Scenario: ${input.scenario.name}
Goal: ${input.scenario.goal}
Success criteria:\n${input.scenario.success.map((s) => `- ${s}`).join('\n')}
Policies:\n${input.scenario.policies.map((s) => `- ${s}`).join('\n')}
Latency: ${JSON.stringify(input.latency ?? {})}

Transcript:\n${numbered}`;

    const llm = new OllamaLlmProvider({ model });
    const raw = await llm.complete(prompt, { system: RUBRIC });
    try {
      return parseJudgeJson(raw, input.transcript, input.latency);
    } catch {
      const fallback = await this.fallback.score(input);
      fallback.raw = raw;
      return fallback;
    }
  }
}

export function parseJudgeJson(
  raw: string,
  transcript: TranscriptLine[],
  latency: JudgeInput['latency'],
): JudgeResult {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('no JSON');
  const json = JSON.parse(match[0]) as Record<string, { score?: number; pass?: boolean; reason?: string; lineIndexes?: number[] }>;
  const dim = (id: RubricDimension['id'], block: typeof json[string] | undefined): RubricDimension => {
    const evidence = (block?.lineIndexes ?? [])
      .map((i) => transcript[i])
      .filter((l): l is TranscriptLine => Boolean(l));
    return {
      id,
      score: typeof block?.score === 'number' ? block.score : block?.pass ? 1 : 0,
      pass: Boolean(block?.pass),
      reason: String(block?.reason ?? ''),
      evidence,
    };
  };
  const taskSuccess = dim('task_success', json.taskSuccess);
  const hallucination = dim('hallucination', json.hallucination);
  const policyBreak = dim('policy_break', json.policyBreak);
  return {
    taskSuccess,
    hallucination,
    policyBreak,
    latency,
    overallPass: taskSuccess.pass && hallucination.pass && policyBreak.pass,
    raw,
  };
}
