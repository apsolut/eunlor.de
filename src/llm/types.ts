export interface LlmCompleteOptions {
  model?: string;
  system?: string;
  /** Ollama `format`: "json" or a JSON Schema object. */
  format?: 'json' | Record<string, unknown>;
  temperature?: number;
  numPredict?: number;
}

/** Local or hosted LLM used as a judge or persona brain. */
export interface LlmProvider {
  readonly name: string;
  complete(prompt: string, opts?: LlmCompleteOptions): Promise<string>;
}
