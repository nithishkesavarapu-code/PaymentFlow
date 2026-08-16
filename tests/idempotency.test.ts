import request from 'supertest';
import app from '../src/app';
import { initDatabase, pool } from '../src/config/database';
import { connectRedis, redisClient } from '../src/config/redis';
import { seedDatabase } from '../src/db/seed';

describe('Redis Idempotency Engine Integration Tests', () => {
  beforeAll(async () => {
    await initDatabase();
    await connectRedis();
    await seedDatabase();
  });

  afterAll(async () => {
    await pool.end();
    try {
      await redisClient.quit();
    } catch {}
  });

  it('should return identical cached response on duplicate Idempotency-Key request', async () => {
    const idempotencyKey = `test_key_idempotent_${Date.now()}`;
    const payload = {
      amount: 1999.0,
      currency: 'INR',
      paymentMethod: 'UPI',
      paymentDetails: {
        vpa: 'idempotent@okaxis',
      },
    };

    // First Call (Fresh Processing)
    const res1 = await request(app)
      .post('/api/v1/payments/charge')
      .set('x-api-key', 'pf_pub_demo1234567890paymentflow')
      .set('Idempotency-Key', idempotencyKey)
      .send(payload);

    expect(res1.status).toBe(200);
    expect(res1.body.success).toBe(true);
    const txId = res1.body.transactionId;
    expect(txId).toBeDefined();

    // Second Call with SAME Idempotency Key (Cache Hit)
    const res2 = await request(app)
      .post('/api/v1/payments/charge')
      .set('x-api-key', 'pf_pub_demo1234567890paymentflow')
      .set('Idempotency-Key', idempotencyKey)
      .send(payload);

    expect(res2.status).toBe(200);
    expect(res2.headers['x-cache']).toBe('HIT-IDEMPOTENT');
    expect(res2.body.transactionId).toBe(txId);
  });
});
