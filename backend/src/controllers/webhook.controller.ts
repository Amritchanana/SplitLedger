import { randomUUID } from 'crypto';
import { getState, setState, clearState, BotState, ConversationState } from '../services/whatsappState';
import { prisma } from '../db';
import { calculateSplits, simplifyDebts, moneyToCents, SplitType, SplitInput } from 'shared';
import { parseMessageWithLLM } from '../services/nlpParser';
import { loadBalances, recordSettlement, serializable } from '../services/ledgerService';
import { HttpError } from '../utils/http';
import { createGuest } from '../services/guestService';

type Member = { user_id?: string; active?: boolean; alias?: string | null; user: { id: string; name: string; phoneNumber: string; is_guest?: boolean } };
export interface IncomingContext { senderId?: string; messageId?: string; membersComplete?: boolean; }
export const stripBot = (value: string) => value.trim().replace(/(^|\s)@bot\b/gi, ' ').replace(/^\/(?:bot\s+)?/i, '').trim();
export const normalizeName = (value: string) => value.normalize('NFKC').toLocaleLowerCase().replace(/^@/, '').replace(/[^\p{L}\p{M}\p{N}]/gu, '');
export function findMemberInList<T extends Member>(value: string, members: T[]): T | null {
  if (typeof value !== 'string') return null;
  const norm = normalizeName(value);
  if (!norm || norm === 'bot' || (/^\d+$/.test(norm) && norm.length < 8)) return null;
  const active = members.filter(m => m.active !== false);
  let matches = active.filter(m => [m.alias || '', m.user.name, m.user.phoneNumber].some(v => normalizeName(v) === norm));
  if (!/^\d+$/.test(norm) && !value.trim().includes(' ')) {
    matches = [...new Set([...matches, ...active.filter(m => normalizeName((m.alias || m.user.name).split(/\s+/)[0]) === norm)])];
  }
  if (!matches.length) matches = /^\d{8,15}$/.test(norm)
    ? active.filter(m => m.user.phoneNumber.endsWith(norm))
    : active.filter(m => normalizeName((m.alias || m.user.name).split(/\s+/)[0]) === norm);
  return matches.length === 1 ? matches[0] : null;
}
export function parseMemberNames(value: string): string[] {
  const cleaned = stripBot(value);
  const tags = [...cleaned.matchAll(/@([\p{L}\p{M}\p{N}_]+)/gu)].map(m => m[1].toLowerCase());
  return tags.length ? tags : cleaned.split(/,|\band\b/i).map(v => v.trim().toLowerCase()).filter(Boolean);
}
export function parseUnitAssignments(value: string): Record<string, number> {
  const cleaned = stripBot(value);
  const assignments: Record<string, number> = Object.create(null);
  const regex = /@?([\p{L}\p{M}_][\p{L}\p{M}\p{N}_]*(?:[ \t]+[\p{L}\p{M}_][\p{L}\p{M}_]*)*)[ \t]*[:=]?[ \t]*(-?\d+(?:\.\d+)?)(?:[ \t]*(?:plates?|units?|%))?/gu;
  let remaining = cleaned;
  for (const match of cleaned.matchAll(regex)) {
    const name = match[1].trim().toLowerCase();
    if (name === 'bot') continue;
    if (Object.hasOwn(assignments, name)) throw new HttpError(400, 'Each person must appear only once');
    const units = Number(match[2]);
    if (!Number.isFinite(units) || units < 0) throw new HttpError(400, 'Units must be non-negative');
    assignments[name] = units;
    remaining = remaining.replace(match[0], '');
  }
  if (remaining.replace(/[\s,;]+/g, '')) throw new HttpError(400, 'Use name value for every person, for example: Amrit 2, Rohan 1, Vatsal 1');
  return assignments;
}
export function resolveAssignments(assignments: Record<string, number>, members: Member[], included?: boolean, payerId?: string): SplitInput[] {
  const result: SplitInput[] = [];
  for (const [name, shareUnits] of Object.entries(assignments)) {
    const member = findMemberInList(name, members);
    if (!member) throw new HttpError(400, 'Unknown or ambiguous member "' + name + '". Check all group names first.');
    if (result.some(r => r.userId === member.user.id)) throw new HttpError(400, 'The same member was assigned more than once');
    if (included === false && member.user.id === payerId) throw new HttpError(400, 'You excluded the payer. Remove their assignment, or cancel and restart.');
    result.push({ userId: member.user.id, shareUnits });
  }
  if (!result.length) throw new HttpError(400, 'Enter at least one named participant');
  if (included && payerId && !result.some(r => r.userId === payerId)) throw new HttpError(400, 'You included the payer. Specify their units too.');
  return result;
}
export function parseSplitCommand(value: string): { amount: number; description: string } | null {
  const match = stripBot(value).match(/^split\s+([\d,]+(?:\.\d+)?)(?:\s+(?:at|of|for|on)\s+(.+?)|\s+(.+?))?$/i);
  if (!match) return null;
  const amount = Number(match[1].replace(/,/g, ''));
  try { if (moneyToCents(amount) <= 0) return null; } catch { return null; }
  return { amount, description: (match[2] || match[3] || 'Expense').trim().slice(0, 500) };
}
export function payerIncluded(value: string): boolean | null {
  if (/^(no|n|nahi|not included|false|not me|i am not included)$/i.test(value.trim())) return false;
  if (/^(yes|y|yeah|ha|haan|included|true|me too|i am included)$/i.test(value.trim())) return true;
  return null;
}
export async function formatBalanceSummary(groupId: string): Promise<string> {
  const [balances, members] = await Promise.all([
    loadBalances(groupId),
    prisma.groupMember.findMany({ where: { group_id: groupId }, include: { user: true } })
  ]);
  const names = new Map(members.map(m => [m.user_id, (m.alias || m.user.name) + (m.user.is_guest ? ' (unverified guest)' : '')]));
  const settlements = simplifyDebts(balances);
  return settlements.length ? settlements.map(s => (names.get(s.fromUser) || 'Former member') + ' owes ' + (names.get(s.toUser) || 'Former member') + ' ₹' + s.amount.toFixed(2)).join('\n') : 'All settled up!';
}
export async function processIncomingMessage(senderPhone: string, msgBody: string, contactName: string, chatId: string,
  reply: (text: string) => Promise<void>, participants: Array<{ phone: string; name: string }> = [], chatName?: string, context: IncomingContext = {}): Promise<void> {
  if (!/^[1-9]\d{7,14}$/.test(senderPhone) || msgBody.length > 4000) return;
  const stateId = context.senderId || senderPhone;
  const state = await getState(chatId, stateId);
  const command = stripBot(msgBody), lower = command.toLowerCase();
  if (state.state === BotState.IDLE && !/(^|\s)@bot\b/i.test(msgBody) && !/^\/(bot|split|balance|settle|help|cancel|confirm)\b/i.test(msgBody)) return;
  if (/^(cancel|exit|end)$/i.test(command)) { await clearState(chatId, stateId); await reply('Conversation cancelled.'); return; }
  if (!context.membersComplete && chatId.endsWith('@g.us')) { await reply('Current WhatsApp group members could not be verified. Nothing was recorded. Reconnect the bot and retry.'); return; }
  const user = await prisma.user.upsert({ where: { phoneNumber: senderPhone }, update: {}, create: { phoneNumber: senderPhone, name: contactName || senderPhone, whatsapp_id: senderPhone } });
  const operatorPhone = process.env.WHATSAPP_OPERATOR_PHONE?.trim();
  if (chatId.endsWith('@g.us') && !operatorPhone) { await reply('Configure WHATSAPP_OPERATOR_PHONE before onboarding groups.'); return; }
  const owner = operatorPhone ? await prisma.user.upsert({ where: { phoneNumber: operatorPhone }, update: {}, create: { phoneNumber: operatorPhone, name: 'Bot operator' } }) : user;
  const group = await prisma.group.upsert({ where: { whatsapp_group_id: chatId }, update: { ...(chatName ? { name: chatName.slice(0, 100) } : {}), ...(chatId.endsWith('@g.us') ? { created_by: owner.id } : {}) },
    create: { name: chatName?.slice(0, 100) || 'Personal Chat', whatsapp_group_id: chatId, created_by: chatId.endsWith('@g.us') ? owner.id : user.id } });
  const groupId = group.id;
  await prisma.$transaction(async tx => {
    const activeIds: string[] = [];
    for (const participant of participants) {
      if (!/^[1-9]\d{7,14}$/.test(participant.phone)) continue;
      const member = await tx.user.upsert({ where: { phoneNumber: participant.phone }, update: {}, create: { phoneNumber: participant.phone, name: participant.name.slice(0, 80), whatsapp_id: participant.phone } });
      activeIds.push(member.id);
      await tx.groupMember.upsert({ where: { group_id_user_id: { group_id: groupId, user_id: member.id } }, update: { active: true }, create: { group_id: groupId, user_id: member.id } });
    }
    if (chatId.endsWith('@g.us') && !activeIds.includes(user.id)) throw new HttpError(403, 'Sender is not in the verified group member list');
    if (!chatId.endsWith('@g.us')) {
      activeIds.push(user.id);
      await tx.groupMember.upsert({ where: { group_id_user_id: { group_id: groupId, user_id: user.id } }, update: { active: true }, create: { group_id: groupId, user_id: user.id } });
    }
    if (context.membersComplete && chatId.endsWith('@g.us')) await tx.groupMember.updateMany({ where: { group_id: groupId, user_id: { notIn: activeIds } }, data: { active: false } });
  }, { timeout: 15000 });
  let members = await prisma.groupMember.findMany({ where: { group_id: groupId, active: true }, include: { user: true } });
  const ensureNamedMembers = async (names: string[]) => {
    if (chatId.endsWith('@g.us')) return;
    for (const name of names) {
      if (findMemberInList(name, members)) continue;
      const norm = normalizeName(name);
      if (members.some(m => normalizeName((m.alias || m.user.name).split(/\s+/)[0]) === norm)) throw new HttpError(400, 'Use the full name to distinguish members called ' + name);
      if (members.length >= 200) throw new HttpError(400, 'Group member limit reached');
      await createGuest(groupId, name);
      members = await prisma.groupMember.findMany({ where: { group_id: groupId, active: true }, include: { user: true } });
    }
  };
  const display = (id: string) => { const m = members.find(m => m.user_id === id); return (m?.alias || m?.user.name || 'Member') + (m?.user.is_guest ? ' (unverified guest)' : ''); };
  const save = (next: ConversationState) => setState(chatId, stateId, { ...next, groupId });
  const preview = async (next: ConversationState, inputs: SplitInput[]) => {
    let splits;
    try { splits = calculateSplits(next.expenseAmount!, next.splitType as SplitType, inputs); } catch (e: any) { throw new HttpError(400, e.message); }
    await save({ ...next, state: BotState.WAITING_FOR_CONFIRMATION, pendingSplits: inputs, requestKey: randomUUID() });
    await reply('Review: ₹' + next.expenseAmount!.toFixed(2) + ' for ' + next.expenseDesc + ', paid by ' + display(next.payerId!) + '.\n' +
      splits.map(s => display(s.userId) + ': ₹' + s.amountOwed.toFixed(2)).join('\n') + '\nReply confirm to record, or cancel. These are this expense’s shares, not the group’s cumulative debts.');
  };
  try {
    if (state.state !== BotState.IDLE && state.groupId !== groupId) { await clearState(chatId, stateId); await reply('Chat changed. Restart the split.'); return; }
    if (state.state === BotState.WAITING_FOR_CONFIRMATION) {
      if (lower !== 'confirm') { await reply('Reply confirm to record the preview, or cancel.'); return; }
      if (state.pendingSettlement) await recordSettlement(groupId, user.id, state.pendingSettlement.toUserId, state.pendingSettlement.amount, state.requestKey!);
      else {
        const inputs = state.pendingSplits!;
        const splits = calculateSplits(state.expenseAmount!, state.splitType as SplitType, inputs);
        await serializable(async tx => {
          if (await tx.expense.findUnique({ where: { group_id_request_key: { group_id: groupId, request_key: state.requestKey! } } })) return;
          const active = await tx.groupMember.findMany({ where: { group_id: groupId, active: true } });
          if (splits.some(s => !active.some(m => m.user_id === s.userId)) || !active.some(m => m.user_id === state.payerId)) throw new HttpError(409, 'Members changed. Cancel and restart.');
          await tx.expense.create({ data: { group_id: groupId, paid_by: state.payerId!, total_amount: state.expenseAmount!, description: state.expenseDesc!, split_type: state.splitType!, request_key: state.requestKey,
            splits: { create: splits.map(s => ({ user_id: s.userId, share_amount: s.amountOwed, share_units: inputs.find(i => i.userId === s.userId)?.shareUnits ?? null })) } } });
        });
      }
      await clearState(chatId, stateId);
      await reply('Recorded successfully.\n' + await formatBalanceSummary(groupId)); return;
    }
    if (state.state === BotState.WAITING_FOR_PAYER_INCLUSION) {
      const included = payerIncluded(command);
      if (included === null) { await reply('Are you included? Reply yes or no.'); return; }
      await save({ ...state, state: BotState.WAITING_FOR_SPLIT_TYPE, isPayerIncluded: included });
      await reply('Split type: 1 Equal, 2 Dish count, 3 Percentage, 4 Custom amounts'); return;
    }
    if (state.state === BotState.WAITING_FOR_SPLIT_TYPE) {
      const modes: Record<string, SplitType> = { '1': SplitType.EQUAL, equal: SplitType.EQUAL, '2': SplitType.DISH_COUNT, dish: SplitType.DISH_COUNT, 'dish count': SplitType.DISH_COUNT, '3': SplitType.PERCENTAGE, percentage: SplitType.PERCENTAGE, '4': SplitType.CUSTOM_AMOUNT, custom: SplitType.CUSTOM_AMOUNT };
      const splitType = modes[lower];
      if (!splitType) { await reply('Reply 1, 2, 3, or 4.'); return; }
      await save({ ...state, splitType, state: splitType === SplitType.EQUAL ? BotState.WAITING_FOR_EQUAL_MEMBERS : BotState.WAITING_FOR_UNITS });
      await reply((splitType === SplitType.EQUAL ? 'Reply all, or comma-separated names.' : 'Enter all names and units, for example: Amrit 2, Rohan 1, Vatsal 1.') + '\nKnown members: ' + members.map(m => m.alias || m.user.name).join(', ')); return;
    }
    if (state.state === BotState.WAITING_FOR_UNITS) {
      const assignments = parseUnitAssignments(command);
      await ensureNamedMembers(Object.keys(assignments));
      await preview(state, resolveAssignments(assignments, members, state.isPayerIncluded, state.payerId)); return;
    }
    if (state.state === BotState.WAITING_FOR_EQUAL_MEMBERS) {
      if (!['all', 'everyone'].includes(lower)) await ensureNamedMembers(parseMemberNames(command));
      const selected = ['all', 'everyone'].includes(lower) ? members : parseMemberNames(command).map(name => {
        const member = findMemberInList(name, members);
        if (!member) throw new HttpError(400, 'Unknown or ambiguous member "' + name + '"');
        return member;
      });
      const ids = new Set(selected.map(m => m.user.id));
      if (state.isPayerIncluded) ids.add(state.payerId!); else ids.delete(state.payerId!);
      await preview(state, [...ids].map(userId => ({ userId }))); return;
    }
    if (lower === 'help') { await reply('Start: @bot split 520 for breakfast\nBalance: /balance\nRecord a payment: /settle Name 130\nReview each preview and reply confirm. Use cancel to stop.'); return; }
    if (lower === 'balance') { await reply(await formatBalanceSummary(groupId)); return; }
    const split = parseSplitCommand(msgBody);
    if (split) {
      await save({ state: BotState.WAITING_FOR_PAYER_INCLUSION, expenseAmount: split.amount, expenseDesc: split.description, payerId: user.id, payerName: user.name });
      await reply('₹' + split.amount.toFixed(2) + ' for ' + split.description + '. Are you included? Reply yes or no.'); return;
    }
    const settlement = command.match(/^settle\s+@?(.+?)\s+(\d+(?:\.\d{1,2})?)$/i);
    const intent = settlement ? null : await parseMessageWithLLM(command, user.name, members.map(m => m.alias || m.user.name));
    if (intent?.intent === 'BALANCE') { await reply(await formatBalanceSummary(groupId)); return; }
    if (intent?.intent === 'HELP') { await reply('Try @bot split 520 for breakfast, then choose the split type.'); return; }
    if (settlement || intent?.intent === 'SETTLE' && intent.settlement) {
      const target = findMemberInList(settlement?.[1] || intent!.settlement!.toUser, members);
      if (!target || target.user.id === user.id) throw new HttpError(400, 'Choose a different, unambiguous recipient');
      const amount = settlement ? Number(settlement[2]) : intent!.settlement!.amount;
      if (moneyToCents(amount) <= 0) throw new HttpError(400, 'Amount must be positive');
      await save({ state: BotState.WAITING_FOR_CONFIRMATION, pendingSettlement: { toUserId: target.user.id, amount }, requestKey: randomUUID() });
      await reply('Record your payment of ₹' + amount.toFixed(2) + ' to ' + display(target.user.id) + '? Reply confirm or cancel. This records a payment; it does not transfer money.'); return;
    }
    if (intent?.intent === 'EXPENSE' && intent.expense && !intent.missingInformation && intent.confidence >= 0.8) {
      const exp = intent.expense;
      await ensureNamedMembers(exp.participants.map(p => p.name));
      const payer = findMemberInList(exp.payerName || user.name, members);
      if (!payer) throw new HttpError(400, 'Payer is unknown or ambiguous');
      if (payer.user.id !== user.id && group.created_by !== user.id) throw new HttpError(403, 'Only the group owner may record an expense paid by someone else');
      const chosen = exp.isAllMembers ? members : exp.participants.map(p => {
        const m = findMemberInList(p.name, members);
        if (!m) throw new HttpError(400, 'Unknown or ambiguous member "' + p.name + '"');
        return m;
      });
      let ids = [...new Set(chosen.map(m => m.user.id))];
      if (exp.isPayerIncluded) { if (!ids.includes(payer.user.id)) ids.push(payer.user.id); } else ids = ids.filter(id => id !== payer.user.id);
      const inputs = ids.map(userId => ({ userId, shareUnits: exp.participants.find(p => findMemberInList(p.name, members)?.user.id === userId)?.shareUnits ?? undefined }));
      await preview({ state: BotState.WAITING_FOR_CONFIRMATION, expenseAmount: exp.totalAmount, expenseDesc: exp.description, payerId: payer.user.id, splitType: exp.splitType }, inputs); return;
    }
    await reply('I could not safely identify a complete expense. Try @bot split 520 for breakfast, or /help.');
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    await reply(error.message + '\nNo new expense or payment was recorded. Correct the values or cancel.');
  }
}
