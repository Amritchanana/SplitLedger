import PDFDocument from 'pdfkit';
import { prisma } from '../db';
import { simplifyDebts } from 'shared';
import { ledgerBalances } from './ledgerService';
import { publicUserSelect } from '../utils/publicUser';
import { HttpError } from '../utils/http';

export interface StatementData {
  group: { id: string; name: string };
  periodLabel: string;
  totalExpenses: number;
  totalSettlements: number;
  categoryBreakdown: Record<string, number>;
  memberBalances: Array<{
    name: string;
    phone: string;
    paid: number;
    share: number;
    net: number;
  }>;
  expenses: Array<{
    id: string;
    date: string;
    description: string;
    category: string;
    splitType: string;
    paidByName: string;
    amount: number;
    splits: Array<{ name: string; amount: number }>;
  }>;
  settlements: Array<{
    id: string;
    date: string;
    fromName: string;
    toName: string;
    amount: number;
  }>;
  simplifiedDebts: Array<{
    fromName: string;
    toName: string;
    amount: number;
  }>;
}

export async function getStatementData(
  groupId: string,
  year?: number,
  month?: number
): Promise<StatementData | null> {
  const group = await prisma.group.findUnique({
    where: { id: groupId },
    include: {
      members: { include: { user: true } }
    }
  });

  if (!group) return null;

  let dateFilter: { gte?: Date; lt?: Date } | undefined = undefined;
  let periodLabel = 'All Time';

  if (year && month && month >= 1 && month <= 12) {
    const startDate = new Date(Date.UTC(year, month - 1, 1));
    const endDate = new Date(Date.UTC(year, month, 1));
    dateFilter = { gte: startDate, lt: endDate };
    periodLabel = startDate.toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  }

  const expenses = await prisma.expense.findMany({
    where: {
      group_id: groupId,
      ...(dateFilter ? { created_at: dateFilter } : {})
    },
    include: {
      payer: true,
      splits: { include: { user: true } }
    },
    orderBy: { created_at: 'asc' }, take: 2001
  });

  const settlements = await prisma.settlement.findMany({
    where: {
      group_id: groupId,
      settled: true,
      ...(dateFilter ? { created_at: dateFilter } : {})
    },
    include: {
      from: true,
      to: true
    },
    orderBy: { created_at: 'asc' }, take: 2001
  });

  if (expenses.length > 2000 || settlements.length > 2000) throw new HttpError(422, 'This statement exceeds 2,000 records. Choose a smaller billing period or use the paginated history API.');
  // Calculate totals and categories
  let totalExpenses = 0;
  const categoryBreakdown: Record<string, number> = Object.create(null);
  const memberPaid: Record<string, number> = {};
  const memberShare: Record<string, number> = {};

  group.members.forEach(m => {
    memberPaid[m.user_id] = 0;
    memberShare[m.user_id] = 0;
  });

  for (const exp of expenses) {
    totalExpenses += exp.total_amount;
    categoryBreakdown[exp.category] = (categoryBreakdown[exp.category] || 0) + exp.total_amount;
    memberPaid[exp.paid_by] = (memberPaid[exp.paid_by] || 0) + exp.total_amount;

    for (const split of exp.splits) {
      memberShare[split.user_id] = (memberShare[split.user_id] || 0) + split.share_amount;
    }
  }

  let totalSettlements = 0;
  for (const s of settlements) {
    totalSettlements += s.amount;
  }

  const rawBalances = ledgerBalances(expenses, settlements);
  const referencedIds = new Set([...group.members.map(m => m.user_id), ...Object.keys(rawBalances)]);
  const historicalUsers = await prisma.user.findMany({ where: { id: { in: [...referencedIds] } }, select: publicUserSelect });
  const allMembers = historicalUsers.map(user => ({ user_id: user.id, user: { ...user, name: (group.members.find(m => m.user_id === user.id)?.alias || user.name) + (user.is_guest ? ' (unverified guest)' : '') } }));
  const memberBalances = allMembers.map(m => {
    const paid = memberPaid[m.user_id] || 0;
    const share = memberShare[m.user_id] || 0;
    const net = rawBalances[m.user_id] || 0;
    return {
      name: m.user.name,
      phone: m.user.is_guest ? 'Unverified guest' : m.user.phoneNumber,
      paid: Math.round(paid * 100) / 100,
      share: Math.round(share * 100) / 100,
      net: Math.round(net * 100) / 100
    };
  });

  const debts = simplifyDebts(rawBalances).map(s => ({
    fromName: allMembers.find(m => m.user_id === s.fromUser)?.user.name || 'Former member',
    toName: allMembers.find(m => m.user_id === s.toUser)?.user.name || 'Former member',
    amount: s.amount
  }));
  return {
    group: { id: group.id, name: group.name },
    periodLabel,
    totalExpenses: Math.round(totalExpenses * 100) / 100,
    totalSettlements: Math.round(totalSettlements * 100) / 100,
    categoryBreakdown,
    memberBalances,
    expenses: expenses.map(e => ({
      id: e.id,
      date: e.created_at.toISOString().split('T')[0],
      description: e.description,
      category: e.category,
      splitType: e.split_type,
      paidByName: e.payer.name,
      amount: e.total_amount,
      splits: e.splits.map(sp => ({ name: sp.user.name, amount: sp.share_amount }))
    })),
    settlements: settlements.map(s => ({
      id: s.id,
      date: s.created_at.toISOString().split('T')[0],
      fromName: s.from.name,
      toName: s.to.name,
      amount: s.amount
    })),
    simplifiedDebts: debts
  };
}

