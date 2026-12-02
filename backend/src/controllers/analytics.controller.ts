import { Response } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { AuthRequest } from '../middlewares/auth.middleware';
import { loadBalances } from '../services/ledgerService';
export const getAnalytics = async (req: AuthRequest, res: Response) => {
  const groupId = req.params.id;
  const [totals, categories, days, spending, received, balances] = await Promise.all([
    prisma.expense.aggregate({ where: { group_id: groupId }, _sum: { total_amount: true }, _count: { id: true } }),
    prisma.expense.groupBy({ by: ['category'], where: { group_id: groupId }, _sum: { total_amount: true } }),
    prisma.$queryRaw<Array<{ date: Date; amount: Prisma.Decimal }>>`SELECT created_at::date AS date, SUM(total_amount::numeric) AS amount FROM "Expense" WHERE group_id = ${groupId} GROUP BY created_at::date ORDER BY date`,
    prisma.$queryRaw<Array<{ id: string; name: string; guest: boolean; amount: Prisma.Decimal }>>`
      SELECT u.id, COALESCE(m.alias, u.name) AS name, u.is_guest AS guest, SUM(s.share_amount::numeric) AS amount
      FROM "ExpenseSplit" s JOIN "Expense" e ON e.id = s.expense_id JOIN "User" u ON u.id = s.user_id
      LEFT JOIN "GroupMember" m ON m.group_id = e.group_id AND m.user_id = s.user_id
      WHERE e.group_id = ${groupId} GROUP BY u.id, m.alias, u.name, u.is_guest`,
    prisma.settlement.aggregate({ where: { group_id: groupId, settled: true, to_user: req.user!.id }, _sum: { amount: true } }),
    loadBalances(groupId)
  ]);
  const round = (value: number) => Math.round(value * 100) / 100;
  res.json({
    spendOverTime: days.map(day => ({ date: day.date.toISOString().slice(0, 10), amount: round(Number(day.amount)) })),
    spendByMember: spending.map(member => ({ id: member.id, name: member.name + (member.guest ? ' (unverified guest)' : ''), amount: round(Number(member.amount)) })),
    spendByCategory: categories.map(category => ({ category: category.category, amount: round(category._sum.total_amount || 0) })),
    expenseCount: totals._count.id, totalSpent: round(totals._sum.total_amount || 0),
    personalSpent: round(Number(spending.find(member => member.id === req.user!.id)?.amount || 0)),
    totalReceived: round(received._sum.amount || 0), netBalance: balances[req.user!.id] || 0
  });
};
