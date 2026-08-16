import { validateLuhn, detectCardBrand, ValidationEngine } from '../src/services/engine/validation.engine';
import { RoutingEngine } from '../src/services/engine/routing.engine';
import { RetryEngine } from '../src/services/engine/retry.engine';

describe('Rule-Based Payment Engine Unit Tests', () => {
  describe('Luhn Validation & Card Brand Detection', () => {
    it('should validate valid card numbers via Luhn Algorithm', () => {
      expect(validateLuhn('4111111111111111')).toBe(true);
      expect(validateLuhn('49927398716')).toBe(true);
      expect(validateLuhn('4111111111111112')).toBe(false); // Bad checksum
      expect(validateLuhn('1234')).toBe(false); // Too short
    });

    it('should correctly detect card brands', () => {
      expect(detectCardBrand('4111111111111111')).toBe('VISA');
      expect(detectCardBrand('5105105105105100')).toBe('MASTERCARD');
      expect(detectCardBrand('378282246310005')).toBe('AMEX');
      expect(detectCardBrand('6071234567890123')).toBe('RUPAY');
    });
  });

  describe('Validation Engine', () => {
    it('should validate UPI VPAs correctly', () => {
      const validUpi = ValidationEngine.validatePaymentRequest(500, 'UPI', { vpa: 'merchant@okaxis' });
      expect(validUpi.valid).toBe(true);
      expect(validUpi.maskedDetails?.vpaHandle).toBe('okaxis');

      const invalidUpi = ValidationEngine.validatePaymentRequest(500, 'UPI', { vpa: 'invalidvpastring' });
      expect(invalidUpi.valid).toBe(false);
      expect(invalidUpi.errors).toContain('Invalid UPI VPA format. Expected format: username@bank (e.g. merchant@upi).');
    });

    it('should reject transactions over 500,000 INR limit', () => {
      const highAmt = ValidationEngine.validatePaymentRequest(600000, 'UPI', { vpa: 'user@bank' });
      expect(highAmt.valid).toBe(false);
      expect(highAmt.errors).toContain('Transaction amount exceeds maximum allowed threshold of 500,000 INR.');
    });
  });

  describe('Routing Engine', () => {
    it('should select ACQUIRER_ALPHA for high value payments (> 50,000 INR)', async () => {
      const route = await RoutingEngine.selectGateway('dummy_merchant', 75000, 'CARD', {});
      expect(route.gateway).toBe('ACQUIRER_ALPHA');
    });

    it('should select ACQUIRER_BETA for UPI payments by default', async () => {
      const route = await RoutingEngine.selectGateway('dummy_merchant', 1000, 'UPI', { vpaHandle: 'ybl' });
      expect(route.gateway).toBe('ACQUIRER_BETA');
    });
  });

  describe('Retry Engine', () => {
    it('should automatically failover to secondary acquirer on soft timeout error', async () => {
      let attempts = 0;
      const result = await RetryEngine.executeWithRetry('ACQUIRER_ALPHA', async (gateway) => {
        attempts++;
        if (gateway === 'ACQUIRER_ALPHA') {
          return { success: false, softError: true, reason: 'Gateway timeout' };
        }
        return { success: true, response: { status: 'CAPTURED' } };
      }, 2);

      expect(result.success).toBe(true);
      expect(result.retryCount).toBe(1);
      expect(result.gatewayUsed).toBe('ACQUIRER_BETA');
    });

    it('should stop immediately on hard failure without retrying', async () => {
      let attempts = 0;
      const result = await RetryEngine.executeWithRetry('ACQUIRER_ALPHA', async (gateway) => {
        attempts++;
        return { success: false, softError: false, reason: 'Card declined - Insufficient funds' };
      }, 2);

      expect(result.success).toBe(false);
      expect(result.retryCount).toBe(0);
      expect(attempts).toBe(1);
    });
  });
});
