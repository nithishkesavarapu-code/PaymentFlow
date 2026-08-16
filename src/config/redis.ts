import Redis from 'ioredis';
import dotenv from 'dotenv';

dotenv.config();

const redisHost = process.env.REDIS_HOST || 'localhost';
const redisPort = parseInt(process.env.REDIS_PORT || '6379', 10);
const redisPassword = process.env.REDIS_PASSWORD || undefined;

// In-memory fallback map if Redis server is unavailable
const memoryStore = new Map<string, { value: string; expiresAt: number }>();

export const redisClient = new Redis({
  host: redisHost,
  port: redisPort,
  password: redisPassword,
  lazyConnect: true,
  maxRetriesPerRequest: 1,
  retryStrategy(times) {
    if (times > 3) return null; // stop reconnecting after 3 attempts
    return Math.min(times * 100, 1000);
  },
});

let isRedisConnected = false;

redisClient.on('connect', () => {
  isRedisConnected = true;
});

redisClient.on('error', (err) => {
  isRedisConnected = false;
});

export async function connectRedis(): Promise<boolean> {
  try {
    await redisClient.connect();
    isRedisConnected = true;
    return true;
  } catch (err) {
    isRedisConnected = false;
    return false;
  }
}

/**
 * Atomic Lock mechanism using Redis `SET key val NX EX ttl` with Memory fallback
 */
export async function setLock(key: string, value: string, ttlSeconds: number): Promise<boolean> {
  if (isRedisConnected) {
    try {
      const res = await redisClient.set(key, value, 'EX', ttlSeconds, 'NX');
      return res === 'OK';
    } catch {
      // Fall through to memory store
    }
  }

  // Fallback to Memory Lock
  const now = Date.now();
  const existing = memoryStore.get(key);
  if (existing && existing.expiresAt > now) {
    return false; // Lock taken
  }
  memoryStore.set(key, { value, expiresAt: now + ttlSeconds * 1000 });
  return true;
}

/**
 * Cache string response in Redis or Memory
 */
export async function cacheSet(key: string, value: string, ttlSeconds: number): Promise<void> {
  if (isRedisConnected) {
    try {
      await redisClient.set(key, value, 'EX', ttlSeconds);
      return;
    } catch {
      // Fall through
    }
  }
  memoryStore.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
}

/**
 * Retrieve cached string response
 */
export async function cacheGet(key: string): Promise<string | null> {
  if (isRedisConnected) {
    try {
      return await redisClient.get(key);
    } catch {
      // Fall through
    }
  }
  const item = memoryStore.get(key);
  if (!item) return null;
  if (item.expiresAt < Date.now()) {
    memoryStore.delete(key);
    return null;
  }
  return item.value;
}

/**
 * Delete cache key / release lock
 */
export async function cacheDel(key: string): Promise<void> {
  if (isRedisConnected) {
    try {
      await redisClient.del(key);
    } catch {
      // Fall through
    }
  }
  memoryStore.delete(key);
}
