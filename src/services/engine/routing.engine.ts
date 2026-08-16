import { query } from '../../config/database';
import { logger } from '../../utils/logger';

export interface RoutingRule {
  id?: string;
  merchant_id: string;
  rule_name: string;
  condition_type: 'MIN_AMOUNT' | 'MAX_AMOUNT' | 'CARD_TYPE' | 'UPI_HANDLE' | 'DEFAULT';
  condition_value: string;
  gateway_target: 'ACQUIRER_ALPHA' | 'ACQUIRER_BETA' | 'ACQUIRER_GAMMA';
  priority: number;
  is_active: boolean;
}

export class RoutingEngine {
  /**
   * Evaluates routing rules for a merchant transaction and returns the selected Acquirer Gateway.
   */
  public static async selectGateway(
    merchantId: string,
    amount: number,
    paymentMethod: string,
    details: any
  ): Promise<{ gateway: string; appliedRule: string }> {
    try {
      // Query active rules ordered by priority descending
      const res = await query(
        `SELECT * FROM routing_rules 
         WHERE merchant_id = $1 AND is_active = TRUE 
         ORDER BY priority DESC, created_at ASC`,
        [merchantId]
      );

      const rules: RoutingRule[] = res.rows;

      for (const rule of rules) {
        if (this.evaluateRule(rule, amount, paymentMethod, details)) {
          logger.info(`[RoutingEngine] Rule matched: "${rule.rule_name}" -> Gateway: ${rule.gateway_target}`);
          return {
            gateway: rule.gateway_target,
            appliedRule: `Rule: ${rule.rule_name}`,
          };
        }
      }
    } catch (err: any) {
      logger.warn(`[RoutingEngine] Could not query database for rules: ${err.message}. Using Default Smart Routing.`);
    }

    // Default Smart Routing Rules
    if (amount >= 50000) {
      return { gateway: 'ACQUIRER_ALPHA', appliedRule: 'Default High-Value Enterprise Route' };
    }
    if (paymentMethod === 'UPI') {
      return { gateway: 'ACQUIRER_BETA', appliedRule: 'Default High-Velocity UPI Route' };
    }
    if (paymentMethod === 'CARD') {
      return { gateway: 'ACQUIRER_ALPHA', appliedRule: 'Default Premium Card Route' };
    }

    return { gateway: 'ACQUIRER_GAMMA', appliedRule: 'Default Wallet Settlement Route' };
  }

  private static evaluateRule(
    rule: RoutingRule,
    amount: number,
    paymentMethod: string,
    details: any
  ): boolean {
    switch (rule.condition_type) {
      case 'MIN_AMOUNT':
        return amount >= parseFloat(rule.condition_value);
      case 'MAX_AMOUNT':
        return amount <= parseFloat(rule.condition_value);
      case 'CARD_TYPE':
        return paymentMethod === 'CARD' && details?.cardBrand?.toUpperCase() === rule.condition_value.toUpperCase();
      case 'UPI_HANDLE':
        return paymentMethod === 'UPI' && details?.vpaHandle?.toLowerCase() === rule.condition_value.toLowerCase();
      case 'DEFAULT':
        return true;
      default:
        return false;
    }
  }

  /**
   * Helper to fetch available fallback gateways when primary fails
   */
  public static getFallbackGateway(failedGateway: string): string {
    const gateways = ['ACQUIRER_ALPHA', 'ACQUIRER_BETA', 'ACQUIRER_GAMMA'];
    const remaining = gateways.filter((g) => g !== failedGateway);
    return remaining[0] || 'ACQUIRER_ALPHA';
  }
}
