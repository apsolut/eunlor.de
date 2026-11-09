export interface LlmCompleteOptions {
  model?: string;
  system?: string;
}

/** Local or hosted LLM used as a judge or persona brain. */
export interface LlmProvider {
  readonly name: string;
  complete(prompt: string, opts?: LlmCompleteOptions): Promise<string>;
}
