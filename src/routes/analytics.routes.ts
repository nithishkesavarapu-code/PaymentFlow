import { Router, Response } from 'express';
import { authenticateMerchant, AuthenticatedRequest } from '../middlewares/auth.middleware';
import { query } from '../config/database';

const router = Router();

router.use(authenticateMerchant as any);

router.get('/', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const merchantId = req.merchant!.id;

    // Total transactions count & volume breakdown
    const statsRes = await query(
      `SELECT 
        COUNT(*) as total_count,
        COALESCE(SUM(CASE WHEN status = 'SUCCESS' THEN amount ELSE 0 END), 0) as total_volume,
        COUNT(CASE WHEN status = 'SUCCESS' THEN 1 END) as success_count,
        COUNT(CASE WHEN status = 'FAILED' THEN 1 END) as failed_count,
        COUNT(CASE WHEN status = 'REFUNDED' THEN 1 END) as refunded_count
       FROM transactions WHERE merchant_id = $1`,
      [merchantId]
    );

    // Acquirer Distribution
    const acquirerRes = await query(
      `SELECT gateway_used, COUNT(*) as count 
       FROM transactions 
       WHERE merchant_id = $1 AND gateway_used IS NOT NULL 
       GROUP BY gateway_used`,
      [merchantId]
    );

    // Method Breakdown
    const methodRes = await query(
      `SELECT payment_method, COUNT(*) as count 
       FROM transactions 
       WHERE merchant_id = $1 
       GROUP BY payment_method`,
      [merchantId]
    );

    const stats = statsRes.rows[0];
    const totalCount = parseInt(stats.total_count, 10);
    const successCount = parseInt(stats.success_count, 10);

    return res.status(200).json({
      success: true,
      analytics: {
        totalTransactions: totalCount,
        totalVolume: parseFloat(stats.total_volume),
        successCount,
        failedCount: parseInt(stats.failed_count, 10),
        refundedCount: parseInt(stats.refunded_count, 10),
        successRate: totalCount > 0 ? ((successCount / totalCount) * 100).toFixed(2) + '%' : '0%',
        acquirerBreakdown: acquirerRes.rows,
        methodBreakdown: methodRes.rows,
      },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
