import { parseRetryAfter } from './retry-after';

describe('parseRetryAfter', () => {
  it('parses delta seconds', () => expect(parseRetryAfter('2')).toBe(2000));
  it('parses HTTP dates', () => {
    const now = Date.parse('2026-01-01T00:00:00Z');
    expect(parseRetryAfter('Thu, 01 Jan 2026 00:00:05 GMT', now)).toBe(5000);
  });
  it('returns undefined for garbage or missing', () => {
    expect(parseRetryAfter('soon')).toBeUndefined();
    expect(parseRetryAfter(null)).toBeUndefined();
  });
});
