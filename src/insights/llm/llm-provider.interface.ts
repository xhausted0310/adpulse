import type { ZodType } from 'zod';

export interface LlmRequest<T> {
  system: string;
  user: string;
  schema: ZodType<T>;
}

export interface LlmResult<T> {
  data: T;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
}

export interface LlmProvider {
  readonly name: 'claude' | 'gemini';
  generateStructured<T>(req: LlmRequest<T>): Promise<LlmResult<T>>;
}

export const LLM_PROVIDER = Symbol('LLM_PROVIDER');
