vi.mock('../src/db', () => ({ prisma: { user: { upsert: vi.fn() }, group: { upsert: vi.fn() }, groupMember: { upsert: vi.fn(), updateMany: vi.fn(), findMany: vi.fn() }, expense: { findUnique: vi.fn(), create: vi.fn(), findMany: vi.fn() }, settlement: { findMany: vi.fn() }, $transaction: vi.fn() } }));
vi.mock('../src/services/whatsappState', () => ({
  BotState: { IDLE: 'IDLE', WAITING_FOR_PAYER_INCLUSION: 'WAITING_FOR_PAYER_INCLUSION', WAITING_FOR_SPLIT_TYPE: 'WAITING_FOR_SPLIT_TYPE', WAITING_FOR_EQUAL_MEMBERS: 'WAITING_FOR_EQUAL_MEMBERS', WAITING_FOR_UNITS: 'WAITING_FOR_UNITS', WAITING_FOR_CONFIRMATION: 'WAITING_FOR_CONFIRMATION' },
  getState: vi.fn(), setState: vi.fn(), clearState: vi.fn()
}));
vi.mock('../src/services/nlpParser', () => ({ parseMessageWithLLM: vi.fn() }));
vi.mock('../src/services/guestService', () => ({ createGuest: vi.fn() }));
vi.mock('../src/services/ledgerService', async importOriginal => ({ ...await importOriginal<any>(), loadBalances: vi.fn() }));
import { createGuest } from '../src/services/guestService';
import { loadBalances, ledgerBalances } from '../src/services/ledgerService';
import { prisma } from '../src/db';
import { getState, setState, clearState } from '../src/services/whatsappState';
import { processIncomingMessage, payerIncluded, parseUnitAssignments, resolveAssignments } from '../src/controllers/webhook.controller';
import { calculateSplits, SplitType } from 'shared';

