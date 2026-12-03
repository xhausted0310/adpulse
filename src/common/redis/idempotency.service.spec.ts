import { FakeRedis } from '../../test-utils/fake-redis';
import { IdempotencyConflictError, IdempotencyService } from './idempotency.service';

describe('IdempotencyService', () => {
  let svc: IdempotencyService;

  beforeEach(() => {
    svc = new IdempotencyService(new FakeRedis().asRedis());
  });

  it('runs once and replays the cached result', async () => {
    const fn = jest.fn().mockResolvedValue({ id: 1 });
    expect(await svc.run('k', 60, fn)).toEqual({ result: { id: 1 }, replayed: false });
    expect(await svc.run('k', 60, fn)).toEqual({ result: { id: 1 }, replayed: true });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('rejects a concurrent duplicate', async () => {
    let release!: () => void;
    const slow = svc.run('k', 60, () => new Promise<void>((r) => (release = r)));
    await expect(svc.run('k', 60, async () => undefined)).rejects.toBeInstanceOf(
      IdempotencyConflictError,
    );
    release();
    await slow;
  });

  it('frees the key when the operation fails so it can be retried', async () => {
    await expect(svc.run('k', 60, async () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    await expect(svc.run('k', 60, async () => 'second')).resolves.toEqual({
      result: 'second',
      replayed: false,
    });
  });
});
