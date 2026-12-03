import type Redis from 'ioredis';

/**
 * Minimal in-memory stand-in for the ioredis commands we use
 * (SET with NX/PX/EX, GET, DEL, EVAL of our two Lua scripts).
 */
export class FakeRedis {
  private store = new Map<string, { value: string; expiresAt?: number }>();
  now = Date.now();

  private alive(key: string) {
    const e = this.store.get(key);
    if (e?.expiresAt !== undefined && e.expiresAt <= this.now) {
      this.store.delete(key);
      return undefined;
    }
    return e;
  }

  async set(key: string, value: string, ...args: (string | number)[]): Promise<'OK' | null> {
    let ttl: number | undefined;
    let nx = false;
    for (let i = 0; i < args.length; i++) {
      const a = String(args[i]).toUpperCase();
      if (a === 'NX') nx = true;
      if (a === 'PX') ttl = Number(args[++i]);
      if (a === 'EX') ttl = Number(args[++i]) * 1000;
    }
    if (nx && this.alive(key)) return null;
    this.store.set(key, { value, expiresAt: ttl !== undefined ? this.now + ttl : undefined });
    return 'OK';
  }

  async get(key: string): Promise<string | null> {
    return this.alive(key)?.value ?? null;
  }

  async del(key: string): Promise<number> {
    return this.store.delete(key) ? 1 : 0;
  }

  async eval(
    script: string,
    _numKeys: number,
    key: string,
    token: string,
    ttl?: number,
  ): Promise<number> {
    const e = this.alive(key);
    if (!e || e.value !== token) return 0;
    if (script.includes('pexpire')) {
      e.expiresAt = this.now + Number(ttl);
      return 1;
    }
    this.store.delete(key);
    return 1;
  }

  asRedis(): Redis {
    return this as unknown as Redis;
  }
}
