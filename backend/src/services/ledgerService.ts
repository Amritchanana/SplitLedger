import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { moneyToCents } from 'shared';
import { HttpError } from '../utils/http';

export function ledgerBalances(expenses: Array<{ paid_by: string; total_amount: number; splits: Array<{ user_id: string; share_amount: number }> }>, payments: Array<{ from_user: string; to_user: string; amount: number }>): Record<string, number> {
  const cents: Record<string, number> = Object.create(null);
  const add = (id: string, amount: number) => {
    const next = (cents[id] || 0) + amount;
    if (!Number.isSafeInteger(next)) throw new HttpError(422, 'Ledger exceeds the supported accounting range. Contact the operator.');
    cents[id] = next;
  };
  for (const expense of expenses) {
    // Round each legacy entry individually, never round accumulated float totals.
    add(expense.paid_by, Math.round(expense.total_amount * 100));
    for (const split of expense.splits) add(split.user_id, -Math.round(split.share_amount * 100));
  }
  for (const payment of payments) { const amount = Math.round(payment.amount * 100); add(payment.from_user, amount); add(payment.to_user, -amount); }
  return Object.fromEntries(Object.entries(cents).map(([id, amount]) => [id, amount / 100]));
}
export async function loadBalances(groupId: string, db: Prisma.TransactionClient = prisma): Promise<Record<string, number>> {
  // Aggregate in PostgreSQL so long histories never need to be loaded into Node.
  const rows = await db.$queryRaw<Array<{ id: string; cents: Prisma.Decimal }>>`
    SELECT id, SUM(cents) AS cents FROM (
      SELECT "paid_by" AS id, ROUND("total_amount"::numeric * 100) AS cents FROM "Expense" WHERE "group_id" = ${groupId}
      UNION ALL
      SELECT s."user_id" AS id, -ROUND(s."share_amount"::numeric * 100) AS cents FROM "ExpenseSplit" s JOIN "Expense" e ON e.id = s."expense_id" WHERE e."group_id" = ${groupId}
      UNION ALL
      SELECT "from_user" AS id, ROUND(amount::numeric * 100) AS cents FROM "Settlement" WHERE "group_id" = ${groupId} AND settled = true
      UNION ALL
      SELECT "to_user" AS id, -ROUND(amount::numeric * 100) AS cents FROM "Settlement" WHERE "group_id" = ${groupId} AND settled = true
    ) ledger GROUP BY id`;
  return Object.fromEntries(rows.map(row => {
    const cents = Number(row.cents);
    if (!Number.isSafeInteger(cents)) throw new HttpError(422, 'Ledger exceeds the supported accounting range');
    return [row.id, cents / 100];
  }));
}
export async function serializable<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await prisma.$transaction(operation, { isolationLevel: 'Serializable', timeout: 10000 }); }
    catch (error: any) { if (error?.code !== 'P2034' || attempt >= 2) throw error; }
  }
}
export async function recordSettlement(groupId: string, fromUserId: string, toUserId: string, amount: number, requestKey: string, actorId = fromUserId) {
  let cents: number;
  try { cents = moneyToCents(amount); } catch (error: any) { throw new HttpError(400, error.message); }
  if (cents <= 0 || fromUserId === toUserId) throw new HttpError(400, 'Use a positive amount and a different recipient');
  return serializable(async tx => {
    if (actorId !== fromUserId) {
      const group = await tx.group.findUnique({ where: { id: groupId } });
      const sender = await tx.user.findUnique({ where: { id: fromUserId } });
      if (group?.created_by !== actorId || !sender?.is_guest) throw new HttpError(403, 'Only the owner can record a guest payment; real users record their own');
    }
    const prior = await tx.settlement.findUnique({ where: { group_id_request_key: { group_id: groupId, request_key: requestKey } } });
    if (prior) {
      if (prior.from_user !== fromUserId || prior.to_user !== toUserId || prior.amount !== amount) throw new HttpError(409, 'Idempotency key already used for another payment');
      return prior;
    }
    const members = await tx.groupMember.findMany({ where: { group_id: groupId } });
    if (!members.some(m => m.user_id === fromUserId && m.active) || !members.some(m => m.user_id === toUserId)) throw new HttpError(403, 'Settlement participants must belong to this group');
    const balances = await loadBalances(groupId, tx);
    const outstanding = Math.min(-(balances[fromUserId] || 0), balances[toUserId] || 0);
    if (cents > Math.round(outstanding * 100)) throw new HttpError(400, 'Payment exceeds the outstanding balance');
    return tx.settlement.create({ data: { group_id: groupId, from_user: fromUserId, to_user: toUserId, amount, settled: true, request_key: requestKey, recorded_by: actorId } });
  });
}
