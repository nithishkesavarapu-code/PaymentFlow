import { Router } from 'express';
import { AuthController } from '../controllers/auth.controller';
import { authenticateMerchant } from '../middlewares/auth.middleware';

const router = Router();

router.post('/register', AuthController.register);
router.post('/login', AuthController.login);
router.get('/me', authenticateMerchant as any, AuthController.me as any);

export default router;
