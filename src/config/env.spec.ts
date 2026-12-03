import { validateEnv } from './env';

describe('validateEnv', () => {
  const minimal = {
    DATABASE_URL: 'postgres://u:p@localhost:5432/db',
    REDIS_URL: 'redis://localhost:6379',
  };

  it('applies defaults', () => {
    const env = validateEnv(minimal);
    expect(env.PORT).toBe(3000);
    expect(env.CLAUDE_MODEL).toBe('claude-opus-5-5');
    expect(env.USE_MOCK_PLATFORMS).toBe(false);
  });

  it('treats empty strings as unset and parses booleans', () => {
    const env = validateEnv({ ...minimal, ANTHROPIC_API_KEY: '', USE_MOCK_PLATFORMS: 'true' });
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.USE_MOCK_PLATFORMS).toBe(true);
  });

  it('fails with a readable message', () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
  });
});
