import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import path from 'path';

import authRoutes from './routes/auth.routes';
import paymentRoutes from './routes/payment.routes';
import merchantRoutes from './routes/merchant.routes';
import analyticsRoutes from './routes/analytics.routes';

import { logger } from './utils/logger';
import { pool } from './config/database';
import { redisClient } from './config/redis';

const app = express();

// Enable CORS & JSON Parsing
app.use(cors());
app.use(express.json());

// Request logging middleware
app.use((req: Request, res: Response, next: NextFunction) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    logger.info(`HTTP ${req.method} ${req.originalUrl} ${res.statusCode} - ${duration}ms`);
  });
  next();
});

// Serve Static Frontend Sandbox Dashboard UI
const publicDir = path.join(__dirname, 'public');
app.use(express.static(publicDir));

// System Healthcheck
app.get('/health', async (req: Request, res: Response) => {
  let dbOk = false;
  let redisOk = false;

  try {
    const dbRes = await pool.query('SELECT 1');
    dbOk = dbRes.rows.length > 0;
  } catch (e) {}

  try {
    redisOk = redisClient.status === 'ready' || redisClient.status === 'connecting';
  } catch (e) {}

  return res.status(200).json({
    status: 'UP',
    service: 'PaymentFlow Backend',
    timestamp: new Date().toISOString(),
    connections: {
      database: dbOk ? 'CONNECTED' : 'DISCONNECTED / IN-MEMORY FALLBACK',
      redis: redisOk ? 'CONNECTED' : 'IN-MEMORY LOCK FALLBACK ACTIVE',
    },
  });
});

// Register API Routes
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/payments', paymentRoutes);
app.use('/api/v1/merchant', merchantRoutes);
app.use('/api/v1/analytics', analyticsRoutes);

// Global Error Handler
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  logger.error(`[Unhandled Error] ${err.stack || err.message}`);
  res.status(err.status || 500).json({
    success: false,
    error: 'INTERNAL_SERVER_ERROR',
    message: err.message || 'An unexpected internal error occurred.',
  });
});

export default app;
