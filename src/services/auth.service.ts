import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { query } from '../config/database';
import { logger } from '../utils/logger';

const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_jwt_payment_flow_key_2026';

export interface MerchantUser {
  id: string;
  name: string;
  email: string;
  apiKey: string;
  apiSecret: string;
  webhookUrl?: string;
  webhookSecret: string;
}

export class AuthService {
  /**
   * Registers a new Merchant and provisions default API keys and Wallet balance
   */
  public static async register(name: string, email: string, password: string, webhookUrl?: string): Promise<any> {
    const existing = await query(`SELECT id FROM merchants WHERE email = $1`, [email.toLowerCase().trim()]);
    if (existing.rows.length > 0) {
      throw new Error('Merchant with this email already exists.');
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const apiKey = `pf_pub_${crypto.randomBytes(16).toString('hex')}`;
    const apiSecret = `pf_sec_${crypto.randomBytes(24).toString('hex')}`;
    const webhookSecret = `whsec_${crypto.randomBytes(20).toString('hex')}`;

    const res = await query(
      `INSERT INTO merchants (name, email, password_hash, api_key, api_secret, webhook_url, webhook_secret)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, name, email, api_key, api_secret, webhook_url, webhook_secret, created_at`,
      [name, email.toLowerCase().trim(), passwordHash, apiKey, apiSecret, webhookUrl || null, webhookSecret]
    );

    const merchant = res.rows[0];

    // Create Initial Merchant Wallet with 100,000 INR starting balance
    await query(
      `INSERT INTO wallets (merchant_id, balance, currency) VALUES ($1, 100000.00, 'INR') ON CONFLICT DO NOTHING`,
      [merchant.id]
    );

    const token = jwt.sign({ id: merchant.id, email: merchant.email, name: merchant.name }, JWT_SECRET, {
      expiresIn: '7d',
    });

    logger.info(`[AuthService] Registered new merchant: ${merchant.email} (${merchant.id})`);

    return {
      token,
      merchant: {
        id: merchant.id,
        name: merchant.name,
        email: merchant.email,
        apiKey: merchant.api_key,
        apiSecret: merchant.api_secret,
        webhookUrl: merchant.webhook_url,
        webhookSecret: merchant.webhook_secret,
      },
    };
  }

  /**
   * Logs in an existing Merchant
   */
  public static async login(email: string, password: string): Promise<any> {
    const res = await query(`SELECT * FROM merchants WHERE email = $1`, [email.toLowerCase().trim()]);
    if (res.rows.length === 0) {
      throw new Error('Invalid email or password.');
    }

    const merchant = res.rows[0];
    const isMatch = await bcrypt.compare(password, merchant.password_hash);
    if (!isMatch) {
      throw new Error('Invalid email or password.');
    }

    const token = jwt.sign({ id: merchant.id, email: merchant.email, name: merchant.name }, JWT_SECRET, {
      expiresIn: '7d',
    });

    return {
      token,
      merchant: {
        id: merchant.id,
        name: merchant.name,
        email: merchant.email,
        apiKey: merchant.api_key,
        apiSecret: merchant.api_secret,
        webhookUrl: merchant.webhook_url,
        webhookSecret: merchant.webhook_secret,
      },
    };
  }

  /**
   * Verifies JWT token
   */
  public static verifyToken(token: string): any {
    return jwt.verify(token, JWT_SECRET);
  }
}
