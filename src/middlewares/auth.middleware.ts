import { Request, Response, NextFunction } from 'express';
import { AuthService } from '../services/auth.service';
import { query } from '../config/database';
import { logger } from '../utils/logger';

export interface AuthenticatedRequest extends Request {
  merchant?: {
    id: string;
    name: string;
    email: string;
    apiKey: string;
  };
}

export async function authenticateMerchant(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const authHeader = req.header('Authorization');
    const apiKeyHeader = req.header('x-api-key');

    // Scenario 1: JWT Authorization Header
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7);
      try {
        const decoded = AuthService.verifyToken(token);
        req.merchant = {
          id: decoded.id,
          name: decoded.name,
          email: decoded.email,
          apiKey: '',
        };
        return next();
      } catch (err) {
        return res.status(401).json({ success: false, error: 'INVALID_JWT', message: 'JWT token expired or invalid.' });
      }
    }

    // Scenario 2: API Key Header
    if (apiKeyHeader) {
      const merchantRes = await query(`SELECT id, name, email, api_key FROM merchants WHERE api_key = $1`, [apiKeyHeader]);
      if (merchantRes.rows.length > 0) {
        const row = merchantRes.rows[0];
        req.merchant = {
          id: row.id,
          name: row.name,
          email: row.email,
          apiKey: row.api_key,
        };
        return next();
      }
      return res.status(401).json({ success: false, error: 'INVALID_API_KEY', message: 'Invalid API Key.' });
    }

    // Scenario 3: Fallback Sandbox Demo Merchant (Allows effortless testing in dashboard/playground)
    const demoRes = await query(`SELECT id, name, email, api_key FROM merchants ORDER BY created_at ASC LIMIT 1`);
    if (demoRes.rows.length > 0) {
      const row = demoRes.rows[0];
      req.merchant = {
        id: row.id,
        name: row.name,
        email: row.email,
        apiKey: row.api_key,
      };
      return next();
    }

    return res.status(401).json({
      success: false,
      error: 'UNAUTHORIZED',
      message: 'Authentication required. Provide Authorization: Bearer <jwt> or x-api-key header.',
    });
  } catch (err: any) {
    logger.error(`[AuthMiddleware] Error: ${err.message}`);
    return res.status(500).json({ success: false, error: 'INTERNAL_AUTH_ERROR', message: err.message });
  }
}
