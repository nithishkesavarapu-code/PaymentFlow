import { Response } from 'express';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { query } from '../config/database';

export class MerchantController {
  // Get Wallet Balance
  public static async getWallet(req: AuthenticatedRequest, res: Response) {
    try {
      const merchantId = req.merchant!.id;
      const walletRes = await query(`SELECT * FROM wallets WHERE merchant_id = $1`, [merchantId]);
      
      if (walletRes.rows.length === 0) {
        return res.status(200).json({ success: true, wallet: { balance: 0, currency: 'INR' } });
      }

      return res.status(200).json({ success: true, wallet: walletRes.rows[0] });
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  // Top Up Wallet
  public static async topupWallet(req: AuthenticatedRequest, res: Response) {
    try {
      const merchantId = req.merchant!.id;
      const { amount } = req.body;

      if (!amount || isNaN(amount) || amount <= 0) {
        return res.status(400).json({ success: false, message: 'Valid positive amount is required.' });
      }

      const walletRes = await query(
        `INSERT INTO wallets (merchant_id, balance, currency)
         VALUES ($1, $2, 'INR')
         ON CONFLICT (merchant_id) DO UPDATE SET balance = wallets.balance + $2, updated_at = CURRENT_TIMESTAMP
         RETURNING *`,
        [merchantId, parseFloat(amount)]
      );

      return res.status(200).json({ success: true, wallet: walletRes.rows[0] });
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  // Get Routing Rules
  public static async getRoutingRules(req: AuthenticatedRequest, res: Response) {
    try {
      const merchantId = req.merchant!.id;
      const rulesRes = await query(
        `SELECT * FROM routing_rules WHERE merchant_id = $1 ORDER BY priority DESC, created_at ASC`,
        [merchantId]
      );
      return res.status(200).json({ success: true, rules: rulesRes.rows });
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  // Create Routing Rule
  public static async createRoutingRule(req: AuthenticatedRequest, res: Response) {
    try {
      const merchantId = req.merchant!.id;
      const { ruleName, conditionType, conditionValue, gatewayTarget, priority } = req.body;

      if (!ruleName || !conditionType || !conditionValue || !gatewayTarget) {
        return res.status(400).json({
          success: false,
          message: 'ruleName, conditionType, conditionValue, and gatewayTarget are required.',
        });
      }

      const resRule = await query(
        `INSERT INTO routing_rules (merchant_id, rule_name, condition_type, condition_value, gateway_target, priority, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)
         RETURNING *`,
        [merchantId, ruleName, conditionType, conditionValue, gatewayTarget, priority || 1]
      );

      return res.status(201).json({ success: true, rule: resRule.rows[0] });
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  // Delete Routing Rule
  public static async deleteRoutingRule(req: AuthenticatedRequest, res: Response) {
    try {
      const merchantId = req.merchant!.id;
      const { id } = req.params;

      await query(`DELETE FROM routing_rules WHERE id = $1 AND merchant_id = $2`, [id, merchantId]);
      return res.status(200).json({ success: true, message: 'Routing rule deleted successfully.' });
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  // Update Webhook URL
  public static async updateWebhookUrl(req: AuthenticatedRequest, res: Response) {
    try {
      const merchantId = req.merchant!.id;
      const { webhookUrl } = req.body;

      const resMerchant = await query(
        `UPDATE merchants SET webhook_url = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING id, webhook_url, webhook_secret`,
        [webhookUrl || null, merchantId]
      );

      return res.status(200).json({ success: true, merchant: resMerchant.rows[0] });
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  // Get Webhook Delivery Logs
  public static async getWebhookLogs(req: AuthenticatedRequest, res: Response) {
    try {
      const merchantId = req.merchant!.id;
      const logsRes = await query(
        `SELECT * FROM webhook_logs WHERE merchant_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [merchantId]
      );
      return res.status(200).json({ success: true, logs: logsRes.rows });
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
}
