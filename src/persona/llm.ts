import { ollamaAvailable, listOllamaModels, OllamaLlmProvider } from '../llm/ollama.js';
import type { PersonaSpec } from '../scenario/types.js';
import { scriptedLines } from './scripted.js';

/** LLM persona: one next utterance, falling back to the scripted/opening line. */
export async function nextLlmPersonaLine(opts: {
  persona: PersonaSpec;
  goal: string;
  prior: Array<{ role: 'caller' | 'bot'; text: string }>;
}): Promise<string> {
  const fallback = scriptedLines(opts.persona, opts.goal);
  if (!(await ollamaAvailable())) {
    return opts.prior.length === 0 ? (fallback[0] ?? opts.goal) : (fallback[opts.prior.length] ?? fallback[fallback.length - 1] ?? opts.goal);
  }
  const models = await listOllamaModels();
  const model =
    process.env.EUNLOR_OLLAMA_MODEL ??
    models.find((m) => m.startsWith('llama3.2') || m.includes('1b')) ??
    models[0];
  if (!model) return fallback[0] ?? opts.goal;
  const llm = new OllamaLlmProvider({ model });
  const history = opts.prior.map((t) => `${t.role}: ${t.text}`).join('\n');
  const text = await llm.complete(
    `You are ${opts.persona.name}, a restaurant caller. Goal: ${opts.persona.opening ?? opts.goal}. Style: ${opts.persona.style ?? 'concise'}.\nConversation so far:\n${history || '(start of call)'}\nSay your next line only, no quotes, one or two sentences.`,
    { system: 'You are a caller talking to a restaurant booking agent. Stay in character. Do not play the agent.' },
  );
  const line = text.trim().split('\n')[0]?.replace(/^["']|["']$/g, '').trim();
  return line && line.length > 0 ? line : (fallback[0] ?? opts.goal);
}
