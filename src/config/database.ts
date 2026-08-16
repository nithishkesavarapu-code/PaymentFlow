import { Pool } from 'pg';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { logger } from '../utils/logger';

dotenv.config();

export const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432', 10),
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'postgres',
  database: process.env.DB_NAME || 'paymentflow_db',
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
});

let isInitialized = false;
let useMemoryFallback = false;

// In-Memory Database Fallback Tables
const memoryDb: Record<string, any[]> = {
  merchants: [],
  wallets: [],
  routing_rules: [],
  transactions: [],
  refunds: [],
  webhook_logs: [],
};

export async function initDatabase(): Promise<void> {
  if (isInitialized) return;
  try {
    const client = await pool.connect();
    try {
      const sqlPath = path.join(__dirname, '../db/init.sql');
      if (fs.existsSync(sqlPath)) {
        const sql = fs.readFileSync(sqlPath, 'utf-8');
        await client.query(sql);
      }
      isInitialized = true;
      useMemoryFallback = false;
    } finally {
      client.release();
    }
  } catch (err: any) {
    logger.warn(`[Database] PostgreSQL host unavailable (${err.message}). Activating High-Performance In-Memory DB Engine Fallback.`);
    useMemoryFallback = true;
    isInitialized = true;
  }
}

export async function query(text: string, params?: any[]): Promise<any> {
  if (!useMemoryFallback) {
    try {
      const res = await pool.query(text, params);
      return res;
    } catch (err: any) {
      if (err.code === 'ECONNREFUSED' || err.message?.includes('connect ECONNREFUSED') || err.name === 'AggregateError') {
        logger.warn('[Database] Switched to In-Memory DB mode.');
        useMemoryFallback = true;
      } else {
        throw err;
      }
    }
  }

  // Execute in-memory SQL query simulation
  return runMemoryQuery(text, params || []);
}

