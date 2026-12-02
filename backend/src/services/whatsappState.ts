import { redis } from '../db';

export enum BotState {
  IDLE = 'IDLE',
  WAITING_FOR_PAYER_INCLUSION = 'WAITING_FOR_PAYER_INCLUSION',
  WAITING_FOR_SPLIT_TYPE = 'WAITING_FOR_SPLIT_TYPE',
  WAITING_FOR_EQUAL_MEMBERS = 'WAITING_FOR_EQUAL_MEMBERS',
  WAITING_FOR_UNITS = 'WAITING_FOR_UNITS',
  WAITING_FOR_CONFIRMATION = 'WAITING_FOR_CONFIRMATION'
}

export interface ConversationState {
  state: BotState;
  expenseAmount?: number;
  expenseDesc?: string;
  splitType?: string;
  payerId?: string;
  payerName?: string;
  isPayerIncluded?: boolean;
  groupId?: string;
  mentionedUsers?: string[];
  requestKey?: string;
  pendingSplits?: Array<{ userId: string; shareUnits?: number }>;
  pendingSettlement?: { toUserId: string; amount: number };
}

function stateKey(chatId: string, userId: string) { return `bot_state:${chatId}:${userId}`; }

export async function getState(chatId: string, userId: string): Promise<ConversationState> {
  const data = await redis.get(stateKey(chatId, userId));
  if (data) {
    try { const state = JSON.parse(data); if (Object.values(BotState).includes(state.state)) return state; } catch { /* invalid/old cache */ }
    await redis.del(stateKey(chatId, userId));
  }
  return { state: BotState.IDLE };
}

export async function setState(chatId: string, userId: string, state: ConversationState): Promise<void> {
  await redis.set(stateKey(chatId, userId), JSON.stringify(state), {
    EX: 300 // 5 minutes timeout
  });
}

export async function clearState(chatId: string, userId: string): Promise<void> {
  await redis.del(stateKey(chatId, userId));
}

export async function claimMessage(messageId: string, token: string): Promise<boolean> {
  const result = await redis.set(`bot_message:${messageId}`, token, { EX: 120, NX: true });
  return result === 'OK';
}
export async function finishMessage(messageId: string, token: string, succeeded: boolean) {
  await redis.eval(`if redis.call('GET', KEYS[1]) == ARGV[1] then
    if ARGV[2] == '1' then redis.call('SET', KEYS[1], 'done', 'EX', 86400) else redis.call('DEL', KEYS[1]) end
    return 1 end return 0`, { keys: [`bot_message:${messageId}`], arguments: [token, succeeded ? '1' : '0'] });
}
