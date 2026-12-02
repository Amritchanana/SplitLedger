import { ReactElement, ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie,
  PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis
} from 'recharts';
import { CalendarDays, Check, ChevronDown, Filter, Plus, SlidersHorizontal } from 'lucide-react';
import { getExpenses, getAnalytics, getBalances, getSettlementHistory, settleBalance, Expense, Analytics, BalanceResult, SettlementHistory } from '../api/expensesApi';
import { getGroups, Group } from '../api/groupsApi';
import { useAuth } from '../context/AuthContext';

type Page = 'expenses' | 'analytics' | 'visualizations' | 'settlements' | 'settings';
type Range = 'week' | 'month' | 'all';
const chartColors = ['#d96c42', '#1f5b43', '#d7a23d', '#709b87', '#a8bca5'];
const pageCopy: Record<Page, [string, string, string]> = {
  expenses: ['Shared ledger', 'Expenses', 'Every bill, in one calm place.'],
  analytics: ['Your money story', 'Analytics', 'A quick read on how your groups spend.'],
  visualizations: ['Patterns at a glance', 'Visualizations', 'See the shape of your spending over time.'],
  settlements: ['Clear the air', 'Settlements', 'Simplified balances, ready to close.'],
  settings: ['Your account', 'Profile / Settings', 'Keep your SplitLedger account in order.']
};

interface GroupData {
  group: Group;
  expenses: Expense[];
  analytics: Analytics;
  balances: { settlements: BalanceResult[] };
}

function useGroupData(page: Page) {
  return useQuery({
    queryKey: ['dashboard-data', page], enabled: page !== 'settings',
    queryFn: async () => {
      const groups = await getGroups();
      const items: GroupData[] = [], failed: string[] = [];
      // Bound request concurrency so large accounts do not flood the API.
      for (let index = 0; index < groups.length; index += 4) {
        const batch = await Promise.allSettled(groups.slice(index, index + 4).map(async group => {
          const expenses = page === 'expenses' || page === 'visualizations' ? await getExpenses(group.id) : [];
          const analytics = page === 'analytics' ? await getAnalytics(group.id) : { spendOverTime: [], spendByMember: [], spendByCategory: [], totalSpent: 0, personalSpent: 0, netBalance: 0, totalReceived: 0, expenseCount: 0 };
          const balances = page === 'settlements' ? await getBalances(group.id) : { settlements: [] };
          return { group, expenses, analytics, balances };
        }));
        batch.forEach((item, offset) => { if (item.status === 'fulfilled') items.push(item.value); else failed.push(groups[index + offset].name); });
      }
      return { items, failed };
    }
  });
}

