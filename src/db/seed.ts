import { initDatabase, query, pool } from '../config/database';
import bcrypt from 'bcryptjs';
import { logger } from '../utils/logger';

export async function seedDatabase() {
  await initDatabase();

  logger.info('[Seed] Seeding database with demo merchant, rules, and initial transactions...');

  const passwordHash = await bcrypt.hash('Password@123', 10);
  const email = 'demo@paymentflow.dev';

  // 1. Insert or get Demo Merchant
  const merchantRes = await query(
    `INSERT INTO merchants (name, email, password_hash, api_key, api_secret, webhook_url, webhook_secret)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`,
    [
      'PaymentFlow Demo Merchant',
      email,
      passwordHash,
      'pf_pub_demo1234567890paymentflow',
      'pf_sec_demo9876543210paymentflow',
      'https://webhook.site/demo',
      'whsec_demo_secret_123',
    ]
  );

  const merchantId = merchantRes.rows[0].id;

  // 2. Provision Wallet
  await query(
    `INSERT INTO wallets (merchant_id, balance, currency)
     VALUES ($1, 250000.00, 'INR')
     ON CONFLICT (merchant_id) DO NOTHING`,
    [merchantId]
  );

  // 3. Clear & Provision Routing Rules
  await query(`DELETE FROM routing_rules WHERE merchant_id = $1`, [merchantId]);

  await query(
    `INSERT INTO routing_rules (merchant_id, rule_name, condition_type, condition_value, gateway_target, priority)
     VALUES 
      ($1, 'High Value Enterprise Route', 'MIN_AMOUNT', '50000', 'ACQUIRER_ALPHA', 10),
      ($1, 'Fast UPI Gateway Route', 'UPI_HANDLE', 'okaxis', 'ACQUIRER_BETA', 8),
      ($1, 'Premium Credit Card Route', 'CARD_TYPE', 'CREDIT', 'ACQUIRER_ALPHA', 5)`,
    [merchantId]
  );

  // 4. Seed Initial Transactions if empty
  const countTx = await query(`SELECT COUNT(*) FROM transactions WHERE merchant_id = $1`, [merchantId]);
  if (parseInt(countTx.rows[0].count, 10) === 0) {
    await query(
      `INSERT INTO transactions (merchant_id, idempotency_key, amount, currency, payment_method, payment_details, status, gateway_used, retry_count)
       VALUES 
        ($1, 'idemp_demo_1', 1499.00, 'INR', 'UPI', '{"vpa":"user@okaxis","vpaHandle":"okaxis"}'::jsonb, 'SUCCESS', 'ACQUIRER_BETA', 0),
        ($1, 'idemp_demo_2', 75000.00, 'INR', 'CARD', '{"maskedNumber":"4111-XXXX-XXXX-1111","cardBrand":"VISA"}'::jsonb, 'SUCCESS', 'ACQUIRER_ALPHA', 0),
        ($1, 'idemp_demo_3', 350.00, 'INR', 'WALLET', '{"walletId":"w_user_99"}'::jsonb, 'SUCCESS', 'ACQUIRER_GAMMA', 0)`,
      [merchantId]
    );
  }

  logger.info(`[Seed] Seed completed successfully! Demo Merchant ID: ${merchantId}`);
}

if (require.main === module) {
  seedDatabase()
    .then(() => pool.end())
    .catch((err) => {
      logger.error(`[Seed] Seed failed: ${err.message}`);
      pool.end();
    });
}
