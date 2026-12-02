import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { timingSafeEqual } from 'crypto';
import { prisma } from '../db';
import { createVerification, consumeVerification, issueSession, revokeSession, clearSessionCookie } from '../services/sessionService';
import { whatsappManager } from '../services/whatsappManager';
import { HttpError, phone, text } from '../utils/http';
import { publicUserSelect } from '../utils/publicUser';
import { AuthRequest, isOperator } from '../middlewares/auth.middleware';

export const requestVerification = async (req: Request, res: Response) => {
  const number = phone(req.body.phoneNumber);
  const challengeId = await createVerification(number, (recipient, code) => whatsappManager.sendVerificationCode(recipient, code));
  res.json({ challengeId, expiresIn: 300, message: 'Verification code sent to WhatsApp. Never share it.' });
};
const responseUser = (user: { id: string; name?: string; phoneNumber?: string }) => ({ ...user, isOperator: isOperator(user.phoneNumber) });
function passwordInput(value: unknown): string {
  if (typeof value !== 'string' || value.length < 8 || Buffer.byteLength(value, 'utf8') > 72) throw new HttpError(400, 'Password must contain at least 8 characters and at most 72 UTF-8 bytes');
  return value;
}
function bootstrapSecretMatches(candidate: unknown, configured: string): boolean {
  if (typeof candidate !== 'string' || Buffer.byteLength(candidate, 'utf8') > 256) return false;
  const candidateBytes = Buffer.from(candidate, 'utf8');
  const configuredBytes = Buffer.from(configured, 'utf8');
  return candidateBytes.length === configuredBytes.length && timingSafeEqual(candidateBytes, configuredBytes);
}
export const bootstrapOperator = async (req: Request, res: Response) => {
  const operatorPhone = process.env.WHATSAPP_OPERATOR_PHONE?.trim();
  const bootstrapSecret = process.env.OPERATOR_BOOTSTRAP_SECRET;
  if (!operatorPhone || !/^[1-9]\d{7,14}$/.test(operatorPhone) || !bootstrapSecret || Buffer.byteLength(bootstrapSecret, 'utf8') < 32) {
    throw new HttpError(404, 'First-time operator setup is unavailable');
  }
  if (!bootstrapSecretMatches(req.body.secret, bootstrapSecret)) throw new HttpError(403, 'Invalid first-time setup secret');

  const password = passwordInput(req.body.password);
  const existing = await prisma.user.findUnique({ where: { phoneNumber: operatorPhone } });
  if (existing) {
    if (existing.is_guest || !existing.verified_at || !existing.password || !await bcrypt.compare(password, existing.password)) {
      throw new HttpError(401, 'Invalid operator credentials');
    }
    await issueSession(req, res, existing.id);
    res.json({ user: responseUser({ id: existing.id, name: existing.name, phoneNumber: existing.phoneNumber }) });
    return;
  }

  const name = text(req.body.name, 'Name', 80, 2);
  const hash = await bcrypt.hash(password, 12);
  const user = await prisma.$transaction(async tx => {
    const existing = await tx.user.findUnique({ where: { phoneNumber: operatorPhone } });
    if (existing) throw new HttpError(409, 'An account already exists for the configured operator phone');
    return tx.user.create({
      data: { phoneNumber: operatorPhone, name, password: hash, verified_at: new Date() },
      select: publicUserSelect
    });
  }, { isolationLevel: 'Serializable' });

  await issueSession(req, res, user.id);
  res.json({ user: responseUser(user) });
};
export const signup = async (req: Request, res: Response) => {
  const phoneNumber = phone(req.body.phoneNumber);
  const name = text(req.body.name, 'Name', 80, 2);
  const password = passwordInput(req.body.password);
  await consumeVerification(phoneNumber, req.body.challengeId, req.body.code);
  const hash = await bcrypt.hash(password, 12);
  const user = await prisma.$transaction(async tx => {
    const existing = await tx.user.findUnique({ where: { phoneNumber } });
    if (existing?.password && existing.verified_at) throw new HttpError(409, 'An account already exists. Please log in.');
    if (existing) {
      const changed = await tx.user.updateMany({ where: { id: existing.id, password: existing.password, verified_at: existing.verified_at }, data: { name, password: hash, verified_at: new Date() } });
      if (changed.count !== 1) throw new HttpError(409, 'Account changed. Please request a fresh verification code.');
      return tx.user.findUniqueOrThrow({ where: { id: existing.id }, select: publicUserSelect });
    }
    return tx.user.create({ data: { phoneNumber, name, password: hash, verified_at: new Date() }, select: publicUserSelect });
  }, { isolationLevel: 'Serializable' });
  await issueSession(req, res, user.id);
  res.json({ user: responseUser(user) });
};
export const login = async (req: Request, res: Response) => {
  const phoneNumber = phone(req.body.phoneNumber);
  const password = passwordInput(req.body.password);
  await consumeVerification(phoneNumber, req.body.challengeId, req.body.code);
  const user = await prisma.user.findUnique({ where: { phoneNumber } });
  if (!user?.password || !await bcrypt.compare(password, user.password)) throw new HttpError(401, 'Invalid credentials');
  if (!user.verified_at) await prisma.user.update({ where: { id: user.id }, data: { verified_at: new Date() } });
  await issueSession(req, res, user.id);
  res.json({ user: responseUser({ id: user.id, name: user.name, phoneNumber: user.phoneNumber }) });
};
export const me = async (req: AuthRequest, res: Response) => { res.json({ user: responseUser(req.user!) }); };
export const logout = async (req: Request, res: Response) => {
  await revokeSession(req);
  clearSessionCookie(res);
  res.json({ success: true });
};
