vi.mock('../src/db', () => ({
  prisma: { user: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn(), findUniqueOrThrow: vi.fn() }, $transaction: vi.fn() }
}));
vi.mock('../src/services/sessionService', () => ({
  consumeVerification: vi.fn(), issueSession: vi.fn(), revokeSession: vi.fn(), clearSessionCookie: vi.fn(), createVerification: vi.fn()
}));
vi.mock('../src/services/whatsappManager', () => ({ whatsappManager: { sendVerificationCode: vi.fn() } }));
import { bootstrapOperator, signup, login } from '../src/controllers/auth.controller';
import { prisma } from '../src/db';
import { consumeVerification, issueSession } from '../src/services/sessionService';
import { HttpError } from '../src/utils/http';
import bcrypt from 'bcryptjs';
const number = '919876543210';
const body = { phoneNumber: number, name: 'Amrit', password: 'strong-password', challengeId: 'test', code: '123456' };
function response() { return { json: vi.fn(), cookie: vi.fn() } as any; }
describe('verified account authentication', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    (prisma.$transaction as import('vitest').Mock).mockImplementation(async callback => callback(prisma));
    (consumeVerification as import('vitest').Mock).mockResolvedValue(undefined);
  });
  it('validates signup before database access', async () => {
    await expect(signup({ body: { ...body, phoneNumber: 'abc' } } as any, response())).rejects.toMatchObject({ status: 400 });
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });
  it('never claims an account without phone verification', async () => {
    (consumeVerification as import('vitest').Mock).mockRejectedValue(new HttpError(400, 'Verification required'));
    await expect(signup({ body } as any, response())).rejects.toMatchObject({ status: 400 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(issueSession).not.toHaveBeenCalled();
  });
  it('returns only public fields and issues a revocable session', async () => {
    (prisma.user.findUnique as import('vitest').Mock).mockResolvedValue(null);
    (prisma.user.create as import('vitest').Mock).mockResolvedValue({ id: 'u1', name: 'Amrit', phoneNumber: number });
    const res = response(); await signup({ body, headers: {} } as any, res);
    expect(consumeVerification).toHaveBeenCalledWith(number, 'test', '123456');
    expect(issueSession).toHaveBeenCalledWith(expect.anything(), res, 'u1');
    expect(res.json.mock.calls[0][0]).toEqual({ user: { id: 'u1', name: 'Amrit', phoneNumber: number, isOperator: false } });
  });
  it('claims a pre-existing unverified account only after verification and a conditional update', async () => {
    (prisma.user.findUnique as import('vitest').Mock).mockResolvedValue({ id: 'wa-user', password: null, verified_at: null });
    (prisma.user.updateMany as import('vitest').Mock).mockResolvedValue({ count: 1 });
    (prisma.user.findUniqueOrThrow as import('vitest').Mock).mockResolvedValue({ id: 'wa-user', name: 'Amrit', phoneNumber: number });
    await signup({ body, headers: {} } as any, response());
    expect(prisma.user.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'wa-user', password: null, verified_at: null } }));
  });
  it('rejects replacing a verified account password through signup', async () => {
    (prisma.user.findUnique as import('vitest').Mock).mockResolvedValue({ id: 'registered', password: 'hash', verified_at: new Date() });
    await expect(signup({ body } as any, response())).rejects.toMatchObject({ status: 409 });
    expect(prisma.user.updateMany).not.toHaveBeenCalled();
  });
  it('rejects invalid login input', async () => {
    await expect(login({ body: {} } as any, response())).rejects.toMatchObject({ status: 400 });
  });
  it('creates only the configured operator account with the one-time setup secret', async () => {
    const previousPhone = process.env.WHATSAPP_OPERATOR_PHONE;
    const previousSecret = process.env.OPERATOR_BOOTSTRAP_SECRET;
    process.env.WHATSAPP_OPERATOR_PHONE = number;
    process.env.OPERATOR_BOOTSTRAP_SECRET = 'a'.repeat(64);
    try {
      (prisma.user.findUnique as import('vitest').Mock).mockResolvedValue(null);
      (prisma.user.create as import('vitest').Mock).mockResolvedValue({ id: 'operator', name: 'Amrit', phoneNumber: number });
      const res = response();
      await bootstrapOperator({ body: { name: 'Amrit', password: 'strong-password', secret: 'a'.repeat(64) }, headers: {} } as any, res);
      expect(prisma.user.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ phoneNumber: number, name: 'Amrit', verified_at: expect.any(Date) }),
        select: expect.any(Object)
      }));
      expect(issueSession).toHaveBeenCalledWith(expect.anything(), res, 'operator');
      expect(res.json.mock.calls[0][0].user.isOperator).toBe(true);
    } finally {
      if (previousPhone === undefined) delete process.env.WHATSAPP_OPERATOR_PHONE;
      else process.env.WHATSAPP_OPERATOR_PHONE = previousPhone;
      if (previousSecret === undefined) delete process.env.OPERATOR_BOOTSTRAP_SECRET;
      else process.env.OPERATOR_BOOTSTRAP_SECRET = previousSecret;
    }
  });
  it('rejects an incorrect bootstrap secret before touching the database', async () => {
    const previousPhone = process.env.WHATSAPP_OPERATOR_PHONE;
    const previousSecret = process.env.OPERATOR_BOOTSTRAP_SECRET;
    process.env.WHATSAPP_OPERATOR_PHONE = number;
    process.env.OPERATOR_BOOTSTRAP_SECRET = 'a'.repeat(64);
    try {
      await expect(bootstrapOperator({ body: { name: 'Amrit', password: 'strong-password', secret: 'wrong' } } as any, response()))
        .rejects.toMatchObject({ status: 403 });
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(issueSession).not.toHaveBeenCalled();
    } finally {
      if (previousPhone === undefined) delete process.env.WHATSAPP_OPERATOR_PHONE;
      else process.env.WHATSAPP_OPERATOR_PHONE = previousPhone;
      if (previousSecret === undefined) delete process.env.OPERATOR_BOOTSTRAP_SECRET;
      else process.env.OPERATOR_BOOTSTRAP_SECRET = previousSecret;
    }
  });
  it('restores a session for an existing operator with the setup secret and password', async () => {
    const previousPhone = process.env.WHATSAPP_OPERATOR_PHONE;
    const previousSecret = process.env.OPERATOR_BOOTSTRAP_SECRET;
    process.env.WHATSAPP_OPERATOR_PHONE = number;
    process.env.OPERATOR_BOOTSTRAP_SECRET = 'a'.repeat(64);
    try {
      (prisma.user.findUnique as import('vitest').Mock).mockResolvedValue({
        id: 'existing', name: 'Amrit', phoneNumber: number, password: bcrypt.hashSync('strong-password', 4),
        verified_at: new Date(), is_guest: false
      });
      const res = response();
      await bootstrapOperator({ body: { password: 'strong-password', secret: 'a'.repeat(64) } } as any, res);
      expect(prisma.user.create).not.toHaveBeenCalled();
      expect(issueSession).toHaveBeenCalledWith(expect.anything(), res, 'existing');
      expect(res.json.mock.calls[0][0].user.isOperator).toBe(true);
    } finally {
      if (previousPhone === undefined) delete process.env.WHATSAPP_OPERATOR_PHONE;
      else process.env.WHATSAPP_OPERATOR_PHONE = previousPhone;
      if (previousSecret === undefined) delete process.env.OPERATOR_BOOTSTRAP_SECRET;
      else process.env.OPERATOR_BOOTSTRAP_SECRET = previousSecret;
    }
  });
  it('does not restore an existing operator session without the correct password', async () => {
    const previousPhone = process.env.WHATSAPP_OPERATOR_PHONE;
    const previousSecret = process.env.OPERATOR_BOOTSTRAP_SECRET;
    process.env.WHATSAPP_OPERATOR_PHONE = number;
    process.env.OPERATOR_BOOTSTRAP_SECRET = 'a'.repeat(64);
    try {
      (prisma.user.findUnique as import('vitest').Mock).mockResolvedValue({
        id: 'existing', name: 'Amrit', phoneNumber: number, password: bcrypt.hashSync('strong-password', 4),
        verified_at: new Date(), is_guest: false
      });
      await expect(bootstrapOperator({ body: { password: 'incorrect-password', secret: 'a'.repeat(64) } } as any, response()))
        .rejects.toMatchObject({ status: 401 });
      expect(issueSession).not.toHaveBeenCalled();
    } finally {
      if (previousPhone === undefined) delete process.env.WHATSAPP_OPERATOR_PHONE;
      else process.env.WHATSAPP_OPERATOR_PHONE = previousPhone;
      if (previousSecret === undefined) delete process.env.OPERATOR_BOOTSTRAP_SECRET;
      else process.env.OPERATOR_BOOTSTRAP_SECRET = previousSecret;
    }
  });
});
