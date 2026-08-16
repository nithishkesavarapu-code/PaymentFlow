import { logger } from '../utils/logger';

export interface GatewayProcessRequest {
  transactionId: string;
  amount: number;
  currency: string;
  paymentMethod: string;
  paymentDetails: any;
}

export interface GatewayProcessResponse {
  success: boolean;
  softError?: boolean;
  gatewayTransactionId: string;
  reason?: string;
  rawResponse: Record<string, any>;
}

export class SimulatedGatewayService {
  public static async processTransaction(
    gateway: string,
    req: GatewayProcessRequest
  ): Promise<GatewayProcessResponse> {
    const start = Date.now();
    logger.info(`[Gateway:${gateway}] Processing transaction ${req.transactionId} for ${req.amount} ${req.currency}`);

    // Simulate acquirer processing latency (50ms - 150ms)
    await new Promise((res) => setTimeout(res, 50 + Math.random() * 100));

    // Test Failure Scenarios based on details
    if (req.paymentMethod === 'CARD') {
      const cardNumber = req.paymentDetails?.number || req.paymentDetails?.maskedNumber || '';
      const cleanNum = cardNumber.replace(/\D/g, '');

      if (cleanNum.endsWith('0000')) {
        return {
          success: false,
          softError: true, // Soft error triggers Retry Engine!
          gatewayTransactionId: `tx_err_${Date.now()}`,
          reason: `Acquirer ${gateway} connection timeout during authorization.`,
          rawResponse: { gateway, code: 'TIMEOUT', latencyMs: Date.now() - start },
        };
      }

      if (cleanNum.endsWith('9999')) {
        return {
          success: false,
          softError: false, // Hard error
          gatewayTransactionId: `tx_declined_${Date.now()}`,
          reason: `Card declined by issuing bank. Insufficient balance.`,
          rawResponse: { gateway, code: 'INSUFFICIENT_FUNDS', latencyMs: Date.now() - start },
        };
      }
    }

    if (req.paymentMethod === 'UPI') {
      const vpa = req.paymentDetails?.vpa || '';
      if (vpa.toLowerCase().includes('timeout')) {
        return {
          success: false,
          softError: true,
          gatewayTransactionId: `upi_timeout_${Date.now()}`,
          reason: `NPCI UPI Switch Gateway timeout.`,
          rawResponse: { gateway, code: 'NPCI_TIMEOUT', latencyMs: Date.now() - start },
        };
      }
      if (vpa.toLowerCase().includes('fail')) {
        return {
          success: false,
          softError: false,
          gatewayTransactionId: `upi_fail_${Date.now()}`,
          reason: `Incorrect UPI PIN / VPA invalid.`,
          rawResponse: { gateway, code: 'INVALID_PIN', latencyMs: Date.now() - start },
        };
      }
    }

    // Default Success Path
    const gatewayTxId = `${gateway.toLowerCase()}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    
    return {
      success: true,
      gatewayTransactionId: gatewayTxId,
      rawResponse: {
        gateway,
        status: 'CAPTURED',
        acquirerReference: gatewayTxId,
        authCode: `AUTH_${Math.floor(100000 + Math.random() * 900000)}`,
        latencyMs: Date.now() - start,
      },
    };
  }
}