const members = ['Amrit', 'Rohan', 'Vatsal'].map((name, index) => ({ user_id: 'u' + index, active: true, user: { id: 'u' + index, name, phoneNumber: '91900000000' + index } }));
describe('complete WhatsApp bill conversation', () => {
  let state: any, reply: ReturnType<typeof vi.fn>, expenses: any[], currentMembers: any[];
  const oldOperator = process.env.WHATSAPP_OPERATOR_PHONE;
  beforeEach(() => {
    vi.clearAllMocks(); state = { state: 'IDLE' }; expenses = []; currentMembers = [...members]; reply = vi.fn().mockResolvedValue(undefined);
    process.env.WHATSAPP_OPERATOR_PHONE = members[0].user.phoneNumber;
    vi.mocked(getState).mockImplementation(async () => state);
    vi.mocked(setState).mockImplementation(async (_chat, _user, next) => { state = next; });
    vi.mocked(clearState).mockImplementation(async () => { state = { state: 'IDLE' }; });
    vi.mocked(prisma.user.upsert).mockImplementation(async (args: any) => members.find(m => m.user.phoneNumber === args.where.phoneNumber)!.user as any);
    vi.mocked(prisma.group.upsert).mockResolvedValue({ id: 'g1' } as any);
    vi.mocked(prisma.groupMember.findMany).mockImplementation(async () => currentMembers as any);
    vi.mocked(createGuest).mockImplementation(async (_group, name) => {
      const user = { id: 'guest-' + name, name, phoneNumber: 'guest:non-routable-' + name, is_guest: true };
      currentMembers.push({ user_id: user.id, active: true, user }); return user as any;
    });
    vi.mocked(prisma.$transaction).mockImplementation(async (callback: any) => callback(prisma));
    vi.mocked(prisma.expense.findUnique).mockImplementation(async ({ where }: any) => expenses.find(e => e.request_key === where.group_id_request_key.request_key) || null);
    vi.mocked(prisma.expense.create).mockImplementation(async ({ data }: any) => {
      const expense = { ...data, splits: data.splits.create }; expenses.push(expense); return expense;
    });
    vi.mocked(prisma.expense.findMany).mockImplementation(async () => expenses as any);
    vi.mocked(prisma.settlement.findMany).mockResolvedValue([]);
    vi.mocked(loadBalances).mockImplementation(async () => ledgerBalances(expenses, []));
  });
  afterEach(() => { if (oldOperator === undefined) delete process.env.WHATSAPP_OPERATOR_PHONE; else process.env.WHATSAPP_OPERATOR_PHONE = oldOperator; });
  const send = (body: string) => processIncomingMessage(members[0].user.phoneNumber, body, 'Amrit', 'test@g.us', reply, members.map(m => ({ phone: m.user.phoneNumber, name: m.user.name })), 'Breakfast', { senderId: 'sender', membersComplete: true });
  it('previews 520 as 260 / 130 / 130, then records it only on confirmation', async () => {
    await send('@bot split 520 of breakfast'); await send('yes'); await send('2'); await send('amrit 2 rohan 1 vatsal 1');
    expect(prisma.expense.create).not.toHaveBeenCalled();
    const preview = reply.mock.calls.at(-1)![0];
    expect(preview).toContain('Amrit: ₹260.00'); expect(preview).toContain('Rohan: ₹130.00'); expect(preview).toContain('Vatsal: ₹130.00');
    await send('confirm');
    expect(prisma.expense.create).toHaveBeenCalledTimes(1);
    expect(expenses[0].splits).toEqual([{ user_id: 'u0', share_amount: 260, share_units: 2 }, { user_id: 'u1', share_amount: 130, share_units: 1 }, { user_id: 'u2', share_amount: 130, share_units: 1 }]);
    expect(reply.mock.calls.at(-1)![0]).toContain('Rohan owes Amrit ₹130.00');
  });
  it('rejects any unresolved name instead of assigning the full bill to Amrit', async () => {
    await send('@bot split 520 breakfast'); await send('yes'); await send('2'); await send('amrit 2 unknown 1 vatsal 1');
    expect(reply.mock.calls.at(-1)![0]).toContain('Unknown or ambiguous'); expect(prisma.expense.create).not.toHaveBeenCalled();
    expect(state.state).toBe('WAITING_FOR_UNITS');
    expect(createGuest).not.toHaveBeenCalled();
  });
  it('creates labeled, non-routable guests only for unknown names in a one-to-one chat', async () => {
    currentMembers = [members[0]];
    const direct = (body: string) => processIncomingMessage(members[0].user.phoneNumber, body, 'Amrit', 'personal@lid', reply, [], undefined, { senderId: 'sender' });
    await direct('@bot split 520 breakfast'); await direct('yes'); await direct('2'); await direct('amrit 2 rohan 1 vatsal 1');
    expect(createGuest).toHaveBeenCalledTimes(2);
    expect(reply.mock.calls.at(-1)![0]).toContain('rohan (unverified guest): ₹130.00');
    expect(reply.mock.calls.at(-1)![0]).toContain('vatsal (unverified guest): ₹130.00');
    expect(prisma.expense.create).not.toHaveBeenCalled();
    await direct('confirm'); expect(expenses[0].splits.map((s: any) => s.share_amount)).toEqual([260, 130, 130]);
  });
  it('performs no database side effects for ordinary chat', async () => {
    await send('Hanji'); expect(prisma.user.upsert).not.toHaveBeenCalled(); expect(prisma.group.upsert).not.toHaveBeenCalled();
  });
  it('preserves every newline or comma separated dish assignment', () => {
    const inputs = resolveAssignments(parseUnitAssignments('Amrit 2\nRohan 1\nVatsal 1'), members, true, 'u0');
    expect(calculateSplits(520, SplitType.DISH_COUNT, inputs).map(s => s.amountOwed)).toEqual([260, 130, 130]);
  });
  it('rejects ambiguous first names', () => {
    expect(() => resolveAssignments({ rohan: 1 }, [...members, { user: { id: 'extra', name: 'Rohan Sharma', phoneNumber: '919111111111' }, active: true }])).toThrow('ambiguous');
  });
  it('treats not included as No and enforces that choice for units', () => {
    expect(payerIncluded('not included')).toBe(false);
    expect(() => resolveAssignments({ amrit: 2, rohan: 1 }, members, false, 'u0')).toThrow('excluded');
  });
});
