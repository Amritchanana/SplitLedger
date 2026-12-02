import 'dotenv/config';
import { randomUUID, randomInt } from 'crypto';
import { prisma, redis } from '../src/db';
import { recordSettlement } from '../src/services/ledgerService';
import { createVerification, consumeVerification, issueSession, revokeSession, sessionUser } from '../src/services/sessionService';
import { getStatementData, generateCsvStatement } from '../src/services/statementService';
import { app } from '../src/index';
import { createGuest } from '../src/services/guestService';
import type { Server } from 'http';

describe.skipIf(process.env.RUN_DB_TESTS !== '1')('real PostgreSQL / Redis / HTTP integration', () => {
  let groupId: string, users: any[], server: Server, base: string;
  let cookie = '', challengeId = '', phoneNumber = '';
  beforeAll(async () => {
    if (!redis.isOpen) await redis.connect();
    const prefix = '99' + randomInt(100000000, 999999999);
    users = await Promise.all(['Amrit', 'Rohan', 'Vatsal'].map((name, index) => prisma.user.create({ data: { name: 'TEST-' + name, phoneNumber: prefix + index, password: 'FAKE_TEST_HASH_NEVER_EXPOSE', verified_at: new Date() } })));
    phoneNumber = users[0].phoneNumber;
    const group = await prisma.group.create({ data: { name: 'TEST-' + randomUUID(), created_by: users[0].id, members: { create: users.map(user => ({ user_id: user.id })) } } });
    groupId = group.id;
    await prisma.expense.create({ data: { group_id: groupId, paid_by: users[0].id, total_amount: 520, description: '=1+1', split_type: 'DISH_COUNT', splits: { create: users.map((user, index) => ({ user_id: user.id, share_amount: index === 0 ? 260 : 130, share_units: index === 0 ? 2 : 1 })) } } });
    await new Promise<void>(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
    base = 'http://127.0.0.1:' + (server.address() as any).port;
    await issueSession({ headers: {} } as any, { cookie: (_name: string, token: string) => { cookie = 'splitledger_session=' + token; } } as any, users[0].id);
  });
  afterAll(async () => {
    if (server) await new Promise<void>(resolve => server.close(() => resolve()));
    if (cookie) await revokeSession({ headers: { cookie } } as any);
    if (challengeId) await redis.del('verify:' + challengeId);
    if (phoneNumber) await redis.del('verify-cooldown:' + phoneNumber);
    if (phoneNumber) await redis.del('verify-daily:' + phoneNumber);
    let guestIds: string[] = [];
    if (groupId) {
      guestIds = (await prisma.user.findMany({ where: { guest_key: { startsWith: groupId + ':' } }, select: { id: true } })).map(u => u.id);
      await prisma.expenseSplit.deleteMany({ where: { expense: { group_id: groupId } } });
      await prisma.expense.deleteMany({ where: { group_id: groupId } });
      await prisma.settlement.deleteMany({ where: { group_id: groupId } });
      await prisma.groupMember.deleteMany({ where: { group_id: groupId } });
      await prisma.group.delete({ where: { id: groupId } });
    }
    if (users) await prisma.user.deleteMany({ where: { id: { in: users.map(u => u.id) } } });
    if (guestIds.length) await prisma.user.deleteMany({ where: { id: { in: guestIds } } });
    if (redis.isOpen) await redis.quit();
    await prisma.$disconnect();
  });
  it('rejects public WhatsApp controls and cross-origin writes', async () => {
    expect((await fetch(base + '/api/whatsapp/status')).status).toBe(401);
    expect((await fetch(base + '/api/whatsapp/status', { headers: { cookie } })).status).toBe(403);
    expect((await fetch(base + '/api/groups', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example', 'X-SplitLedger-Client': 'web', cookie }, body: '{}' })).status).toBe(403);
  });
  it('does not expose nested password hashes through group or expense routes', async () => {
    for (const route of ['/api/groups', '/api/groups/' + groupId + '/expenses']) {
      const result = await fetch(base + route, { headers: { cookie } }); expect(result.status).toBe(200);
      const body = await result.text(); expect(body).not.toContain('FAKE_TEST_HASH'); expect(body).not.toContain('"password"');
    }
  });
  it('keeps departed members in historical statements and neutralizes CSV formulas', async () => {
    await prisma.groupMember.update({ where: { group_id_user_id: { group_id: groupId, user_id: users[2].id } }, data: { active: false } });
    const statement = await getStatementData(groupId);
    expect(statement!.memberBalances.find(m => m.phone === users[2].phoneNumber)?.net).toBe(-130);
    expect(generateCsvStatement(statement!)).toContain('"\'=1+1"');
  });
  it('computes analytics with database aggregates and correct personal balances', async () => {
    const result = await fetch(base + '/api/groups/' + groupId + '/analytics', { headers: { cookie } });
    expect(result.status).toBe(200);
    const data = await result.json();
    expect(data.totalSpent).toBe(520); expect(data.personalSpent).toBe(260); expect(data.netBalance).toBe(260); expect(data.expenseCount).toBe(1);
    expect(data.spendByMember.map((m: any) => m.amount).sort((a: number, b: number) => a - b)).toEqual([130, 130, 260]);
  });
  it('serializes racing payments so the same debt cannot be paid twice', async () => {
    const outcomes = await Promise.allSettled([recordSettlement(groupId, users[1].id, users[0].id, 130, randomUUID()), recordSettlement(groupId, users[1].id, users[0].id, 130, randomUUID())]);
    expect(outcomes.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(await prisma.settlement.count({ where: { group_id: groupId } })).toBe(1);
  });
  it('creates chat-scoped guest IDs that cannot collide with phone accounts', async () => {
    const guest = await createGuest(groupId, 'Unverified Test Guest');
    const again = await createGuest(groupId, 'unverified test guest');
    expect(guest.id).toBe(again.id); expect(guest.is_guest).toBe(true); expect(guest.phoneNumber).toMatch(/^guest:/); expect(guest.password).toBeNull();
    await prisma.expense.create({ data: { group_id: groupId, paid_by: users[0].id, total_amount: 120, description: 'Guest test', split_type: 'EQUAL', splits: { create: { user_id: guest.id, share_amount: 120 } } } });
    await expect(recordSettlement(groupId, guest.id, users[0].id, 120, randomUUID(), users[1].id)).rejects.toMatchObject({ status: 403 });
    const payment = await recordSettlement(groupId, guest.id, users[0].id, 120, randomUUID(), users[0].id);
    expect(payment.recorded_by).toBe(users[0].id);
  });
  it('consumes a phone-bound code once and revokes sessions on logout', async () => {
    let code = '';
    challengeId = await createVerification(phoneNumber, async (_phone, value) => { code = value; });
    await expect(consumeVerification(users[1].phoneNumber, challengeId, code)).rejects.toMatchObject({ status: 400 });
    await consumeVerification(phoneNumber, challengeId, code);
    await expect(consumeVerification(phoneNumber, challengeId, code)).rejects.toMatchObject({ status: 400 });
    expect(await sessionUser({ headers: { cookie } } as any)).toBe(users[0].id);
    await revokeSession({ headers: { cookie } } as any);
    expect(await sessionUser({ headers: { cookie } } as any)).toBeNull();
  });
});
