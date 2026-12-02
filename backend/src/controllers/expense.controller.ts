import { Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../middlewares/auth.middleware';
import { calculateSplits, SplitType, SplitInput } from 'shared';
import { requireGroupMember } from '../utils/groupAccess';
import { HttpError, page, text } from '../utils/http';
import { publicUserSelect } from '../utils/publicUser';
import { serializable } from '../services/ledgerService';

const expenseInclude = { payer: { select: publicUserSelect }, splits: { include: { user: { select: publicUserSelect } } } } as const;
export const getExpenses = async (req: AuthRequest, res: Response) => {
  if (!(await requireGroupMember(req.params.id, req.user!.id))) throw new HttpError(403, 'Group access denied');
  res.json(await prisma.expense.findMany({ where: { group_id: req.params.id }, include: expenseInclude,
    orderBy: [{ created_at: 'desc' }, { id: 'asc' }], ...page(req) }));
};
function expenseInput(body: any) {
  const description = text(body.description, 'Description', 500);
  const category = text(body.category ?? 'General', 'Category', 50);
  let calculated;
  try { calculated = calculateSplits(body.total_amount, body.split_type as SplitType, body.splits); }
  catch (error: any) { throw new HttpError(400, error.message); }
  return { description, category, calculated, inputs: body.splits as SplitInput[] };
}
export const createExpense = async (req: AuthRequest, res: Response) => {
  const input = expenseInput(req.body);
  const requestKey = text(req.headers['idempotency-key'], 'Idempotency key', 100, 16);
  const expense = await serializable(async tx => {
    const prior = await tx.expense.findUnique({ where: { group_id_request_key: { group_id: req.params.id, request_key: requestKey } }, include: expenseInclude });
    if (prior) {
      if (prior.paid_by !== req.user!.id || prior.total_amount !== req.body.total_amount || prior.description !== input.description || prior.category !== input.category || prior.split_type !== req.body.split_type ||
        prior.splits.length !== input.calculated.length || prior.splits.some(s => !input.calculated.some(c => c.userId === s.user_id && c.amountOwed === s.share_amount))) throw new HttpError(409, 'Idempotency key already used for another expense');
      return prior;
    }
    const members = await tx.groupMember.findMany({ where: { group_id: req.params.id, active: true }, select: { user_id: true } });
    const allowed = new Set(members.map(m => m.user_id));
    if (!allowed.has(req.user!.id) || input.calculated.some(s => !allowed.has(s.userId))) throw new HttpError(403, 'Every participant must be an active group member');
    return tx.expense.create({ data: {
      group_id: req.params.id, paid_by: req.user!.id, total_amount: req.body.total_amount,
      description: input.description, category: input.category, split_type: req.body.split_type, request_key: requestKey,
      splits: { create: input.calculated.map(s => ({ user_id: s.userId, share_amount: s.amountOwed, share_units: input.inputs.find(i => i.userId === s.userId)?.shareUnits ?? null })) }
    }, include: expenseInclude });
  });
  res.json(expense);
};
export const updateExpense = async (req: AuthRequest, res: Response) => {
  const input = expenseInput(req.body);
  const expense = await serializable(async tx => {
    const group = await tx.group.findUnique({ where: { id: req.params.id } });
    const existing = await tx.expense.findUnique({ where: { id: req.params.expenseId } });
    if (!group || group.created_by !== req.user!.id || existing?.group_id !== group.id) throw new HttpError(403, 'Only the group owner can edit this expense');
    const members = await tx.groupMember.findMany({ where: { group_id: group.id }, select: { user_id: true } });
    const allowed = new Set(members.map(m => m.user_id));
    if (input.calculated.some(s => !allowed.has(s.userId))) throw new HttpError(400, 'Every participant must belong to the group');
    // Editing an expense after any payment could invalidate settled debt.
    if (await tx.settlement.count({ where: { group_id: group.id, settled: true } })) throw new HttpError(409, 'Expenses cannot be rewritten after payments have been recorded. Record a correcting expense instead.');
    await tx.expenseSplit.deleteMany({ where: { expense_id: existing!.id } });
    return tx.expense.update({ where: { id: existing!.id }, data: {
      total_amount: req.body.total_amount, description: input.description, category: input.category, split_type: req.body.split_type,
      splits: { create: input.calculated.map(s => ({ user_id: s.userId, share_amount: s.amountOwed, share_units: input.inputs.find(i => i.userId === s.userId)?.shareUnits ?? null })) }
    }, include: expenseInclude });
  });
  res.json(expense);
};
