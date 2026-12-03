import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { PermanentError, RateLimitError, TransientError } from '../../common/errors/errors';
import type { LlmProvider, LlmRequest, LlmResult } from './llm-provider.interface';

/**
 * Claude with structured outputs: the SDK sends the Zod schema as JSON Schema
 * via `output_config.format` and parses/validates the reply into `parsed_output`.
 * Server-side refusal fallbacks are enabled so a policy decline is retried on a
 * fallback model inside the same call.
 */
export class ClaudeProvider implements LlmProvider {
  readonly name = 'claude' as const;

  constructor(
    private readonly client: Anthropic,
    private readonly model: string,
  ) {}

  async generateStructured<T>(req: LlmRequest<T>): Promise<LlmResult<T>> {
    let response;
    try {
      response = await this.client.beta.messages.parse({
        model: this.model,
        max_tokens: 16000,
        thinking: { type: 'adaptive' },
        system: req.system,
        messages: [{ role: 'user', content: req.user }],
        output_config: { effort: 'medium', format: betaZodOutputFormat(req.schema) },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      });
    } catch (err) {
      throw mapAnthropicError(err);
    }

    if (response.stop_reason === 'refusal') {
      throw new PermanentError(
        `Claude declined the request (${response.stop_details?.category ?? 'unknown'})`,
        'claude',
      );
    }
    if (response.stop_reason === 'max_tokens') {
      throw new TransientError('Claude output was truncated (max_tokens)', 'claude');
    }
    if (response.parsed_output === null) {
      throw new TransientError('Claude returned output that did not match the schema', 'claude');
    }

    return {
      data: response.parsed_output,
      provider: this.name,
      model: response.model,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
    };
  }
}

function mapAnthropicError(err: unknown): Error {
  if (err instanceof Anthropic.RateLimitError) {
    const retryAfter = Number(err.headers?.get('retry-after') ?? 30);
    return new RateLimitError(err.message, 'claude', retryAfter * 1000);
  }
  if (
    err instanceof Anthropic.BadRequestError ||
    err instanceof Anthropic.AuthenticationError ||
    err instanceof Anthropic.PermissionDeniedError
  ) {
    return new PermanentError(err.message, 'claude', err.status);
  }
  if (err instanceof Anthropic.APIError)
    return new TransientError(err.message, 'claude', err.status);
  return err instanceof Error ? err : new Error(String(err));
}
