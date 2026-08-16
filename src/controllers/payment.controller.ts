import { Response } from 'express';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { PaymentService } from '../services/payment.service';
import { query } from '../config/database';

export class PaymentController {
  public static async charge(req: AuthenticatedRequest, res: Response) {
    try {
      const merchantId = req.merchant!.id;
      const idempotencyKey = (req.header('Idempotency-Key') || req.header('x-idempotency-key')) || undefined;
      const { amount, currency, paymentMethod, paymentDetails } = req.body;

      if (!amount || !paymentMethod || !paymentDetails) {
        return res.status(400).json({
          success: false,
          error: 'BAD_REQUEST',
          message: 'amount, paymentMethod, and paymentDetails are required.',
        });
      }

      const result = await PaymentService.charge({
        merchantId,
        idempotencyKey,
        amount: parseFloat(amount),
        currency: currency || 'INR',
        paymentMethod,
        paymentDetails,
      });

      if (!result.success && result.error === 'VALIDATION_FAILED') {
        return res.status(422).json({ success: false, ...result });
      }

      const statusCode = result.success ? 200 : 400;
      return res.status(statusCode).json(result);
    } catch (err: any) {
      return res.status(500).json({ success: false, error: 'SERVER_ERROR', message: err.message });
    }
  }

  public static async getTransaction(req: AuthenticatedRequest, res: Response) {
    try {
      const merchantId = req.merchant!.id;
      const { id } = req.params;

      const tx = await PaymentService.getTransaction(merchantId, id);
      if (!tx) {
        return res.status(404).json({ success: false, error: 'NOT_FOUND', message: 'Transaction not found.' });
      }

      return res.status(200).json({ success: true, transaction: tx });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: 'SERVER_ERROR', message: err.message });
    }
  }

  public static async refund(req: AuthenticatedRequest, res: Response) {
    try {
      const merchantId = req.merchant!.id;
      const { id } = req.params;
      const { amount, reason } = req.body;

      const result = await PaymentService.refund(merchantId, id, amount ? parseFloat(amount) : undefined, reason);
      const statusCode = result.success ? 200 : 400;
      return res.status(statusCode).json(result);
    } catch (err: any) {
      return res.status(500).json({ success: false, error: 'SERVER_ERROR', message: err.message });
    }
  }

  public static async listTransactions(req: AuthenticatedRequest, res: Response) {
    try {
      const merchantId = req.merchant!.id;
      const status = req.query.status as string;
      const paymentMethod = req.query.paymentMethod as string;
      const limit = parseInt((req.query.limit as string) || '50', 10);
      const offset = parseInt((req.query.offset as string) || '0', 10);

      let sql = `SELECT * FROM transactions WHERE merchant_id = $1`;
      const params: any[] = [merchantId];

      if (status) {
        params.push(status.toUpperCase());
        sql += ` AND status = $${params.length}`;
      }

      if (paymentMethod) {
        params.push(paymentMethod.toUpperCase());
        sql += ` AND payment_method = $${params.length}`;
      }

      sql += ` ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
      params.push(limit, offset);

      const txRes = await query(sql, params);
      const countRes = await query(`SELECT COUNT(*) FROM transactions WHERE merchant_id = $1`, [merchantId]);

      return res.status(200).json({
        success: true,
        transactions: txRes.rows,
        total: parseInt(countRes.rows[0].count, 10),
        limit,
        offset,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: 'SERVER_ERROR', message: err.message });
    }
  }
}
