import { Redis } from "@upstash/redis";

export const LEADERBOARD_CACHE_KEY = "leaderboard:top";
export const LEADERBOARD_HITS_KEY = "cache:leaderboard:hits";
export const LEADERBOARD_MISSES_KEY = "cache:leaderboard:misses";
export const ACTIVE_PUZZLES_CACHE_KEY = "puzzles:active";

export interface CacheClient {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  incr(key: string): Promise<number>;
  getNumber(key: string): Promise<number>;
  incrWithWindow(key: string, windowSeconds: number): Promise<number>;
  ping(): Promise<void>;
}

export class UpstashCacheClient implements CacheClient {
  private readonly redis: Redis;

  constructor(url: string, token: string) {
    this.redis = new Redis({ url, token });
  }

  async get<T>(key: string): Promise<T | null> {
    const value = await this.redis.get<T>(key);
    return value ?? null;
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    await this.redis.set(key, value, { ex: ttlSeconds });
  }

  async del(key: string): Promise<void> {
    await this.redis.del(key);
  }

  async incr(key: string): Promise<number> {
    return this.redis.incr(key);
  }

  async getNumber(key: string): Promise<number> {
    const raw = await this.redis.get<number | string>(key);
    const parsed = Number(raw ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  async incrWithWindow(key: string, windowSeconds: number): Promise<number> {
    const [count] = await this.redis
      .multi()
      .incr(key)
      .expire(key, windowSeconds, "NX")
      .exec<[number, number]>();
    return count;
  }

  async ping(): Promise<void> {
    await this.redis.ping();
  }
}

export class InMemoryCacheClient implements CacheClient {
  private readonly store = new Map<string, { value: unknown; expiresAt: number | null }>();
  private readonly counters = new Map<string, number>();
  private readonly windows = new Map<string, { count: number; expiresAt: number }>();

  async get<T>(key: string): Promise<T | null> {
    const entry = this.store.get(key);
    if (!entry) {
      return null;
    }
    if (entry.expiresAt !== null && Date.now() >= entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value as T;
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlSeconds * 1000
    });
  }

  async del(key: string): Promise<void> {
    this.store.delete(key);
  }

  async incr(key: string): Promise<number> {
    const next = (this.counters.get(key) ?? 0) + 1;
    this.counters.set(key, next);
    return next;
  }

  async getNumber(key: string): Promise<number> {
    return this.counters.get(key) ?? 0;
  }

  async incrWithWindow(key: string, windowSeconds: number): Promise<number> {
    const now = Date.now();
    const existing = this.windows.get(key);
    if (!existing || now >= existing.expiresAt) {
      this.windows.set(key, { count: 1, expiresAt: now + windowSeconds * 1000 });
      return 1;
    }
    existing.count += 1;
    return existing.count;
  }

  async ping(): Promise<void> {
    // In-memory cache is always ready
  }
}

export function createCacheClient(url: string, token: string): CacheClient {
  if (url && token) {
    return new UpstashCacheClient(url, token);
  }
  return new InMemoryCacheClient();
}
