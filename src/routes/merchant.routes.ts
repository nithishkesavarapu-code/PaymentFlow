import { Router } from 'express';
import { MerchantController } from '../controllers/merchant.controller';
import { authenticateMerchant } from '../middlewares/auth.middleware';

const router = Router();

router.use(authenticateMerchant as any);

router.get('/wallet', MerchantController.getWallet as any);
router.post('/wallet/topup', MerchantController.topupWallet as any);

router.get('/routing-rules', MerchantController.getRoutingRules as any);
router.post('/routing-rules', MerchantController.createRoutingRule as any);
router.delete('/routing-rules/:id', MerchantController.deleteRoutingRule as any);

router.post('/webhook-settings', MerchantController.updateWebhookUrl as any);
router.get('/webhook-logs', MerchantController.getWebhookLogs as any);

export default router;
