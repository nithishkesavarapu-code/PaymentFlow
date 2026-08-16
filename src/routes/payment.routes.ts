import { Router } from 'express';
import { PaymentController } from '../controllers/payment.controller';
import { authenticateMerchant } from '../middlewares/auth.middleware';
import { idempotencyMiddleware } from '../middlewares/idempotency';

const router = Router();

// Apply Merchant Auth to all payment routes
router.use(authenticateMerchant as any);

// Charge Payment (Enforces Redis Idempotency)
router.post('/charge', idempotencyMiddleware({ required: false }) as any, PaymentController.charge as any);

// Retrieve Transaction by ID
router.get('/:id', PaymentController.getTransaction as any);

// Refund Transaction
router.post('/:id/refund', PaymentController.refund as any);

// List All Merchant Transactions
router.get('/', PaymentController.listTransactions as any);

export default router;
