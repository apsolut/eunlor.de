import { httpOk } from '../local/detect.js';
import type { LlmCompleteOptions, LlmProvider } from './types.js';

export interface OllamaOptions {
  baseUrl?: string;
  model?: string;
}

export function ollamaBaseUrl(opts: OllamaOptions = {}): string {
  const raw = (opts.baseUrl ?? process.env.EUNLOR_OLLAMA_URL ?? process.env.OLLAMA_HOST ?? 'http://127.0.0.1:11434').replace(
    /\/$/,
    '',
  );
  // OLLAMA_HOST is typically host:port without a scheme.
  return /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
}

export async function ollamaAvailable(opts: OllamaOptions = {}): Promise<boolean> {
  return httpOk(`${ollamaBaseUrl(opts)}/api/tags`);
}

export async function listOllamaModels(opts: OllamaOptions = {}): Promise<string[]> {
  const res = await fetch(`${ollamaBaseUrl(opts)}/api/tags`);
  if (!res.ok) throw new Error(`Ollama /api/tags HTTP ${res.status}`);
  const json = (await res.json()) as { models?: Array<{ name?: string }> };
  return (json.models ?? []).map((m) => m.name).filter((n): n is string => Boolean(n));
}

export class OllamaLlmProvider implements LlmProvider {
  readonly name = 'ollama';

  constructor(private readonly opts: OllamaOptions = {}) {}

  async complete(prompt: string, completeOpts: LlmCompleteOptions = {}): Promise<string> {
    const model = completeOpts.model ?? this.opts.model ?? process.env.EUNLOR_OLLAMA_MODEL;
    if (!model) {
      throw new Error('Ollama model is not set (EUNLOR_OLLAMA_MODEL); no pull/download attempted');
    }
    const messages = [];
    if (completeOpts.system) messages.push({ role: 'system', content: completeOpts.system });
    messages.push({ role: 'user', content: prompt });
    const timeoutMs = Number(process.env.EUNLOR_OLLAMA_TIMEOUT_MS ?? 90_000);
    const res = await fetch(`${ollamaBaseUrl(this.opts)}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages,
        stream: false,
        format: completeOpts.format ?? undefined,
        options: {
          num_predict: completeOpts.numPredict ?? 220,
          temperature: completeOpts.temperature ?? 0,
        },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      throw new Error(`Ollama HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    }
    const json = (await res.json()) as { message?: { content?: string } };
    return (json.message?.content ?? '').trim();
  }
}
