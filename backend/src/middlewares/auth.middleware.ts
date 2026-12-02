import { Request, Response, NextFunction } from 'express';
import { prisma } from '../db';
import { sessionUser } from '../services/sessionService';
import { publicUserSelect } from '../utils/publicUser';
export interface AuthRequest extends Request { user?: { id: string; phoneNumber?: string; name?: string }; }
export async function authenticate(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const id = await sessionUser(req);
    if (!id) return res.status(401).json({ error: 'Session expired. Please log in.' });
    const user = await prisma.user.findUnique({ where: { id }, select: { ...publicUserSelect, verified_at: true } });
    if (!user?.verified_at) return res.status(401).json({ error: 'Phone verification required' });
    req.user = { id: user.id, phoneNumber: user.phoneNumber, name: user.name };
    next();
  } catch (error) { next(error); }
}
export function isOperator(phoneNumber?: string): boolean {
  const configuredPhone = process.env.WHATSAPP_OPERATOR_PHONE?.trim();
  if (configuredPhone) return !!phoneNumber && phoneNumber === configuredPhone;
  const host = process.env.HOST?.trim() || '127.0.0.1';
  return !!phoneNumber
    && ['development', undefined].includes(process.env.NODE_ENV)
    && ['127.0.0.1', 'localhost', '::1'].includes(host);
}
export function operatorOnly(req: AuthRequest, res: Response, next: NextFunction) {
  if (!isOperator(req.user?.phoneNumber)) return res.status(403).json({ error: 'Only the configured WhatsApp operator can manage the bot' });
  next();
}
