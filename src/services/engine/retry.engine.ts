import { logger } from '../../utils/logger';
import { RoutingEngine } from './routing.engine';

export interface RetryAttemptResult {
  success: boolean;
  gatewayUsed: string;
  retryCount: number;
  failureReason?: string;
  gatewayResponse?: any;
}

export class RetryEngine {
  /**
   * Executes a transaction call with automatic retry and failover routing logic.
   */
  public static async executeWithRetry(
    primaryGateway: string,
    executeFn: (gateway: string) => Promise<{ success: boolean; softError?: boolean; reason?: string; response?: any }>,
    maxRetries: number = 2
  ): Promise<RetryAttemptResult> {
    let currentGateway = primaryGateway;
    let attempt = 0;
    let lastReason = '';

    while (attempt <= maxRetries) {
      logger.info(`[RetryEngine] Attempting payment on Gateway [${currentGateway}] (Attempt ${attempt + 1}/${maxRetries + 1})`);
      
      const result = await executeFn(currentGateway);

      if (result.success) {
        return {
          success: true,
          gatewayUsed: currentGateway,
          retryCount: attempt,
          gatewayResponse: result.response,
        };
      }

      lastReason = result.reason || 'Acquirer processing failure';

      // Hard error -> Do not retry, fail immediately (e.g. insufficient funds, invalid PIN)
      if (!result.softError) {
        logger.warn(`[RetryEngine] Hard failure encountered on [${currentGateway}]: ${lastReason}. Aborting retries.`);
        return {
          success: false,
          gatewayUsed: currentGateway,
          retryCount: attempt,
          failureReason: lastReason,
        };
      }

      // Soft error -> Failover to secondary gateway and retry
      attempt++;
      if (attempt <= maxRetries) {
        const nextGateway = RoutingEngine.getFallbackGateway(currentGateway);
        logger.info(`[RetryEngine] Soft failure on [${currentGateway}]. Switching fallback to [${nextGateway}]...`);
        currentGateway = nextGateway;
      }
    }

    return {
      success: false,
      gatewayUsed: currentGateway,
      retryCount: attempt - 1,
      failureReason: `Exhausted retries (${maxRetries}). Last error: ${lastReason}`,
    };
  }
}
