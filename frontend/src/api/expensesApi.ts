import { apiFetch, apiList, apiResponse, idempotencyKey } from './apiClient';

export interface Expense {
  id: string;
  description: string;
  category?: string;
  total_amount: number;
  split_type: string;
  created_at: string;
  payer: { id: string; name: string; is_guest?: boolean };
  splits: { user_id: string; share_amount: number; share_units?: number | null; user: { id: string; name: string; is_guest?: boolean } }[];
}

export interface BalanceResult {
  fromUserId: string;
  fromIsGuest?: boolean;
  fromUser: string;
  toUserId: string;
  toUser: string;
  amount: number;
}

export interface SettlementHistory {
  id: string;
  amount: number;
  created_at: string;
  fromUser: string;
  toUser: string;
}

export interface Analytics {
  spendOverTime: { date: string; amount: number }[];
  spendByMember: { id: string; name: string; amount: number }[];
  spendByCategory: { category: string; amount: number }[];
  totalSpent: number;
  personalSpent: number;
  netBalance: number;
  expenseCount: number;
  totalReceived: number;
}

export interface CreateExpenseInput {
  total_amount: number;
  description: string;
  category?: string;
  split_type: string;
  splits: { userId: string; shareUnits?: number }[];
}

export const getExpenses = (groupId: string): Promise<Expense[]> =>
  apiList<Expense>(`/groups/${groupId}/expenses`);

const writeKeys = new Map<string, string>();
async function writeLedger<T>(path: string, data: unknown): Promise<T> {
  const signature = path + JSON.stringify(data);
  const key = writeKeys.get(signature) || idempotencyKey();
  if (writeKeys.size > 100) writeKeys.clear();
  writeKeys.set(signature, key);
  const result = await apiFetch<T>(path, { method: 'POST', headers: { 'Idempotency-Key': key }, body: JSON.stringify(data) });
  writeKeys.delete(signature);
  return result;
}
export const createExpense = (groupId: string, data: CreateExpenseInput): Promise<Expense> =>
  writeLedger<Expense>(`/groups/${groupId}/expenses`, data);

export const updateExpense = (groupId: string, expenseId: string, data: CreateExpenseInput): Promise<Expense> =>
  apiFetch<Expense>(`/groups/${groupId}/expenses/${expenseId}`, { method: 'PUT', body: JSON.stringify(data) });

export const getBalances = (groupId: string): Promise<{ balances: Record<string, number>; settlements: BalanceResult[] }> =>
  apiFetch(`/groups/${groupId}/balances`);

export const settleBalance = (groupId: string, fromUserId: string, toUserId: string, amount: number) =>
  writeLedger(`/groups/${groupId}/settle`, { fromUserId, toUserId, amount });

export const getSettlementHistory = (groupId: string): Promise<SettlementHistory[]> =>
  apiList<SettlementHistory>(`/groups/${groupId}/settlements`);

export const getAnalytics = (groupId: string): Promise<Analytics> =>
  apiFetch<Analytics>(`/groups/${groupId}/analytics`);

export async function downloadStatement(
  groupId: string,
  format: 'pdf' | 'excel' | 'csv' = 'pdf',
  month?: string
): Promise<void> {
  const query = new URLSearchParams();
  query.set('format', format);
  if (month) query.set('month', month);

  const res = await apiResponse(`/groups/${groupId}/statement?${query.toString()}`);
  const blob = await res.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const ext = format === 'excel' || format === 'csv' ? 'csv' : 'pdf';
  a.download = `statement-${month || 'all-time'}.${ext}`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(url);
}
