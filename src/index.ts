import app from './app';
import { initDatabase } from './config/database';
import { connectRedis } from './config/redis';
import { seedDatabase } from './db/seed';
import { logger } from './utils/logger';

const PORT = parseInt(process.env.PORT || '5000', 10);

async function startServer() {
  try {
    logger.info('[Startup] Initializing PaymentFlow Payment Gateway Engine...');

    // 1. Initialize PostgreSQL Database Schema
    await initDatabase();

    // 2. Connect Redis Cache & Idempotency Store
    const redisConnected = await connectRedis();
    if (redisConnected) {
      logger.info('[Startup] Redis cache and idempotency lock store connected.');
    } else {
      logger.warn('[Startup] Redis offline. Operating with high-performance In-Memory lock store fallback.');
    }

    // 3. Seed Demo Merchant & Default Rules
    await seedDatabase();

    // 4. Start HTTP Express Server
    app.listen(PORT, () => {
      logger.info(`=======================================================`);
      logger.info(`  🚀 PaymentFlow Gateway running on port ${PORT}`);
      logger.info(`  🌐 Developer Sandbox Dashboard: http://localhost:${PORT}`);
      logger.info(`  ⚡ Healthcheck Endpoint: http://localhost:${PORT}/health`);
      logger.info(`=======================================================`);
    });
  } catch (err: any) {
    logger.error(`[Startup Failure] Could not start PaymentFlow server: ${err.message}`);
    process.exit(1);
  }
}

startServer();