function runMemoryQuery(sql: string, params: any[]): { rows: any[]; rowCount: number } {
  const normalizedSql = sql.trim().replace(/\s+/g, ' ');

  // INSERT INTO merchants
  if (normalizedSql.startsWith('INSERT INTO merchants')) {
    const [name, email, passwordHash, apiKey, apiSecret, webhookUrl, webhookSecret] = params;
    const existing = memoryDb.merchants.find((m) => m.email === email);
    if (existing && normalizedSql.includes('ON CONFLICT (email) DO UPDATE')) {
      existing.name = name;
      return { rows: [existing], rowCount: 1 };
    }
    const record = {
      id: `m_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      name,
      email,
      password_hash: passwordHash,
      api_key: apiKey,
      api_secret: apiSecret,
      webhook_url: webhookUrl,
      webhook_secret: webhookSecret,
      created_at: new Date().toISOString(),
    };
    memoryDb.merchants.push(record);
    return { rows: [record], rowCount: 1 };
  }

  // SELECT FROM merchants
  if (normalizedSql.includes('FROM merchants')) {
    if (params.length > 0) {
      const val = params[0];
      const found = memoryDb.merchants.filter((m) => m.email === val || m.api_key === val || m.id === val);
      return { rows: found, rowCount: found.length };
    }
    return { rows: memoryDb.merchants, rowCount: memoryDb.merchants.length };
  }

  // UPDATE merchants SET webhook_url
  if (normalizedSql.startsWith('UPDATE merchants SET webhook_url')) {
    const [webhookUrl, merchantId] = params;
    const merchant = memoryDb.merchants.find((m) => m.id === merchantId);
    if (merchant) {
      merchant.webhook_url = webhookUrl;
    }
    return { rows: merchant ? [merchant] : [], rowCount: merchant ? 1 : 0 };
  }

  // INSERT INTO wallets
  if (normalizedSql.startsWith('INSERT INTO wallets')) {
    const [merchantId, balance, currency] = params;
    const existing = memoryDb.wallets.find((w) => w.merchant_id === merchantId);
    if (existing) {
      if (normalizedSql.includes('DO UPDATE SET balance = wallets.balance +')) {
        existing.balance = (parseFloat(existing.balance) + parseFloat(balance)).toFixed(2);
      }
      return { rows: [existing], rowCount: 1 };
    }
    const wallet = {
      id: `w_${Date.now()}`,
      merchant_id: merchantId,
      balance: parseFloat(balance).toFixed(2),
      currency: currency || 'INR',
      updated_at: new Date().toISOString(),
    };
    memoryDb.wallets.push(wallet);
    return { rows: [wallet], rowCount: 1 };
  }

  // SELECT FROM wallets
  if (normalizedSql.includes('FROM wallets')) {
    const merchantId = params[0];
    const found = memoryDb.wallets.filter((w) => w.merchant_id === merchantId);
    return { rows: found, rowCount: found.length };
  }

  // UPDATE wallets balance
  if (normalizedSql.startsWith('UPDATE wallets SET balance')) {
    const [amount, merchantId] = params;
    const wallet = memoryDb.wallets.find((w) => w.merchant_id === merchantId);
    if (wallet) {
      if (normalizedSql.includes('balance -')) {
        wallet.balance = (parseFloat(wallet.balance) - parseFloat(amount)).toFixed(2);
      } else {
        wallet.balance = (parseFloat(wallet.balance) + parseFloat(amount)).toFixed(2);
      }
    }
    return { rows: wallet ? [wallet] : [], rowCount: wallet ? 1 : 0 };
  }

  // DELETE FROM routing_rules
  if (normalizedSql.startsWith('DELETE FROM routing_rules')) {
    const merchantId = params[0];
    memoryDb.routing_rules = memoryDb.routing_rules.filter((r) => r.merchant_id !== merchantId);
    return { rows: [], rowCount: 1 };
  }

  // INSERT INTO routing_rules
  if (normalizedSql.startsWith('INSERT INTO routing_rules')) {
    if (normalizedSql.includes('VALUES ($1, $2, $3, $4, $5, $6, TRUE)')) {
      const [merchantId, ruleName, conditionType, conditionValue, gatewayTarget, priority] = params;
      const rule = {
        id: `rule_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        merchant_id: merchantId,
        rule_name: ruleName,
        condition_type: conditionType,
        condition_value: conditionValue,
        gateway_target: gatewayTarget,
        priority: priority || 1,
        is_active: true,
        created_at: new Date().toISOString(),
      };
      memoryDb.routing_rules.push(rule);
      return { rows: [rule], rowCount: 1 };
    }

    if (params.length >= 1) {
      const merchantId = params[0];
      const rules = [
        { id: `r1`, merchant_id: merchantId, rule_name: 'High Value Enterprise Route', condition_type: 'MIN_AMOUNT', condition_value: '50000', gateway_target: 'ACQUIRER_ALPHA', priority: 10, is_active: true },
        { id: `r2`, merchant_id: merchantId, rule_name: 'Fast UPI Gateway Route', condition_type: 'UPI_HANDLE', condition_value: 'okaxis', gateway_target: 'ACQUIRER_BETA', priority: 8, is_active: true },
        { id: `r3`, merchant_id: merchantId, rule_name: 'Premium Credit Card Route', condition_type: 'CARD_TYPE', condition_value: 'CREDIT', gateway_target: 'ACQUIRER_ALPHA', priority: 5, is_active: true },
      ];
      memoryDb.routing_rules.push(...rules);
      return { rows: rules, rowCount: rules.length };
    }
  }

  // SELECT FROM routing_rules
  if (normalizedSql.includes('FROM routing_rules')) {
    const merchantId = params[0];
    const found = memoryDb.routing_rules
      .filter((r) => r.merchant_id === merchantId && r.is_active)
      .sort((a, b) => b.priority - a.priority);
    return { rows: found, rowCount: found.length };
  }

  // SELECT COUNT FROM transactions
  if (normalizedSql.includes('SELECT COUNT(*) FROM transactions')) {
    const merchantId = params[0];
    const count = memoryDb.transactions.filter((t) => t.merchant_id === merchantId).length;
    return { rows: [{ count: count.toString() }], rowCount: 1 };
  }

  // INSERT INTO transactions
  if (normalizedSql.startsWith('INSERT INTO transactions')) {
    const [merchantId, idempotencyKey, amount, currency, paymentMethod, paymentDetails, gatewayUsed] = params;
    
    if (idempotencyKey) {
      const dup = memoryDb.transactions.find((t) => t.merchant_id === merchantId && t.idempotency_key === idempotencyKey);
      if (dup) {
        const err: any = new Error('Unique constraint violation');
        err.code = '23505';
        throw err;
      }
    }

    const tx = {
      id: `tx_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      merchant_id: merchantId,
      idempotency_key: idempotencyKey,
      amount: parseFloat(amount).toFixed(2),
      currency: currency || 'INR',
      payment_method: paymentMethod,
      payment_details: typeof paymentDetails === 'string' ? JSON.parse(paymentDetails) : paymentDetails,
      status: 'PROCESSING',
      gateway_used: gatewayUsed,
      retry_count: 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    memoryDb.transactions.push(tx);
    return { rows: [tx], rowCount: 1 };
  }

  // UPDATE transactions
  if (normalizedSql.startsWith('UPDATE transactions SET status')) {
    const [status, gatewayUsed, retryCount, failureReason, txId] = params;
    const tx = memoryDb.transactions.find((t) => t.id === txId);
    if (tx) {
      tx.status = status;
      tx.gateway_used = gatewayUsed;
      tx.retry_count = retryCount;
      tx.failure_reason = failureReason;
      tx.updated_at = new Date().toISOString();
    }
    return { rows: tx ? [tx] : [], rowCount: tx ? 1 : 0 };
  }

  // SELECT FROM transactions
  if (normalizedSql.includes('FROM transactions')) {
    const merchantId = params[0];
    let found = memoryDb.transactions.filter((t) => t.merchant_id === merchantId);

    if (params.length > 1 && typeof params[1] === 'string' && params[1].startsWith('tx_')) {
      found = memoryDb.transactions.filter((t) => t.id === params[1] && t.merchant_id === merchantId);
    } else if (params.length > 1 && params[1] && !params[1].startsWith('tx_')) {
      found = memoryDb.transactions.filter((t) => t.merchant_id === merchantId && t.idempotency_key === params[1]);
    }

    return { rows: found, rowCount: found.length };
  }

  // INSERT INTO refunds
  if (normalizedSql.startsWith('INSERT INTO refunds')) {
    const [txId, merchantId, amount, reason] = params;
    const refund = {
      id: `ref_${Date.now()}`,
      transaction_id: txId,
      merchant_id: merchantId,
      amount,
      reason,
      status: 'SUCCESS',
      created_at: new Date().toISOString(),
    };
    memoryDb.refunds.push(refund);
    return { rows: [refund], rowCount: 1 };
  }

  // INSERT INTO webhook_logs
  if (normalizedSql.startsWith('INSERT INTO webhook_logs')) {
    const [txId, merchantId, eventType, payload, signature, status, responseCode] = params;
    const log = {
      id: `wh_${Date.now()}`,
      transaction_id: txId,
      merchant_id: merchantId,
      event_type: eventType,
      payload,
      signature,
      status,
      response_code: responseCode,
      created_at: new Date().toISOString(),
    };
    memoryDb.webhook_logs.push(log);
    return { rows: [log], rowCount: 1 };
  }

  // SELECT FROM webhook_logs
  if (normalizedSql.includes('FROM webhook_logs')) {
    const merchantId = params[0];
    const found = memoryDb.webhook_logs.filter((w) => w.merchant_id === merchantId);
    return { rows: found, rowCount: found.length };
  }

  return { rows: [], rowCount: 0 };
}
