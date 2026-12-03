import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { PermanentError, TransientError } from '../../common/errors/errors';
import { ClaudeProvider } from './claude.provider';

const schema = z.object({ answer: z.string() });

function clientReturning(response: Record<string, unknown>) {
  const parse = jest.fn().mockResolvedValue(response);
  return { client: { beta: { messages: { parse } } } as unknown as Anthropic, parse };
}

describe('ClaudeProvider', () => {
  it('returns the parsed structured output with token usage', async () => {
    const { client, parse } = clientReturning({
      stop_reason: 'end_turn',
      parsed_output: { answer: '42' },
      model: 'claude-opus-5-5',
      usage: { input_tokens: 100, output_tokens: 20 },
    });
    const res = await new ClaudeProvider(client, 'claude-opus-5-5').generateStructured({
      system: 's',
      user: 'u',
      schema,
    });

    expect(res).toEqual({
      data: { answer: '42' },
      provider: 'claude',
      model: 'claude-opus-5-5',
      inputTokens: 100,
      outputTokens: 20,
    });
    const params = parse.mock.calls[0][0];
    expect(params.model).toBe('claude-opus-5-5');
    expect(params.output_config.format).toBeDefined();
    expect(params.fallbacks).toBe('default');
  });

  it('turns a refusal into a permanent (non-retryable) error', async () => {
    const { client } = clientReturning({
      stop_reason: 'refusal',
      stop_details: { category: 'cyber' },
      parsed_output: null,
      usage: {},
    });
    await expect(
      new ClaudeProvider(client, 'm').generateStructured({ system: 's', user: 'u', schema }),
    ).rejects.toBeInstanceOf(PermanentError);
  });

  it('treats unparsable output as transient', async () => {
    const { client } = clientReturning({ stop_reason: 'end_turn', parsed_output: null, usage: {} });
    await expect(
      new ClaudeProvider(client, 'm').generateStructured({ system: 's', user: 'u', schema }),
    ).rejects.toBeInstanceOf(TransientError);
  });
});
