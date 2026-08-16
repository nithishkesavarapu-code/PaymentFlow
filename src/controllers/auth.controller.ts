import { Request, Response } from 'express';
import { AuthService } from '../services/auth.service';

export class AuthController {
  public static async register(req: Request, res: Response) {
    try {
      const { name, email, password, webhookUrl } = req.body;
      if (!name || !email || !password) {
        return res.status(400).json({ success: false, message: 'Name, email, and password are required.' });
      }

      const result = await AuthService.register(name, email, password, webhookUrl);
      return res.status(201).json({ success: true, ...result });
    } catch (err: any) {
      return res.status(400).json({ success: false, message: err.message });
    }
  }

  public static async login(req: Request, res: Response) {
    try {
      const { email, password } = req.body;
      if (!email || !password) {
        return res.status(400).json({ success: false, message: 'Email and password are required.' });
      }

      const result = await AuthService.login(email, password);
      return res.status(200).json({ success: true, ...result });
    } catch (err: any) {
      return res.status(401).json({ success: false, message: err.message });
    }
  }

  public static async me(req: any, res: Response) {
    return res.status(200).json({ success: true, merchant: req.merchant });
  }
}
