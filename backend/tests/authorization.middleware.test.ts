vi.mock('../src/db', () => ({
  prisma: {
    groupMember: {
      findUnique: vi.fn()
    },
    group: {
      findUnique: vi.fn()
    }
  }
}));

import { isOperator } from '../src/middlewares/auth.middleware';
import { authorizeGroupMember, authorizeGroupAdmin } from '../src/middlewares/authorization.middleware';
import { prisma } from '../src/db';

describe('authorization middleware', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalOperatorPhone = process.env.WHATSAPP_OPERATOR_PHONE;
  const originalHost = process.env.HOST;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalOperatorPhone === undefined) delete process.env.WHATSAPP_OPERATOR_PHONE;
    else process.env.WHATSAPP_OPERATOR_PHONE = originalOperatorPhone;
    if (originalHost === undefined) delete process.env.HOST;
    else process.env.HOST = originalHost;
  });

  it('allows loopback development accounts to bootstrap WhatsApp when no operator is configured', () => {
    process.env.NODE_ENV = 'development';
    delete process.env.WHATSAPP_OPERATOR_PHONE;
    delete process.env.HOST;
    expect(isOperator('919000000000')).toBe(true);
  });

  it('does not allow operator bootstrap on a non-loopback host', () => {
    process.env.NODE_ENV = 'development';
    process.env.HOST = '0.0.0.0';
    delete process.env.WHATSAPP_OPERATOR_PHONE;
    expect(isOperator('919000000000')).toBe(false);
  });

  it('requires the configured operator phone when it is set', () => {
    process.env.NODE_ENV = 'development';
    process.env.WHATSAPP_OPERATOR_PHONE = '919111111111';
    expect(isOperator('919000000000')).toBe(false);
    expect(isOperator('919111111111')).toBe(true);
  });

  it('does not allow operator bootstrap in production without a configured phone', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.WHATSAPP_OPERATOR_PHONE;
    expect(isOperator('919000000000')).toBe(false);
  });

  describe('authorizeGroupMember', () => {
    it('returns 401 if user is not authenticated', async () => {
      const req: any = { params: { id: 'group-1' } };
      const res = mockResponse();
      const next = vi.fn();

      await authorizeGroupMember(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(next).not.toHaveBeenCalled();
    });

    it('returns 403 if user is not a member of the group', async () => {
      (prisma.groupMember.findUnique as import('vitest').Mock).mockResolvedValue(null);
      const req: any = { user: { id: 'user-1' }, params: { id: 'group-1' } };
      const res = mockResponse();
      const next = vi.fn();

      await authorizeGroupMember(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();
    });

    it('calls next() if user is an active member', async () => {
      (prisma.groupMember.findUnique as import('vitest').Mock).mockResolvedValue({
        group_id: 'group-1',
        user_id: 'user-1'
      });
      const req: any = { user: { id: 'user-1' }, params: { id: 'group-1' } };
      const res = mockResponse();
      const next = vi.fn();

      await authorizeGroupMember(req, res, next);

      expect(next).toHaveBeenCalled();
      expect(res.status).not.toHaveBeenCalled();
    });
  });

  describe('authorizeGroupAdmin', () => {
    it('returns 403 if user is not the group creator', async () => {
      (prisma.group.findUnique as import('vitest').Mock).mockResolvedValue({
        id: 'group-1',
        created_by: 'admin-user'
      });
      const req: any = { user: { id: 'regular-user' }, params: { id: 'group-1' } };
      const res = mockResponse();
      const next = vi.fn();

      await authorizeGroupAdmin(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();
    });

    it('calls next() if user is the group creator', async () => {
      (prisma.group.findUnique as import('vitest').Mock).mockResolvedValue({
        id: 'group-1',
        created_by: 'admin-user'
      });
      const req: any = { user: { id: 'admin-user' }, params: { id: 'group-1' } };
      const res = mockResponse();
      const next = vi.fn();

      await authorizeGroupAdmin(req, res, next);

      expect(next).toHaveBeenCalled();
    });
  });
});

function mockResponse() {
  const res: any = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}
