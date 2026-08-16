import { query, pool } from '../config/database';
import { ValidationEngine } from './engine/validation.engine';
import { RoutingEngine } from './engine/routing.engine';
import { RetryEngine } from './engine/retry.engine';
import { SimulatedGatewayService } from './simulatedGateway.service';
import { WebhookService } from './webhook.service';
import { logger } from '../utils/logger';

export interface ChargePaymentInput {
  merchantId: string;
  idempotencyKey?: string;
  amount: number;
  currency?: string;
  paymentMethod: 'UPI' | 'CARD' | 'WALLET';
  paymentDetails: any;
}

export class PaymentService {
  /**
   * Main payment execution workflow
   */
  public static async charge(input: ChargePaymentInput): Promise<any> {
    const { merchantId, idempotencyKey, amount, paymentMethod, paymentDetails } = input;
    const currency = input.currency || 'INR';

    // Step 1: Pre-flight Validation
    const validation = ValidationEngine.validatePaymentRequest(amount, paymentMethod, paymentDetails);
    if (!validation.valid) {
      return {
        success: false,
        status: 'FAILED',
        error: 'VALIDATION_FAILED',
        details: validation.errors,
      };
    }

    // Step 2: Route Engine Evaluation
    const routeResult = await RoutingEngine.selectGateway(merchantId, amount, paymentMethod, validation.maskedDetails);
    const initialGateway = routeResult.gateway;

    logger.info(`[PaymentService] Processing payment ${amount} ${currency} via ${paymentMethod}. Gateway: ${initialGateway} (${routeResult.appliedRule})`);

    // Step 3: Check Wallet Balance if payment method is WALLET
    if (paymentMethod === 'WALLET') {
      const walletRes = await query(`SELECT balance FROM wallets WHERE merchant_id = $1`, [merchantId]);
      if (walletRes.rows.length === 0 || parseFloat(walletRes.rows[0].balance) < amount) {
        return {
          success: false,
          status: 'FAILED',
          error: 'INSUFFICIENT_WALLET_BALANCE',
          message: 'Merchant or user wallet has insufficient funds to complete transaction.',
        };
      }
    }

    // Step 4: Create Initial Transaction Record in DB (Status: PROCESSING)
    let transactionId: string;
    try {
      const txInsert = await query(
        `INSERT INTO transactions 
          (merchant_id, idempotency_key, amount, currency, payment_method, payment_details, status, gateway_used)
         VALUES ($1, $2, $3, $4, $5, $6, 'PROCESSING', $7)
         RETURNING id, created_at`,
        [
          merchantId,
          idempotencyKey || null,
          amount,
          currency,
          paymentMethod,
          JSON.stringify(validation.maskedDetails),
          initialGateway,
        ]
      );
      transactionId = txInsert.rows[0].id;
    } catch (err: any) {
      // Handle Unique Constraint on Idempotency Key at DB level
      if (err.code === '23505') {
        const existingTx = await query(
          `SELECT * FROM transactions WHERE merchant_id = $1 AND idempotency_key = $2`,
          [merchantId, idempotencyKey]
        );
        if (existingTx.rows.length > 0) {
          return {
            success: existingTx.rows[0].status === 'SUCCESS',
            idempotencyReplay: true,
            transaction: existingTx.rows[0],
          };
        }
      }
      throw err;
    }

    // Step 5: Execute Gateway Transaction via Retry Engine
    const retryResult = await RetryEngine.executeWithRetry(
      initialGateway,
      async (targetGateway) => {
        return await SimulatedGatewayService.processTransaction(targetGateway, {
          transactionId,
          amount,
          currency,
          paymentMethod,
          paymentDetails: validation.maskedDetails,
        });
      },
      2 // Max 2 retries on soft failure
    );

    const finalStatus = retryResult.success ? 'SUCCESS' : 'FAILED';
    const finalGateway = retryResult.gatewayUsed;

    // Step 6: Atomic Balance Update if Wallet Payment
    if (retryResult.success && paymentMethod === 'WALLET') {
      await query(
        `UPDATE wallets SET balance = balance - $1, updated_at = CURRENT_TIMESTAMP WHERE merchant_id = $2`,
        [amount, merchantId]
      );
    }

    // Step 7: Update Final Transaction Record in DB
    const updatedTx = await query(
      `UPDATE transactions 
       SET status = $1, gateway_used = $2, retry_count = $3, failure_reason = $4, updated_at = CURRENT_TIMESTAMP 
       WHERE id = $5 
       RETURNING *`,
      [finalStatus, finalGateway, retryResult.retryCount, retryResult.failureReason || null, transactionId]
    );

    const record = updatedTx.rows[0];

    // Step 8: Trigger Async HMAC Webhook Dispatch to Merchant
    WebhookService.dispatchWebhook(
      merchantId,
      transactionId,
      finalStatus === 'SUCCESS' ? 'payment.captured' : 'payment.failed',
      record
    ).catch((err) => {
      logger.error(`[PaymentService] Error dispatching webhook: ${err.message}`);
    });

    return {
      success: retryResult.success,
      status: finalStatus,
      transactionId,
      amount: parseFloat(record.amount),
      currency: record.currency,
      paymentMethod: record.payment_method,
      gatewayUsed: record.gateway_used,
      retryCount: record.retry_count,
      routingRuleApplied: routeResult.appliedRule,
      paymentDetails: validation.maskedDetails,
      failureReason: record.failure_reason,
      createdAt: record.created_at,
    };
  }

  /**
   * Refund Transaction Workflow
   */
  public static async refund(merchantId: string, transactionId: string, amount?: number, reason?: string): Promise<any> {
    const txRes = await query(
      `SELECT * FROM transactions WHERE id = $1 AND merchant_id = $2`,
      [transactionId, merchantId]
    );

    if (txRes.rows.length === 0) {
      return { success: false, error: 'NOT_FOUND', message: 'Transaction not found.' };
    }

    const tx = txRes.rows[0];
    if (tx.status !== 'SUCCESS') {
      return { success: false, error: 'INVALID_STATUS', message: 'Only successful transactions can be refunded.' };
    }

    const refundAmount = amount || parseFloat(tx.amount);

    // Create refund record
    const refundRes = await query(
      `INSERT INTO refunds (transaction_id, merchant_id, amount, reason, status)
       VALUES ($1, $2, $3, $4, 'SUCCESS')
       RETURNING *`,
      [transactionId, merchantId, refundAmount, reason || 'Merchant requested refund']
    );

    // Update transaction status to REFUNDED
    await query(
      `UPDATE transactions SET status = 'REFUNDED', updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [transactionId]
    );

    // If wallet payment, credit back wallet balance
    if (tx.payment_method === 'WALLET') {
      await query(
        `UPDATE wallets SET balance = balance + $1, updated_at = CURRENT_TIMESTAMP WHERE merchant_id = $2`,
        [refundAmount, merchantId]
      );
    }

    // Trigger Webhook
    WebhookService.dispatchWebhook(merchantId, transactionId, 'payment.refunded', {
      ...tx,
      status: 'REFUNDED',
    }).catch(() => {});

    return {
      success: true,
      refundId: refundRes.rows[0].id,
      transactionId,
      amount: refundAmount,
      status: 'REFUNDED',
    };
  }

  /**
   * Get Transaction Status
   */
  public static async getTransaction(merchantId: string, transactionId: string): Promise<any> {
    const txRes = await query(
      `SELECT * FROM transactions WHERE id = $1 AND merchant_id = $2`,
      [transactionId, merchantId]
    );

    if (txRes.rows.length === 0) {
      return null;
    }

    return txRes.rows[0];
  }
}
