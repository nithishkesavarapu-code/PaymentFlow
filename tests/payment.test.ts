import request from 'supertest';
import app from '../src/app';
import { initDatabase, pool } from '../src/config/database';
import { connectRedis, redisClient } from '../src/config/redis';
import { seedDatabase } from '../src/db/seed';

describe('Payment API Endpoints Integration Tests', () => {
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

  it('should return 200 on /health', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('UP');
  });

  it('should process a valid Card payment successfully', async () => {
    const res = await request(app)
      .post('/api/v1/payments/charge')
      .set('x-api-key', 'pf_pub_demo1234567890paymentflow')
      .send({
        amount: 2999.0,
        currency: 'INR',
        paymentMethod: 'CARD',
        paymentDetails: {
          number: '4111111111111111',
          expMonth: '12',
          expYear: '28',
          cvv: '123',
        },
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.status).toBe('SUCCESS');
    expect(res.body.paymentMethod).toBe('CARD');
    expect(res.body.transactionId).toBeDefined();
  });

  it('should process a valid UPI payment successfully', async () => {
    const res = await request(app)
      .post('/api/v1/payments/charge')
      .set('x-api-key', 'pf_pub_demo1234567890paymentflow')
      .send({
        amount: 500.0,
        currency: 'INR',
        paymentMethod: 'UPI',
        paymentDetails: {
          vpa: 'testuser@okaxis',
        },
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.status).toBe('SUCCESS');
    expect(res.body.gatewayUsed).toBe('ACQUIRER_BETA');
  });

  it('should return 422 for failed Luhn card validation', async () => {
    const res = await request(app)
      .post('/api/v1/payments/charge')
      .set('x-api-key', 'pf_pub_demo1234567890paymentflow')
      .send({
        amount: 500.0,
        currency: 'INR',
        paymentMethod: 'CARD',
        paymentDetails: {
          number: '4111111111111112', // Invalid Luhn checksum
          expMonth: '12',
          expYear: '28',
          cvv: '123',
        },
      });

    expect(res.status).toBe(422);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toBe('VALIDATION_FAILED');
  });
});