/** Generates CSV string (Excel-ready with UTF-8 BOM) */
export function generateCsvStatement(data: StatementData): string {
  const lines: string[] = [];
  const escape = (val: any) => {
    let value = String(val ?? '');
    if (/^[\s\u0000-\u001f]*[=+\-@]/.test(value) || /^[\t\r\n]/.test(value)) value = "'" + value;
    return '"' + value.replace(/"/g, '""') + '"';
  };

  // Header info
  lines.push(`SplitLedger - Group Statement`);
  lines.push(`Group,${escape(data.group.name)}`);
  lines.push(`Period,${escape(data.periodLabel)}`);
  lines.push(`Generated On,${escape(new Date().toLocaleDateString())}`);
  lines.push(`Total Expenses,INR ${data.totalExpenses}`);
  lines.push(`Total Settlements,INR ${data.totalSettlements}`);
  lines.push('');

  // Category Breakdown
  lines.push('--- CATEGORY BREAKDOWN ---');
  lines.push('Category,Amount (INR),Percentage');
  for (const [cat, amt] of Object.entries(data.categoryBreakdown)) {
    const pct = data.totalExpenses > 0 ? ((amt / data.totalExpenses) * 100).toFixed(1) : '0';
    lines.push(`${escape(cat)},${amt.toFixed(2)},${pct}%`);
  }
  lines.push('');

  // Member Balances
  lines.push('--- MEMBER BALANCES ---');
  lines.push('Member Name,Phone Number,Total Paid (INR),Total Share (INR),Net Balance (INR)');
  for (const m of data.memberBalances) {
    const netStatus = m.net >= 0 ? `+${m.net.toFixed(2)} (Gets Back)` : `${m.net.toFixed(2)} (Owes)`;
    lines.push(`${escape(m.name)},${escape(m.phone)},${m.paid.toFixed(2)},${m.share.toFixed(2)},${escape(netStatus)}`);
  }
  lines.push('');

  // Detailed Expense List
  lines.push('--- EXPENSE DETAILS ---');
  lines.push('Date,Description,Category,Split Type,Paid By,Total Amount (INR),Split Breakdown');
  for (const e of data.expenses) {
    const splitDetail = e.splits.map(s => `${s.name}: ${s.amount.toFixed(2)}`).join('; ');
    lines.push(`${escape(e.date)},${escape(e.description)},${escape(e.category)},${escape(e.splitType)},${escape(e.paidByName)},${e.amount.toFixed(2)},${escape(splitDetail)}`);
  }
  lines.push('');

  // Settlements
  lines.push('--- SETTLEMENTS RECORDED ---');
  lines.push('Date,From (Payer),To (Receiver),Amount (INR)');
  for (const s of data.settlements) {
    lines.push(`${escape(s.date)},${escape(s.fromName)},${escape(s.toName)},${s.amount.toFixed(2)}`);
  }
  lines.push('');

  // Simplified Debts
  if (data.simplifiedDebts.length > 0) {
    lines.push('--- RECOMMENDED SETTLEMENT TRANSACTIONS ---');
    lines.push('Debtor (Owes),Creditor (Gets),Amount (INR)');
    for (const d of data.simplifiedDebts) {
      lines.push(`${escape(d.fromName)},${escape(d.toName)},${d.amount.toFixed(2)}`);
    }
  }

  // Prepend UTF-8 BOM for Microsoft Excel compatibility
  return '\uFEFF' + lines.join('\r\n');
}

/** Generates clean PDF document stream */
export function generatePdfStatement(data: StatementData, res: any): void {
  const doc = new PDFDocument({ margin: 40, size: 'A4' });
  doc.pipe(res);

  // Title & Header
  doc.fillColor('#1E293B').fontSize(22).font('Helvetica-Bold').text('SplitLedger Expense Statement', { align: 'left' });
  doc.moveDown(0.2);
  doc.fillColor('#64748B').fontSize(11).font('Helvetica').text(`Group: ${data.group.name}   |   Period: ${data.periodLabel}   |   Generated: ${new Date().toLocaleDateString()}`);
  doc.moveDown(0.8);

  // Divider
  doc.strokeColor('#CBD5E1').lineWidth(1).moveTo(40, doc.y).lineTo(555, doc.y).stroke();
  doc.moveDown(1);

  // Summary Metrics Box
  const boxTop = doc.y;
  doc.rect(40, boxTop, 515, 60).fillAndStroke('#F8FAFC', '#E2E8F0');
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(12);
  doc.text(`Total Group Spending: INR ${data.totalExpenses.toLocaleString('en-IN')}`, 55, boxTop + 14);
  doc.fillColor('#64748B').font('Helvetica').fontSize(10);
  doc.text(`Total Expenses Recorded: ${data.expenses.length}   |   Total Settlements: INR ${data.totalSettlements.toLocaleString('en-IN')}`, 55, boxTop + 34);

  doc.y = boxTop + 75;
  doc.moveDown(0.5);

  // Member Summary Table
  doc.fillColor('#1E293B').font('Helvetica-Bold').fontSize(14).text('Member Balance Summary');
  doc.moveDown(0.3);

  // Table header
  const tableTop = doc.y;
  doc.rect(40, tableTop, 515, 20).fill('#F1F5F9');
  doc.fillColor('#334155').font('Helvetica-Bold').fontSize(9);
  doc.text('Member', 50, tableTop + 5);
  doc.text('Total Paid', 200, tableTop + 5);
  doc.text('Total Share', 300, tableTop + 5);
  doc.text('Net Balance', 430, tableTop + 5);

  let curY = tableTop + 24;
  doc.font('Helvetica').fontSize(9);
  for (const m of data.memberBalances) {
    if (curY > 750) {
      doc.addPage();
      curY = 50;
    }
    const isCredit = m.net >= 0;
    doc.fillColor('#0F172A').text(m.name, 50, curY);
    doc.fillColor('#475569').text(`INR ${m.paid.toFixed(2)}`, 200, curY);
    doc.fillColor('#475569').text(`INR ${m.share.toFixed(2)}`, 300, curY);
    doc.fillColor(isCredit ? '#16A34A' : '#DC2626')
      .font('Helvetica-Bold')
      .text(isCredit ? `+INR ${m.net.toFixed(2)}` : `-INR ${Math.abs(m.net).toFixed(2)}`, 430, curY);
    doc.font('Helvetica');
    curY += 18;
  }

  doc.y = curY + 10;
  doc.moveDown(0.5);

  // Category Breakdown
  if (Object.keys(data.categoryBreakdown).length > 0) {
    if (doc.y > 680) doc.addPage();
    doc.fillColor('#1E293B').font('Helvetica-Bold').fontSize(14).text('Spending by Category');
    doc.moveDown(0.3);
    const catTop = doc.y;
    doc.rect(40, catTop, 515, 20).fill('#F1F5F9');
    doc.fillColor('#334155').font('Helvetica-Bold').fontSize(9);
    doc.text('Category', 50, catTop + 5);
    doc.text('Amount (INR)', 250, catTop + 5);
    doc.text('% of Total', 430, catTop + 5);

    let catY = catTop + 24;
    doc.font('Helvetica').fontSize(9);
    for (const [cat, amt] of Object.entries(data.categoryBreakdown)) {
      if (catY > 750) {
        doc.addPage();
        catY = 50;
      }
      const pct = data.totalExpenses > 0 ? ((amt / data.totalExpenses) * 100).toFixed(1) : '0';
      doc.fillColor('#0F172A').text(cat, 50, catY);
      doc.fillColor('#475569').text(`INR ${amt.toFixed(2)}`, 250, catY);
      doc.fillColor('#475569').text(`${pct}%`, 430, catY);
      catY += 18;
    }
    doc.y = catY + 10;
    doc.moveDown(0.5);
  }

  // Simplified Settlements Needed
  if (data.simplifiedDebts.length > 0) {
    if (doc.y > 680) doc.addPage();
    doc.fillColor('#1E293B').font('Helvetica-Bold').fontSize(14).text('Recommended Settlements to Clear Debts');
    doc.moveDown(0.3);
    doc.font('Helvetica').fontSize(9);
    for (const d of data.simplifiedDebts) {
      if (doc.y > 750) doc.addPage();
      doc.fillColor('#0F172A').text(`•  ${d.fromName} owes ${d.toName}: INR ${d.amount.toFixed(2)}`, { indent: 10 });
      doc.moveDown(0.2);
    }
    doc.moveDown(0.8);
  }

  // Itemized Expense List
  if (data.expenses.length > 0) {
    if (doc.y > 650) doc.addPage();
    doc.fillColor('#1E293B').font('Helvetica-Bold').fontSize(14).text('Itemized Expense History');
    doc.moveDown(0.3);
    const expTop = doc.y;
    doc.rect(40, expTop, 515, 20).fill('#F1F5F9');
    doc.fillColor('#334155').font('Helvetica-Bold').fontSize(9);
    doc.text('Date', 50, expTop + 5);
    doc.text('Description', 120, expTop + 5);
    doc.text('Category', 260, expTop + 5);
    doc.text('Paid By', 360, expTop + 5);
    doc.text('Amount', 470, expTop + 5);

    let expY = expTop + 24;
    doc.font('Helvetica').fontSize(8.5);
    for (const e of data.expenses) {
      if (expY > 740) {
        doc.addPage();
        expY = 50;
      }
      doc.fillColor('#64748B').text(e.date, 50, expY);
      doc.fillColor('#0F172A').text(e.description.substring(0, 24), 120, expY);
      doc.fillColor('#475569').text(e.category, 260, expY);
      doc.fillColor('#475569').text(e.paidByName, 360, expY);
      doc.fillColor('#0F172A').font('Helvetica-Bold').text(`INR ${e.amount.toFixed(2)}`, 470, expY);
      doc.font('Helvetica');
      expY += 18;
    }
  }

  // Footer / Page numbers
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.fillColor('#94A3B8').fontSize(8).text(
      `SplitLedger Automated Report — Page ${i + 1} of ${range.count}`,
      40,
      800,
      { align: 'center', width: 515 }
    );
  }

  doc.end();
}
