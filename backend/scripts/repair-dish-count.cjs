// Explicit maintenance tool: defaults to dry run; never rewrites a paid group.
const path = require('path');
const fs = require('fs');
const { randomUUID } = require('crypto');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const { PrismaClient } = require('@prisma/client');
const { calculateSplits, SplitType } = require('shared');
const { guestKey } = require('../dist/services/guestService');
const db = new PrismaClient();
(async () => {
  const expenseId = process.argv[2];
  const raw = process.argv[3] || '[]';
  const assignments = JSON.parse(raw.endsWith('.json') ? fs.readFileSync(raw, 'utf8') : raw);
  const apply = process.argv.includes('--apply');
  if (!/^[a-f0-9-]{36}$/.test(expenseId || '') || !Array.isArray(assignments) || assignments.length < 1 || assignments.length > 200 || assignments.some(p => typeof p.name !== 'string' || !p.name.trim() || typeof p.units !== 'number')) throw new Error('Usage: node repair-dish-count.cjs EXPENSE_ID [{"name":"Amrit","units":2},...] [--apply]');
  const original = await db.expense.findUniqueOrThrow({ where: { id: expenseId }, include: { splits: true, group: { include: { members: { include: { user: { select: { id: true, name: true, phoneNumber: true, is_guest: true } } } } } } } });
  if (original.group.whatsapp_group_id?.endsWith('@g.us')) throw new Error('Resolve actual WhatsApp participant identities before repairing a real group');
  if (await db.settlement.count({ where: { group_id: original.group_id, settled: true } })) throw new Error('This group has payments. Review an explicit correcting entry instead.');
  const preview = calculateSplits(original.total_amount, SplitType.DISH_COUNT, assignments.map((p, index) => ({ userId: String(index), shareUnits: p.units })));
  console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', expenseId, total: original.total_amount, shares: preview.map((s, index) => ({ name: assignments[index].name, amount: s.amountOwed })) }));
  if (!apply) return;
  const backupDir = path.resolve(__dirname, '../../backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const backupPath = path.join(backupDir, 'expense-' + expenseId + '-' + Date.now() + '.json');
  fs.writeFileSync(backupPath, JSON.stringify(original, null, 2), { flag: 'wx' });
  await db.$transaction(async tx => {
    if (await tx.settlement.count({ where: { group_id: original.group_id, settled: true } })) throw new Error('Payments were added. Aborting repair.');
    const current = await tx.expense.findUniqueOrThrow({ where: { id: expenseId }, include: { splits: true } });
    if (JSON.stringify(current.splits) !== JSON.stringify(original.splits) || current.total_amount !== original.total_amount) throw new Error('Expense changed. Review again before repair.');
    const selected = [];
    for (const assignment of assignments) {
      const matches = original.group.members.filter(m => m.user.name.toLowerCase() === assignment.name.trim().toLowerCase());
      if (matches.length > 1) throw new Error('Ambiguous participant: ' + assignment.name);
      let user = matches[0]?.user;
      if (!user) user = await tx.user.upsert({ where: { guest_key: guestKey(original.group_id, assignment.name) }, update: {}, create: { name: assignment.name.trim(), phoneNumber: 'guest:' + randomUUID(), is_guest: true, guest_key: guestKey(original.group_id, assignment.name) } });
      await tx.groupMember.upsert({ where: { group_id_user_id: { group_id: original.group_id, user_id: user.id } }, update: { active: true }, create: { group_id: original.group_id, user_id: user.id } });
      selected.push({ userId: user.id, shareUnits: assignment.units });
    }
    const splits = calculateSplits(original.total_amount, SplitType.DISH_COUNT, selected);
    await tx.expenseSplit.deleteMany({ where: { expense_id: expenseId } });
    await tx.expense.update({ where: { id: expenseId }, data: { split_type: SplitType.DISH_COUNT, splits: { create: splits.map(s => ({ user_id: s.userId, share_amount: s.amountOwed, share_units: selected.find(p => p.userId === s.userId).shareUnits })) } } });
  }, { isolationLevel: 'Serializable' });
  console.log('Repair committed. Original saved in the gitignored backups directory.');
})().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => db.$disconnect());
