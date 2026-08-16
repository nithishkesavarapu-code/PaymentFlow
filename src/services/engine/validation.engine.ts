export interface CardDetails {
  number: string;
  expMonth: string;
  expYear: string;
  cvv: string;
  holderName?: string;
}

export interface UpiDetails {
  vpa: string;
}

export interface WalletDetails {
  walletId: string;
}

export interface ValidationResult {
  valid: boolean;
  cardBrand?: string;
  maskedDetails?: Record<string, any>;
  errors?: string[];
}

/**
 * Implements Luhn Algorithm check for card numbers
 */
export function validateLuhn(cardNumber: string): boolean {
  const sanitized = cardNumber.replace(/\D/g, '');
  if (!sanitized || sanitized.length < 8 || sanitized.length > 19) {
    return false;
  }

  let sum = 0;
  let shouldDouble = false;

  for (let i = sanitized.length - 1; i >= 0; i--) {
    let digit = parseInt(sanitized.charAt(i), 10);

    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }

    sum += digit;
    shouldDouble = !shouldDouble;
  }

  return sum % 10 === 0;
}

/**
 * Identifies card brand based on BIN prefix
 */
export function detectCardBrand(cardNumber: string): string {
  const sanitized = cardNumber.replace(/\D/g, '');
  if (/^4/.test(sanitized)) return 'VISA';
  if (/^5[1-5]/.test(sanitized) || /^2[2-7]/.test(sanitized)) return 'MASTERCARD';
  if (/^3[47]/.test(sanitized)) return 'AMEX';
  if (/^(60|65|3528|3589)/.test(sanitized)) return 'RUPAY';
  return 'GENERIC';
}

/**
 * Mask card number for PCI compliance storage (e.g., 411122******3333)
 */
export function maskCardNumber(cardNumber: string): string {
  const sanitized = cardNumber.replace(/\D/g, '');
  if (sanitized.length < 10) return 'XXXX-XXXX-XXXX';
  const first4 = sanitized.slice(0, 4);
  const last4 = sanitized.slice(-4);
  return `${first4}-XXXX-XXXX-${last4}`;
}

/**
 * Pre-flight payment validation engine
 */
export class ValidationEngine {
  public static validatePaymentRequest(
    amount: number,
    paymentMethod: 'UPI' | 'CARD' | 'WALLET',
    details: any
  ): ValidationResult {
    const errors: string[] = [];

    // Amount validation
    if (typeof amount !== 'number' || isNaN(amount) || amount <= 0) {
      errors.push('Transaction amount must be a positive number greater than 0.');
    } else if (amount > 500000) {
      errors.push('Transaction amount exceeds maximum allowed threshold of 500,000 INR.');
    }

    if (!paymentMethod || !['UPI', 'CARD', 'WALLET'].includes(paymentMethod)) {
      errors.push('Invalid payment method. Supported: UPI, CARD, WALLET.');
      return { valid: false, errors };
    }

    let cardBrand: string | undefined;
    let maskedDetails: Record<string, any> = {};

    if (paymentMethod === 'CARD') {
      const card = details as CardDetails;
      if (!card || !card.number) {
        errors.push('Card details and card number are required.');
      } else {
        const cleanNumber = card.number.replace(/\D/g, '');
        if (!validateLuhn(cleanNumber)) {
          errors.push('Invalid card number. Luhn checksum check failed.');
        }
        cardBrand = detectCardBrand(cleanNumber);
        maskedDetails = {
          maskedNumber: maskCardNumber(cleanNumber),
          cardBrand,
          expMonth: card.expMonth,
          expYear: card.expYear,
          holderName: card.holderName || 'CARD HOLDER',
        };

        // CVV check
        if (!card.cvv || !/^\d{3,4}$/.test(card.cvv)) {
          errors.push('Invalid CVV code. Must be 3 or 4 digits.');
        }

        // Expiry check
        if (!card.expMonth || !card.expYear) {
          errors.push('Card expiry month and year are required.');
        } else {
          const month = parseInt(card.expMonth, 10);
          const year = parseInt(card.expYear, 10);
          const now = new Date();
          const currentYear = now.getFullYear() % 100;
          const currentMonth = now.getMonth() + 1;

          if (month < 1 || month > 12) {
            errors.push('Invalid expiry month (1-12).');
          }
          if (year < currentYear || (year === currentYear && month < currentMonth)) {
            errors.push('Card has expired.');
          }
        }
      }
    } else if (paymentMethod === 'UPI') {
      const upi = details as UpiDetails;
      if (!upi || !upi.vpa) {
        errors.push('UPI Virtual Payment Address (VPA) is required.');
      } else {
        const vpaRegex = /^[\w.-]+@[\w.-]+$/;
        if (!vpaRegex.test(upi.vpa.trim())) {
          errors.push('Invalid UPI VPA format. Expected format: username@bank (e.g. merchant@upi).');
        }
        maskedDetails = {
          vpa: upi.vpa.trim(),
          vpaHandle: upi.vpa.split('@')[1] || 'upi',
        };
      }
    } else if (paymentMethod === 'WALLET') {
      const wallet = details as WalletDetails;
      if (!wallet || !wallet.walletId) {
        errors.push('Wallet ID is required for wallet payments.');
      } else {
        maskedDetails = {
          walletId: wallet.walletId,
        };
      }
    }

    return {
      valid: errors.length === 0,
      cardBrand,
      maskedDetails,
      errors: errors.length > 0 ? errors : undefined,
    };
  }
}
