import { Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../middlewares/auth.middleware';
import { simplifyDebts } from 'shared';
import { requireGroupMember } from '../utils/groupAccess';
import { loadBalances, recordSettlement } from '../services/ledgerService';
import { HttpError, page, text } from '../utils/http';
import { publicUserSelect } from '../utils/publicUser';
export const getBalances = async (req: AuthRequest, res: Response) => {
  if (!(await requireGroupMember(req.params.id, req.user!.id))) throw new HttpError(403, 'Group access denied');
  const [balances, members] = await Promise.all([
    loadBalances(req.params.id),
    prisma.groupMember.findMany({ where: { group_id: req.params.id }, include: { user: { select: publicUserSelect } } })
  ]);
  const names = new Map(members.map(m => [m.user_id, (m.alias || m.user.name) + (m.user.is_guest ? ' (unverified guest)' : '')]));
  res.json({ balances, settlements: simplifyDebts(balances).map(s => ({ fromUserId: s.fromUser, fromUser: names.get(s.fromUser) || 'Former member', fromIsGuest: members.find(m => m.user_id === s.fromUser)?.user.is_guest || false, toUserId: s.toUser, toUser: names.get(s.toUser) || 'Former member', amount: s.amount })) });
};
export const settleBalance = async (req: AuthRequest, res: Response) => {
  const requestKey = text(req.headers['idempotency-key'], 'Idempotency key', 100, 16);
  const settlement = await recordSettlement(req.params.id, text(req.body.fromUserId, 'Payer ID', 100), text(req.body.toUserId, 'Recipient ID', 100), req.body.amount, requestKey, req.user!.id);
  res.json({ success: true, settlement });
};
export const getSettlementHistory = async (req: AuthRequest, res: Response) => {
  if (!(await requireGroupMember(req.params.id, req.user!.id))) throw new HttpError(403, 'Group access denied');
  const settlements = await prisma.settlement.findMany({ where: { group_id: req.params.id, settled: true },
    include: { from: { select: publicUserSelect }, to: { select: publicUserSelect } }, orderBy: [{ created_at: 'desc' }, { id: 'asc' }], ...page(req) });
  res.json(settlements.map(s => ({ id: s.id, amount: s.amount, created_at: s.created_at, fromUser: s.from.name, toUser: s.to.name })));
};
