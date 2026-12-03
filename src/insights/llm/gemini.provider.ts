import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { TransientError } from '../../common/errors/errors';
import type { LlmProvider, LlmRequest, LlmResult } from './llm-provider.interface';

/** Gemini structured output via `responseJsonSchema`, re-validated with Zod. */
export class GeminiProvider implements LlmProvider {
  readonly name = 'gemini' as const;

  constructor(
    private readonly client: GoogleGenAI,
    private readonly model: string,
  ) {}

  async generateStructured<T>(req: LlmRequest<T>): Promise<LlmResult<T>> {
    const res = await this.client.models.generateContent({
      model: this.model,
      contents: req.user,
      config: {
        systemInstruction: req.system,
        responseMimeType: 'application/json',
        responseJsonSchema: z.toJSONSchema(req.schema),
      },
    });

    let json: unknown;
    try {
      json = JSON.parse(res.text ?? '');
    } catch {
      throw new TransientError('Gemini returned non-JSON output', 'gemini');
    }
    const parsed = req.schema.safeParse(json);
    if (!parsed.success)
      throw new TransientError(
        `Gemini output failed validation: ${parsed.error.message}`,
        'gemini',
      );

    return {
      data: parsed.data,
      provider: this.name,
      model: this.model,
      inputTokens: res.usageMetadata?.promptTokenCount ?? 0,
      outputTokens: res.usageMetadata?.candidatesTokenCount ?? 0,
    };
  }
}
