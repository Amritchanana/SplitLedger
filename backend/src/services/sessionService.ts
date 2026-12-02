import { randomBytes, createHash, randomInt, createHmac } from 'crypto';
import { Request, Response } from 'express';
import { redis } from '../db';
import { getAppSecret } from '../config/security';
import { HttpError } from '../utils/http';

export const SESSION_COOKIE = 'splitledger_session';
const SESSION_TTL = 3600;
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export function cookieToken(req: Request): string | undefined {
  const cookie = req.headers.cookie?.split(';').map(value => value.trim()).find(value => value.startsWith(`${SESSION_COOKIE}=`));
  const token = cookie?.slice(SESSION_COOKIE.length + 1);
  return token && /^[a-f0-9]{64}$/.test(token) ? token : undefined;
}
export async function sessionUser(req: Request): Promise<string | null> {
  const token = cookieToken(req);
  return token ? redis.get(`session:${digest(token)}`) : null;
}
export async function revokeSession(req: Request) {
  const token = cookieToken(req);
  if (token) await redis.del(`session:${digest(token)}`);
}
const cookieOptions = () => ({ httpOnly: true, sameSite: 'strict' as const, secure: process.env.NODE_ENV === 'production', path: '/api' });
export async function issueSession(req: Request, res: Response, userId: string) {
  await revokeSession(req);
  const token = randomBytes(32).toString('hex');
  await redis.set(`session:${digest(token)}`, userId, { EX: SESSION_TTL });
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(), maxAge: SESSION_TTL * 1000 });
}
export function clearSessionCookie(res: Response) { res.clearCookie(SESSION_COOKIE, cookieOptions()); }

const codeHash = (id: string, code: string) => createHmac('sha256', getAppSecret()).update(`${id}:${code}`).digest('hex');
export async function createVerification(phoneNumber: string, deliver: (phone: string, code: string) => Promise<void>) {
  if (!(await redis.set(`verify-cooldown:${phoneNumber}`, '1', { NX: true, EX: 60 }))) throw new HttpError(429, 'Please wait one minute before requesting another code');
  const daily = await redis.incr(`verify-daily:${phoneNumber}`);
  if (daily === 1) await redis.expire(`verify-daily:${phoneNumber}`, 86400);
  if (daily > 30) throw new HttpError(429, 'Daily verification limit reached. Please retry tomorrow.');
  const challengeId = randomBytes(24).toString('hex');
  const useDummyCode = process.env.DEV_DUMMY_OTP === 'true' && ['development', undefined].includes(process.env.NODE_ENV);
  const code = useDummyCode ? '999999' : randomInt(100000, 1000000).toString();
  const key = `verify:${challengeId}`;
  await redis.hSet(key, { phone: phoneNumber, code: codeHash(challengeId, code), attempts: '0' });
  await redis.expire(key, 300);
  try { if (!useDummyCode) await deliver(phoneNumber, code); }
  catch { await redis.del(key); throw new HttpError(503, 'Verification delivery unavailable. Ask the operator to connect WhatsApp, then retry.'); }
  return challengeId;
}
export async function consumeVerification(phoneNumber: string, challengeId: unknown, code: unknown) {
  if (typeof challengeId !== 'string' || !/^[a-f0-9]{48}$/.test(challengeId) || typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new HttpError(400, 'Enter the six-digit WhatsApp verification code');
  const result = await redis.eval(`
    if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
    local attempts = redis.call('HINCRBY', KEYS[1], 'attempts', 1)
    if attempts > 5 then redis.call('DEL', KEYS[1]); return 0 end
    if redis.call('HGET', KEYS[1], 'phone') == ARGV[1] and redis.call('HGET', KEYS[1], 'code') == ARGV[2] then
      redis.call('DEL', KEYS[1]); return 1
    end
    return 0`, { keys: [`verify:${challengeId}`], arguments: [phoneNumber, codeHash(challengeId, code)] });
  if (result !== 1) throw new HttpError(400, 'Verification code is invalid, expired, or already used');
}
