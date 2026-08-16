import { Request, Response, NextFunction } from 'express';
import { setLock, cacheGet, cacheSet, cacheDel } from '../config/redis';
import { logger } from '../utils/logger';

const TTL_SECONDS = parseInt(process.env.IDEMPOTENCY_TTL_SECONDS || '86400', 10);

export function idempotencyMiddleware(options: { required?: boolean } = { required: false }) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const keyHeader = req.header('Idempotency-Key') || req.header('x-idempotency-key');
    
    if (!keyHeader) {
      if (options.required) {
        return res.status(400).json({
          success: false,
          error: 'MISSING_IDEMPOTENCY_KEY',
          message: 'Idempotency-Key header is required for this endpoint.',
        });
      }
      return next();
    }

    const merchantId = (req as any).merchant?.id || 'public_merchant';
    const lockKey = `idempotency:lock:${merchantId}:${keyHeader}`;
    const cacheKey = `idempotency:cache:${merchantId}:${keyHeader}`;

    try {
      // Step 1: Check if response is already cached in Redis
      const cachedResponse = await cacheGet(cacheKey);
      if (cachedResponse) {
        logger.info(`[Idempotency] Cache HIT for key: ${keyHeader} (Merchant: ${merchantId})`);
        const parsed = JSON.parse(cachedResponse);
        res.setHeader('X-Cache', 'HIT-IDEMPOTENT');
        res.setHeader('Idempotency-Key', keyHeader);
        return res.status(parsed.status).json(parsed.body);
      }

      // Step 2: Acquire atomic Redis Lock (SET lock:key NX EX 30)
      const lockAcquired = await setLock(lockKey, 'LOCKED', 30);
      if (!lockAcquired) {
        logger.warn(`[Idempotency] Concurrent lock collision for key: ${keyHeader}`);
        return res.status(409).json({
          success: false,
          error: 'CONCURRENT_REQUEST',
          message: 'A payment request with this idempotency key is currently being processed.',
        });
      }

      // Step 3: Intercept res.json to cache response upon completion
      const originalJson = res.json.bind(res);
      res.json = (body: any): Response => {
        // Cache only successful or business-valid responses (status < 500)
        if (res.statusCode < 500) {
          const cacheData = JSON.stringify({
            status: res.statusCode,
            body,
          });
          cacheSet(cacheKey, cacheData, TTL_SECONDS).catch((err) => {
            logger.error(`[Idempotency] Failed to cache response: ${err.message}`);
          });
        }
        
        // Release lock
        cacheDel(lockKey).catch(() => {});

        res.setHeader('Idempotency-Key', keyHeader);
        return originalJson(body);
      };

      next();
    } catch (err: any) {
      logger.error(`[Idempotency] Middleware exception: ${err.message}`);
      await cacheDel(lockKey);
      next(err);
    }
  };
}
