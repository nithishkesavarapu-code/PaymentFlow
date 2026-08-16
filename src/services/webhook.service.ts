import crypto from 'crypto';
import { query } from '../config/database';
import { logger } from '../utils/logger';

export interface WebhookPayload {
  event: 'payment.captured' | 'payment.failed' | 'payment.refunded';
  timestamp: string;
  data: {
    transactionId: string;
    amount: number;
    currency: string;
    status: string;
    paymentMethod: string;
    gatewayUsed?: string;
    failureReason?: string;
  };
}

export class WebhookService {
  /**
   * Generates HMAC-SHA256 signature for merchant payload verification
   */
  public static generateSignature(payload: string, secret: string, timestamp: string): string {
    const signatureBase = `${timestamp}.${payload}`;
    return crypto.createHmac('sha256', secret).update(signatureBase).digest('hex');
  }

  /**
   * Dispatches signed webhook payload to Merchant URL
   */
  public static async dispatchWebhook(
    merchantId: string,
    transactionId: string,
    event: 'payment.captured' | 'payment.failed' | 'payment.refunded',
    transactionData: any
  ): Promise<void> {
    try {
      // Fetch merchant's webhook configuration
      const res = await query(
        `SELECT webhook_url, webhook_secret FROM merchants WHERE id = $1`,
        [merchantId]
      );

      if (res.rows.length === 0) return;
      const merchant = res.rows[0];

      const timestamp = new Date().toISOString();
      const payload: WebhookPayload = {
        event,
        timestamp,
        data: {
          transactionId,
          amount: parseFloat(transactionData.amount),
          currency: transactionData.currency || 'INR',
          status: transactionData.status,
          paymentMethod: transactionData.payment_method,
          gatewayUsed: transactionData.gateway_used,
          failureReason: transactionData.failure_reason,
        },
      };

      const payloadString = JSON.stringify(payload);
      const signature = this.generateSignature(payloadString, merchant.webhook_secret || 'default_secret', timestamp);

      let deliveryStatus = 'DELIVERED';
      let responseCode = 200;

      // If merchant configured a webhook URL, attempt delivery
      if (merchant.webhook_url) {
        try {
          // Dynamic fetch call with 5-second timeout
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 5000);

          const response = await fetch(merchant.webhook_url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-PaymentFlow-Signature': `t=${timestamp},v1=${signature}`,
              'User-Agent': 'PaymentFlow-WebhookDispatcher/1.0',
            },
            body: payloadString,
            signal: controller.signal,
          });
          clearTimeout(timeoutId);
          responseCode = response.status;

          if (!response.ok) {
            deliveryStatus = 'FAILED';
          }
        } catch (err: any) {
          deliveryStatus = 'FAILED';
          responseCode = 504;
          logger.warn(`[WebhookService] Delivery to ${merchant.webhook_url} failed: ${err.message}`);
        }
      }

      // Log webhook attempt into database
      await query(
        `INSERT INTO webhook_logs (transaction_id, merchant_id, event_type, payload, signature, status, response_code)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [transactionId, merchantId, event, payload, signature, deliveryStatus, responseCode]
      );

      logger.info(`[WebhookService] Event ${event} dispatched for transaction ${transactionId}. Status: ${deliveryStatus}`);
    } catch (err: any) {
      logger.error(`[WebhookService] Error in webhook dispatch: ${err.message}`);
    }
  }
}