function Shell({ page, children, action }: { page: Page; children: ReactNode; action?: ReactNode }) {
  const [eyebrow, title, description] = pageCopy[page];
  return (
    <div>
      <header className="flex flex-col gap-5 border-b border-[#dce5d9] pb-7 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-[#d96c42]">{eyebrow}</p>
          <h1 className="font-serif text-4xl font-bold tracking-tight text-[#1f3a2e]">{title}</h1>
          <p className="mt-2 text-[#718078]">{description}</p>
        </div>
        {action}
      </header>
      {children}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="mt-8 rounded-2xl border border-dashed border-[#cbd9c9] bg-[#fbfcf8] px-6 py-16 text-center text-[#718078]"><SlidersHorizontal className="mx-auto text-[#709b87]" size={26} /><p className="mt-4 font-semibold text-[#496054]">{text}</p></div>;
}

export default function DashboardPages({ page }: { page: Page }) {
  const { data, isLoading, error, refetch } = useGroupData(page);
  if (page === 'settings') return <SettingsPage />;
  if (isLoading) return <Shell page={page}><p className="mt-10">Loading your dashboard…</p></Shell>;
  if (error) return <Shell page={page}><p role="alert">Dashboard data could not be loaded.</p><button onClick={() => void refetch()}>Retry</button></Shell>;
  const items = data?.items || [];
  if (data?.failed.length && !items.length) return <Shell page={page}><p role="alert">Your groups could not be loaded. Totals are unavailable.</p><button onClick={() => void refetch()}>Retry</button></Shell>;
  return <>{!!data?.failed.length && <p role="alert" className="mb-4 bg-amber-50 p-3">Partial results. Unavailable groups: {data.failed.join(', ')}. Totals below exclude those groups.</p>}
    {page === 'expenses' ? <ExpensesPage data={items} /> : page === 'analytics' ? <AnalyticsPage data={items} /> : page === 'visualizations' ? <VisualizationsPage data={items} /> : <SettlementsPage data={items} />}
  </>;
}

function ExpensesPage({ data }: { data: GroupData[] }) {
  const [groupId, setGroupId] = useState('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const expenses = data
    .filter(item => groupId === 'all' || item.group.id === groupId)
    .flatMap(item => item.expenses.map(expense => ({ ...expense, groupName: item.group.name })))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  return (
    <Shell page="expenses" action={<Link to={data[0] ? `/group/${data[0].group.id}` : '/dashboard'} className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#d96c42] px-4 py-3 text-sm font-bold text-white hover:bg-[#bd5935]"><Plus size={17} /> Add Expense</Link>}>
      <div className="mt-7 flex items-center gap-3"><Filter size={17} className="text-[#718078]" /><select value={groupId} onChange={event => setGroupId(event.target.value)} className="rounded-xl border border-[#dce5d9] bg-[#fbfcf8] px-3 py-2 text-sm text-[#496054]"><option value="all">All groups</option>{data.map(item => <option key={item.group.id} value={item.group.id}>{item.group.name}</option>)}</select></div>
      {expenses.length === 0 ? <Empty text="No expenses have been recorded yet." /> : <div className="mt-4 overflow-hidden rounded-2xl border border-[#dce5d9] bg-[#fbfcf8]">{expenses.map(expense => <div key={expense.id} className="border-b border-[#e7eee5] last:border-0"><button onClick={() => setOpenId(openId === expense.id ? null : expense.id)} className="flex w-full items-center gap-4 px-5 py-4 text-left hover:bg-[#f1f6ef]"><CalendarDays size={18} className="shrink-0 text-[#709b87]" /><span className="min-w-0 flex-1"><span className="block truncate font-semibold text-[#314b3d]">{expense.description}</span><span className="block text-xs text-[#87948b]">{expense.groupName} · {new Date(expense.created_at).toLocaleDateString('en-IN')} · Paid by {expense.payer.name}</span></span><span className="hidden rounded-full bg-[#e5efe4] px-2 py-1 text-xs font-semibold text-[#1f5b43] sm:inline">{expense.split_type.replace('_', ' ')}</span><strong>₹{expense.total_amount.toFixed(2)}</strong><ChevronDown size={17} className={`text-[#87948b] ${openId === expense.id ? 'rotate-180' : ''}`} /></button>{openId === expense.id && <div className="bg-[#f1f6ef] px-14 pb-4 pt-1 text-sm text-[#496054]">{expense.splits.map(split => <div key={split.user_id} className="flex justify-between py-1"><span>{split.user.name}</span><span>₹{split.share_amount.toFixed(2)}</span></div>)}</div>}</div>)}</div>}
    </Shell>
  );
}

function getTotals(data: GroupData[]) { const expenses = data.flatMap(item => item.expenses); const spent = data.reduce((sum, item) => sum + item.analytics.personalSpent, 0); const received = data.reduce((sum, item) => sum + item.analytics.totalReceived, 0); return { expenses, spent, received }; }

function AnalyticsPage({ data }: { data: GroupData[] }) {
  const { spent, received } = getTotals(data);
  const net = data.reduce((sum, item) => sum + item.analytics.netBalance, 0);
  const expenseCount = data.reduce((sum, item) => sum + item.analytics.expenseCount, 0);
  const groupSpent = data.reduce((sum, item) => sum + item.analytics.totalSpent, 0);
  const cards = [['Your Share of Spending', `₹${spent.toFixed(2)}`], ['Total Received', `₹${received.toFixed(2)}`], ['Net Balance', `₹${net.toFixed(2)}`], ['Active Groups', String(data.length)]];
  const byMember = new Map<string, { name: string; amount: number }>();
  data.flatMap(item => item.analytics.spendByMember).forEach(member => {
    const previous = byMember.get(member.id);
    byMember.set(member.id, { name: member.name, amount: (previous?.amount || 0) + member.amount });
  });
  const topSpender = [...byMember.values()].sort((a, b) => b.amount - a.amount)[0];
  return <Shell page="analytics"><div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{cards.map(([label, value]) => <div key={label} className="rounded-2xl border border-[#dce5d9] bg-[#fbfcf8] p-5"><p className="text-sm text-[#718078]">{label}</p><p className="mt-4 font-serif text-3xl font-bold text-[#1f3a2e]">{value}</p><span className="mt-5 text-xs font-semibold text-[#87948b]">{expenseCount} recorded expenses</span></div>)}</div><div className="mt-6 grid gap-4 sm:grid-cols-2"><div className="rounded-2xl border border-[#dce5d9] bg-[#fbfcf8] p-5"><p className="text-sm text-[#718078]">Average expense size</p><p className="mt-3 font-serif text-2xl font-bold">₹{(expenseCount ? groupSpent / expenseCount : 0).toFixed(2)}</p></div><div className="rounded-2xl border border-[#dce5d9] bg-[#fbfcf8] p-5"><p className="text-sm text-[#718078]">Top spender</p><p className="mt-3 font-serif text-2xl font-bold">{topSpender?.name || 'No data'}</p></div></div></Shell>;
}

function VisualizationsPage({ data }: { data: GroupData[] }) {
  const [range, setRange] = useState<Range>('all');
  const { expenses } = getTotals(data);
  const cutoff = range === 'all' ? 0 : Date.now() - (range === 'week' ? 7 : 30) * 86400000;
  const filtered = expenses.filter(expense => new Date(expense.created_at).getTime() >= cutoff);
  const byDate = Object.values(filtered.reduce<Record<string, { date: string; amount: number }>>((acc, expense) => { const date = expense.created_at.slice(0, 10); acc[date] = acc[date] || { date, amount: 0 }; acc[date].amount += expense.total_amount; return acc; }, {})).sort((a, b) => a.date.localeCompare(b.date));
  const byGroup = data.map(item => ({ name: item.group.name, amount: item.expenses.filter(expense => new Date(expense.created_at).getTime() >= cutoff).reduce((sum, expense) => sum + expense.total_amount, 0) })).filter(item => item.amount > 0);
  return <Shell page="visualizations"><div className="mt-7 flex justify-end"><select value={range} onChange={event => setRange(event.target.value as Range)} className="rounded-xl border border-[#dce5d9] bg-[#fbfcf8] px-3 py-2 text-sm"><option value="week">This week</option><option value="month">This month</option><option value="all">All time</option></select></div><div className="mt-4 grid gap-5 xl:grid-cols-2"><Chart title="Spending over time"><LineChart data={byDate}><CartesianGrid strokeDasharray="3 3" stroke="#dce5d9" /><XAxis dataKey="date" /><YAxis /><Tooltip /><Line type="monotone" dataKey="amount" stroke="#d96c42" strokeWidth={3} /></LineChart></Chart><Chart title="Spend by group"><PieChart><Pie data={byGroup} dataKey="amount" nameKey="name" cx="50%" cy="50%" outerRadius={85} label>{byGroup.map((item, index) => <Cell key={item.name} fill={chartColors[index % chartColors.length]} />)}</Pie><Tooltip /><Legend /></PieChart></Chart><Chart title="Group contribution"><BarChart data={byGroup}><CartesianGrid strokeDasharray="3 3" stroke="#dce5d9" /><XAxis dataKey="name" /><YAxis /><Tooltip /><Bar dataKey="amount" fill="#1f5b43" /></BarChart></Chart></div></Shell>;
}

function Chart({ title, children }: { title: string; children: ReactElement }) { return <div className="rounded-2xl border border-[#dce5d9] bg-[#fbfcf8] p-5"><h2 className="mb-4 font-semibold text-[#496054]">{title}</h2><div className="h-64"><ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer></div></div>; }

function SettlementsPage({ data }: { data: GroupData[] }) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [history, setHistory] = useState(false);
  const current = data.flatMap(item => item.balances.settlements.map(settlement => ({ ...settlement, groupName: item.group.name, groupId: item.group.id, groupOwnerId: item.group.created_by })));
  const historyQuery = useQuery({ queryKey: ['settlement-history', data.map(item => item.group.id)], queryFn: async (): Promise<(SettlementHistory & { groupName: string })[]> => Promise.all(data.map(async item => (await getSettlementHistory(item.group.id)).map(settlement => ({ ...settlement, groupName: item.group.name })))) .then(groups => groups.flat()) , enabled: history });
  const settle = useMutation({ mutationFn: (item: BalanceResult & { groupId: string }) => settleBalance(item.groupId, item.fromUserId, item.toUserId, item.amount), onSuccess: () => queryClient.invalidateQueries() });
  return <Shell page="settlements">{!!(settle.error || historyQuery.error) && <p role="alert" className="mt-4 text-red-700">{(settle.error as Error || historyQuery.error as Error).message || 'Unable to load or record payments'}</p>}<div className="mt-7 flex gap-2"><button onClick={() => setHistory(false)} className={`rounded-xl px-4 py-2 text-sm font-semibold ${!history ? 'bg-[#e5efe4] text-[#1f5b43]' : 'text-[#718078]'}`}>Open balances</button><button onClick={() => setHistory(true)} className={`rounded-xl px-4 py-2 text-sm font-semibold ${history ? 'bg-[#e5efe4] text-[#1f5b43]' : 'text-[#718078]'}`}>History</button></div>{history ? historyQuery.isLoading ? <p className="mt-8 text-[#718078]">Loading settlement history...</p> : historyQuery.data?.length ? <div className="mt-4 space-y-3">{historyQuery.data.map(item => <div key={item.id} className="rounded-2xl border border-[#dce5d9] bg-[#fbfcf8] p-5"><p className="font-semibold">{item.fromUser} paid {item.toUser} <span className="text-[#d96c42]">₹{item.amount.toFixed(2)}</span></p><p className="mt-1 text-xs text-[#87948b]">{item.groupName} · {new Date(item.created_at).toLocaleDateString('en-IN')}</p></div>)}</div> : <Empty text="No settled transactions yet." /> : current.length === 0 ? <Empty text="Everyone is settled up." /> : <div className="mt-4 space-y-3">{current.map(item => <div key={`${item.groupId}-${item.fromUserId}-${item.toUserId}`} className="flex flex-col gap-3 rounded-2xl border border-[#dce5d9] bg-[#fbfcf8] p-5 sm:flex-row sm:items-center"><div className="flex-1"><p className="font-semibold">{item.fromUser} owes {item.toUser} <span className="text-[#d96c42]">₹{item.amount.toFixed(2)}</span></p><p className="mt-1 text-xs text-[#87948b]">{item.groupName}</p></div>{(item.fromUserId === user?.id || item.groupOwnerId === user?.id && item.fromIsGuest) && <button onClick={() => settle.mutate(item)} disabled={settle.isPending} className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1f5b43] px-4 py-2 text-sm font-bold text-white disabled:opacity-50"><Check size={16} /> Record payment</button>}</div>)}</div>}</Shell>;
}

function SettingsPage() {
  const { user, logout } = useAuth();
  return <Shell page="settings"><div className="mt-8 max-w-2xl space-y-5">
    <section className="rounded-2xl border p-6"><h2 className="font-serif text-2xl">{user?.name}</h2><p>{user?.phoneNumber}</p><p className="mt-3 text-sm">Phone ownership verified at login. {user?.isOperator ? 'You manage the shared WhatsApp bot.' : 'Group data is synced by the shared WhatsApp bot.'}</p></section>
    <section className="rounded-2xl border p-6"><h2 className="font-semibold">Preferences</h2><p className="mt-3">Currency: Indian Rupee (INR).</p><p className="mt-2 text-sm text-gray-600">Currency conversion and configurable notifications are not currently available.</p></section>
    <button onClick={() => void logout()} className="text-sm font-semibold text-red-700">Log out of SplitLedger</button>
  </div></Shell>;
}
