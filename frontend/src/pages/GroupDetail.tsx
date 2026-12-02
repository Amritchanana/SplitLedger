import Dialog from '../components/Dialog';
import { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, Legend
} from 'recharts';
import {
  getExpenses, createExpense, updateExpense, getBalances, settleBalance,
  getAnalytics, CreateExpenseInput, downloadStatement
} from '../api/expensesApi';
import { getGroups } from '../api/groupsApi';
import { useAuth } from '../context/AuthContext';
import { ChevronDown, Trash2, Plus, Download, FileText, FileSpreadsheet, X } from 'lucide-react';

type Tab = 'expenses' | 'balances' | 'analytics';
type SplitType = 'EQUAL' | 'DISH_COUNT' | 'PERCENTAGE' | 'CUSTOM_AMOUNT';

interface SplitInput { userId: string; name: string; shareUnits: number }

export default function GroupDetail() {
  const { id: groupId } = useParams<{ id: string }>();
  const { user } = useAuth();
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState<Tab>('expenses');

  // ── Add Expense Modal state ──
  const [showModal, setShowModal] = useState(false);
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [splitType, setSplitType] = useState<SplitType>('EQUAL');
  const [splits, setSplits] = useState<SplitInput[]>([]);
  const [formError, setFormError] = useState('');
  const [category, setCategory] = useState('General');
  const [editingExpense, setEditingExpense] = useState<string | null>(null);
  const [expandedExpense, setExpandedExpense] = useState<string | null>(null);

  // ── Statement Export Modal state ──
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportMonth, setExportMonth] = useState(new Date().toISOString().substring(0, 7)); // YYYY-MM
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState('');

  const handleExport = async (format: 'pdf' | 'excel') => {
    if (!groupId) return;
    try {
      setIsExporting(true);
      setExportError('');
      await downloadStatement(groupId, format, exportMonth || undefined);
      setShowExportModal(false);
    } catch (err: any) {
      setExportError(err.message || 'Failed to download statement');
    } finally {
      setIsExporting(false);
    }
  };

  // ── Queries ──
  const { data: groups = [], error: groupsError } = useQuery({ queryKey: ['groups'], queryFn: getGroups });
  const group = groups.find(g => g.id === groupId);
  const members = group?.members || [];

  const { data: expenses = [], isLoading: expLoading, error: expensesError } = useQuery({
    queryKey: ['expenses', groupId],
    queryFn: () => getExpenses(groupId!),
    enabled: !!groupId
  });

  const { data: balanceData, isLoading: balLoading, error: balancesError } = useQuery({
    queryKey: ['balances', groupId],
    queryFn: () => getBalances(groupId!),
    enabled: !!groupId && activeTab === 'balances'
  });

  const { data: analytics, isLoading: anaLoading, error: analyticsError } = useQuery({
    queryKey: ['analytics', groupId],
    queryFn: () => getAnalytics(groupId!),
    enabled: !!groupId && activeTab === 'analytics'
  });

  // ── Add Expense Mutation ──
  const saveExpense = useMutation({
    mutationFn: () => {
      const total = parseFloat(amount);
      if (isNaN(total) || total <= 0) {
        throw new Error('Total amount must be greater than 0');
      }
      if (!desc.trim()) {
        throw new Error('Description is required');
      }
      if (splits.length === 0) {
        throw new Error('Please include at least one participant in the split');
      }

      if (splitType === 'PERCENTAGE') {
        const sum = splits.reduce((acc, s) => acc + (Number(s.shareUnits) || 0), 0);
        if (Math.abs(sum - 100) > 0.01) {
          throw new Error(`Total percentage must equal 100% (currently ${sum.toFixed(1)}%)`);
        }
      } else if (splitType === 'CUSTOM_AMOUNT') {
        const sum = splits.reduce((acc, s) => acc + (Number(s.shareUnits) || 0), 0);
        if (Math.abs(sum - total) > 0.01) {
          throw new Error(`Total custom amounts must equal ₹${total.toFixed(2)} (currently ₹${sum.toFixed(2)})`);
        }
      } else if (splitType === 'DISH_COUNT') {
        const sum = splits.reduce((acc, s) => acc + (Number(s.shareUnits) || 0), 0);
        if (sum <= 0) {
          throw new Error('Total units must be greater than 0');
        }
      }

      const splitInputs: CreateExpenseInput['splits'] = splitType === 'EQUAL'
        ? splits.map(s => ({ userId: s.userId }))
        : splits.map(s => ({ userId: s.userId, shareUnits: Number(s.shareUnits) || 0 }));

      const input = { total_amount: total, description: desc.trim(), category, split_type: splitType, splits: splitInputs };
      return editingExpense ? updateExpense(groupId!, editingExpense, input) : createExpense(groupId!, input);
    },
    onSuccess: () => {
      qc.invalidateQueries();
      setShowModal(false);
      setDesc(''); setAmount(''); setCategory('General'); setSplitType('EQUAL'); setSplits([]); setEditingExpense(null); setFormError('');
    },
    onError: (err: any) => setFormError(err.message)
  });

  const settleMutation = useMutation({
    mutationFn: (s: { fromUserId: string; toUserId: string; amount: number }) =>
      settleBalance(groupId!, s.fromUserId, s.toUserId, s.amount),
    onSuccess: () => qc.invalidateQueries(),
    onError: (err: any) => setFormError(err.message)
  });

  // ── Member Selection Helpers ──
  const removeMemberFromSplit = (userId: string) => {
    setSplits(prev => prev.filter(s => s.userId !== userId));
  };

  const addMemberToSplit = (member: { user: { id: string; name: string } }) => {
    setSplits(prev => [...prev, { userId: member.user.id, name: member.user.name, shareUnits: 0 }]);
  };

  const availableMembers = members.filter(m => !splits.some(s => s.userId === m.user.id));

  // ── Open / Edit Modal ──
  const openModal = () => {
    setSplits(members.map(m => ({ userId: m.user.id, name: m.user.name, shareUnits: 0 })));
    setShowModal(true);
    setFormError('');
    setDesc('');
    setAmount('');
    setCategory('General');
    setSplitType('EQUAL');
    setEditingExpense(null);
  };

  const openEditModal = (expense: typeof expenses[number]) => {
    setEditingExpense(expense.id);
    setDesc(expense.description);
    setAmount(String(expense.total_amount));
    setCategory(expense.category || 'General');
    setSplitType(expense.split_type as SplitType);
    setSplits(expense.splits.map(split => {
      const member = members.find(m => m.user.id === split.user_id);
      return {
        userId: split.user_id,
        name: split.user?.name || member?.user?.name || 'Member',
        shareUnits: split.share_units || 0
      };
    }));
    setFormError('');
    setShowModal(true);
  };

  const updateSplitUnit = (userId: string, value: number) => {
    setSplits(prev => prev.map(s => s.userId === userId ? { ...s, shareUnits: value } : s));
  };

  const splitTypeLabel: Record<SplitType, string> = {
    EQUAL: 'Equal',
    DISH_COUNT: 'Dish Count (units)',
    PERCENTAGE: 'Percentage (%)',
    CUSTOM_AMOUNT: 'Custom Amount (₹)'
  };

  const queryError = groupsError || expensesError || balancesError || analyticsError;
  if (queryError) return <p role="alert" className="p-6 text-red-700">Unable to load this group. Please refresh or check your access.</p>;
  return (
    <div className="max-w-4xl mx-auto mt-6 px-4">
      {formError && !showModal && <p role="alert" className="mb-3 text-red-700">{formError}</p>}
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3">
          <Link to="/dashboard" className="text-gray-400 hover:text-gray-600 transition">← Back</Link>
          <h2 className="text-2xl font-bold text-gray-800">{group?.name || 'Group'}</h2>
        </div>
        <button
          onClick={() => { setShowExportModal(true); setExportError(''); }}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-semibold rounded-lg border border-gray-300 text-gray-700 bg-white hover:bg-gray-50 transition shadow-sm w-fit"
        >
          <Download className="w-4 h-4 text-gray-500" />
          <span>Export Statement</span>
        </button>
      </div>

      {/* Tabs */}
      <div className="flex border-b mb-6">
        {(['expenses', 'balances', 'analytics'] as Tab[]).map(tab => (
          <button
            key={tab}
            className={`px-5 py-3 font-medium capitalize transition ${
              activeTab === tab
                ? 'border-b-2 border-blue-600 text-blue-600'
                : 'text-gray-500 hover:text-gray-700'
            }`}
            onClick={() => setActiveTab(tab)}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* ── EXPENSES TAB ── */}
      {activeTab === 'expenses' && (
        <div>
          <button
            onClick={openModal}
            className="mb-4 bg-blue-600 text-white px-4 py-2 rounded-lg font-semibold hover:bg-blue-700 transition"
          >
            Add Expense
          </button>

          {expLoading && <p className="text-gray-400">Loading expenses...</p>}
          {!expLoading && expenses.length === 0 && (
            <p className="text-center text-gray-400 py-10">No expenses yet. Add one!</p>
          )}

          <div className="space-y-3">
            {expenses.map(exp => (
              <div key={exp.id} className="p-4 bg-white border rounded-xl">
                {/* Top row: description + amount */}
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-800 truncate">{exp.description}</p>
                    <p className="text-sm text-gray-500 mt-0.5">
                      Paid by {exp.payer?.name} · {exp.category || 'General'} · {exp.split_type.replace(/_/g, ' ')}
                    </p>
                    <p className="text-xs text-gray-400 mt-0.5">
                      {new Date(exp.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </p>
                  </div>
                  <p className="text-xl font-bold text-gray-800 shrink-0">₹{exp.total_amount.toFixed(2)}</p>
                </div>
                {/* Bottom row: action buttons */}
                <div className="flex items-center gap-3 mt-3 pt-2 border-t border-gray-100">
                  <button
                    onClick={() => setExpandedExpense(expandedExpense === exp.id ? null : exp.id)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-gray-600 hover:text-gray-900 transition"
                  >
                    <ChevronDown size={13} className={`transition-transform ${expandedExpense === exp.id ? 'rotate-180' : ''}`} />
                    {expandedExpense === exp.id ? 'Hide details' : 'Details'}
                  </button>
                  {group?.created_by === user?.id && (
                    <button
                      onClick={() => openEditModal(exp)}
                      className="text-xs font-semibold text-wine-600 hover:text-wine-800 transition"
                    >
                      Edit
                    </button>
                  )}
                </div>
                {/* Expanded split details */}
                {expandedExpense === exp.id && (
                  <div className="mt-3 border-t pt-3 space-y-1">
                    {exp.splits.map(split => (
                      <div key={split.user_id} className="flex justify-between text-sm text-gray-600">
                        <span>{split.user.name}{split.user.is_guest && <span className="ml-2 text-xs text-amber-700">(unverified guest)</span>}</span>
                        <span className="font-medium">₹{split.share_amount.toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── BALANCES TAB ── */}
      {activeTab === 'balances' && (
        <div>
          {balLoading && <p className="text-gray-400">Loading balances...</p>}
          {!balLoading && balanceData?.settlements?.length === 0 && (
            <div className="text-center py-10 text-green-600 font-semibold">
              All settled up.
            </div>
          )}
          <div className="space-y-3">
            {balanceData?.settlements?.map((s, i) => {
              const isCurrentUser = s.fromUserId === user?.id;
              const canRecord = isCurrentUser || (group?.created_by === user?.id && s.fromIsGuest);
              return (
                <div
                  key={i}
                  className={`p-4 rounded-xl border flex justify-between items-center ${
                    isCurrentUser ? 'bg-red-50 border-red-200' : 'bg-green-50 border-green-200'
                  }`}
                >
                  <p className="font-semibold text-gray-800">
                    {isCurrentUser ? 'You' : s.fromUser} owes {s.toUserId === user?.id ? 'you' : s.toUser}{' '}
                    <span className="text-blue-700">₹{s.amount.toFixed(2)}</span>
                  </p>
                  {canRecord && (
                    <button
                      onClick={() => settleMutation.mutate({ fromUserId: s.fromUserId, toUserId: s.toUserId, amount: s.amount })}
                      disabled={settleMutation.isPending}
                      className="ml-4 bg-green-600 text-white text-sm px-3 py-1.5 rounded-lg hover:bg-green-700 disabled:opacity-50"
                    >
                      Record payment
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── ANALYTICS TAB ── */}
      {activeTab === 'analytics' && (
        <div className="space-y-8">
          {anaLoading && <p className="text-gray-400">Loading analytics...</p>}

          {analytics && (
            <>
              {/* Spend Over Time */}
              <div>
                <h3 className="font-semibold text-gray-700 mb-3">Spend Over Time</h3>
                <div className="h-56 bg-white p-4 rounded-xl border">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={analytics.spendOverTime}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                      <YAxis />
                      <Tooltip formatter={(v: number) => `₹${v}`} />
                      <Line type="monotone" dataKey="amount" stroke="#2563eb" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
              {/* Spend By Member */}
              <div>
                <h3 className="font-semibold text-gray-700 mb-3">Spend by Member</h3>
                <div className="h-56 bg-white p-4 rounded-xl border">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.spendByMember}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                      <YAxis />
                      <Tooltip formatter={(v: number) => `₹${v}`} />
                      <Bar dataKey="amount" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Spend By Category */}
              <div>
                <h3 className="font-semibold text-gray-700 mb-3">Spend by Category</h3>
                <div className="h-56 bg-white p-4 rounded-xl border">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.spendByCategory}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="category" tick={{ fontSize: 11 }} />
                      <YAxis />
                      <Tooltip formatter={(v: number) => `₹${v}`} />
                      <Legend />
                      <Bar dataKey="amount" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ── ADD EXPENSE MODAL ── */}
      {showModal && (
        <Dialog onClose={() => setShowModal(false)} label="Expense">
          <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <h3 className="text-xl font-bold mb-4">Add Expense</h3>
            {formError && (
              <p className="mb-3 text-red-600 text-sm bg-red-50 p-2 rounded">{formError}</p>
            )}
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
                <input
                  className="w-full border border-gray-300 rounded-lg p-3 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="e.g. Dinner at Cafe"
                  value={desc}
                  onChange={e => setDesc(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Total Amount (₹)</label>
                <input
                  type="number"
                  className="w-full border border-gray-300 rounded-lg p-3 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="2000"
                  value={amount}
                  onChange={e => setAmount(e.target.value)}
                />
              </div>
              <div><label className="block text-sm font-medium text-gray-700 mb-1">Category</label><input className="w-full border border-gray-300 rounded-lg p-3" placeholder="e.g. Food" value={category} onChange={e => setCategory(e.target.value)} /></div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Split Type</label>
                <select
                  className="w-full border border-gray-300 rounded-lg p-3 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  value={splitType}
                  onChange={e => setSplitType(e.target.value as SplitType)}
                >
                  {(Object.keys(splitTypeLabel) as SplitType[]).map(k => (
                    <option key={k} value={k}>{splitTypeLabel[k]}</option>
                  ))}
                </select>
              </div>

              {/* Participants in Split Section */}
              <div className="pt-2">
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-sm font-semibold text-gray-800">
                    Participants in Split ({splits.length})
                  </label>
                  {splits.length < members.length && (
                    <span className="text-xs text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full font-medium">
                      {members.length - splits.length} excluded
                    </span>
                  )}
                </div>

                {splits.length === 0 ? (
                  <div className="p-4 border-2 border-dashed border-red-200 rounded-xl bg-red-50/50 text-center">
                    <p className="text-sm font-medium text-red-700">No participants included!</p>
                    <p className="text-xs text-red-500 mt-0.5">Click any member below to add them to this split.</p>
                  </div>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {splits.map(s => (
                      <div key={s.userId} className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-gray-200 bg-gray-50/70 hover:bg-gray-50 transition">
                        <div className="min-w-0 flex-1 flex items-center gap-2">
                          <span className="grid h-7 w-7 place-items-center rounded-full bg-blue-100 text-blue-700 text-xs font-bold shrink-0">
                            {s.name?.charAt(0).toUpperCase() || '?'}
                          </span>
                          <span className="text-sm font-medium text-gray-800 truncate">
                            {s.name} {s.userId === user?.id && <span className="text-xs text-gray-400 font-normal">(you)</span>}
                          </span>
                        </div>

                        {splitType !== 'EQUAL' && (
                          <div className="flex items-center gap-1.5 w-32 shrink-0">
                            <input
                              type="number"
                              className="w-full border border-gray-300 rounded-lg p-1.5 text-sm text-right focus:outline-none focus:ring-2 focus:ring-blue-500"
                              placeholder="0"
                              value={s.shareUnits || ''}
                              onChange={e => updateSplitUnit(s.userId, parseFloat(e.target.value) || 0)}
                            />
                            <span className="text-xs font-semibold text-gray-500 w-6">
                              {splitType === 'PERCENTAGE' && '%'}
                              {splitType === 'CUSTOM_AMOUNT' && '₹'}
                              {splitType === 'DISH_COUNT' && 'u'}
                            </span>
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => removeMemberFromSplit(s.userId)}
                          title="Remove from this expense"
                          className="text-gray-400 hover:text-red-600 p-1.5 rounded-lg hover:bg-red-50 transition shrink-0"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Live split helper info */}
                {splitType === 'EQUAL' && splits.length > 0 && parseFloat(amount) > 0 && (
                  <p className="mt-2 text-xs font-medium text-blue-700 bg-blue-50 p-2.5 rounded-lg">
                    ₹{parseFloat(amount).toFixed(2)} split equally among {splits.length} participant{splits.length > 1 ? 's' : ''} = <strong className="font-bold">₹{(parseFloat(amount) / splits.length).toFixed(2)}</strong> each.
                  </p>
                )}

                {splitType === 'PERCENTAGE' && splits.length > 0 && (
                  <div className="mt-2 flex justify-between items-center text-xs font-medium p-2 rounded-lg bg-gray-50 border border-gray-200">
                    <span className="text-gray-600">Total Allocated:</span>
                    <span className={`font-bold ${Math.abs(splits.reduce((sum, s) => sum + (Number(s.shareUnits) || 0), 0) - 100) < 0.01 ? 'text-green-600' : 'text-amber-600'}`}>
                      {splits.reduce((sum, s) => sum + (Number(s.shareUnits) || 0), 0).toFixed(1)}% / 100%
                    </span>
                  </div>
                )}

                {splitType === 'CUSTOM_AMOUNT' && splits.length > 0 && parseFloat(amount) > 0 && (
                  <div className="mt-2 flex justify-between items-center text-xs font-medium p-2 rounded-lg bg-gray-50 border border-gray-200">
                    <span className="text-gray-600">Total Allocated:</span>
                    <span className={`font-bold ${Math.abs(splits.reduce((sum, s) => sum + (Number(s.shareUnits) || 0), 0) - parseFloat(amount)) < 0.01 ? 'text-green-600' : 'text-amber-600'}`}>
                      ₹{splits.reduce((sum, s) => sum + (Number(s.shareUnits) || 0), 0).toFixed(2)} / ₹{parseFloat(amount).toFixed(2)}
                    </span>
                  </div>
                )}

                {/* Available members to add back */}
                {availableMembers.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-gray-100">
                    <p className="text-xs font-medium text-gray-500 mb-2 flex items-center gap-1">
                      <Plus size={13} /> Add group members to this expense:
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {availableMembers.map(m => (
                        <button
                          key={m.user.id}
                          type="button"
                          onClick={() => addMemberToSplit(m)}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-gray-100 text-gray-700 border border-gray-200 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 transition"
                        >
                          <Plus size={12} />
                          {m.user.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex gap-3 mt-6">
              <button
                onClick={() => saveExpense.mutate()}
                disabled={!desc || !amount || saveExpense.isPending}
                className="flex-1 bg-blue-600 text-white p-3 rounded-lg font-semibold hover:bg-blue-700 disabled:opacity-50"
              >
                {saveExpense.isPending ? 'Saving...' : editingExpense ? 'Save Changes' : 'Add Expense'}
              </button>
              <button
                onClick={() => { setShowModal(false); setFormError(''); }}
                className="flex-1 border border-gray-300 text-gray-600 p-3 rounded-lg hover:bg-gray-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </Dialog>
      )}

      {/* ── EXPORT STATEMENT MODAL ── */}
      {showExportModal && (
        <Dialog onClose={() => setShowExportModal(false)} label="Export statement">
          <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Download className="w-5 h-5 text-blue-600" />
                <h3 className="text-lg font-bold text-gray-900">Export Group Statement</h3>
              </div>
              <button
                onClick={() => setShowExportModal(false)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-sm text-gray-600 mb-4">
              Download an itemized expense and settlement statement for <strong>{group?.name}</strong>.
            </p>

            {exportError && (
              <p className="mb-4 text-red-600 text-sm bg-red-50 p-2.5 rounded-lg border border-red-100">
                {exportError}
              </p>
            )}

            <div className="space-y-4 mb-6">
              <div>
                <label className="block text-xs font-semibold text-gray-600 uppercase mb-1.5">
                  Select Billing Period
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="month"
                    value={exportMonth}
                    onChange={(e) => setExportMonth(e.target.value)}
                    className="flex-1 border border-gray-300 rounded-lg p-2.5 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  {exportMonth && (
                    <button
                      type="button"
                      onClick={() => setExportMonth('')}
                      className="text-xs text-blue-600 hover:underline px-2 py-1 font-medium"
                    >
                      All Time
                    </button>
                  )}
                </div>
                <p className="text-xs text-gray-400 mt-1">
                  {exportMonth ? `Filtering records for ${exportMonth}` : 'Exporting all recorded group history'}
                </p>
              </div>

              <div className="pt-2 border-t border-gray-100 space-y-2.5">
                <button
                  type="button"
                  onClick={() => handleExport('pdf')}
                  disabled={isExporting}
                  className="w-full flex items-center justify-between p-3.5 rounded-xl border-2 border-red-100 hover:border-red-300 bg-red-50/50 hover:bg-red-50 transition text-left group disabled:opacity-50"
                >
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-red-100 text-red-700 rounded-lg group-hover:scale-105 transition">
                      <FileText className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="font-semibold text-gray-900 text-sm">Download PDF Statement</p>
                      <p className="text-xs text-gray-500">Formatted printable report with summary tables</p>
                    </div>
                  </div>
                  <Download className="w-4 h-4 text-red-400 group-hover:text-red-600" />
                </button>

                <button
                  type="button"
                  onClick={() => handleExport('excel')}
                  disabled={isExporting}
                  className="w-full flex items-center justify-between p-3.5 rounded-xl border-2 border-emerald-100 hover:border-emerald-300 bg-emerald-50/50 hover:bg-emerald-50 transition text-left group disabled:opacity-50"
                >
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-emerald-100 text-emerald-700 rounded-lg group-hover:scale-105 transition">
                      <FileSpreadsheet className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="font-semibold text-gray-900 text-sm">Download Excel / CSV</p>
                      <p className="text-xs text-gray-500">Spreadsheet with full data register and categories</p>
                    </div>
                  </div>
                  <Download className="w-4 h-4 text-emerald-400 group-hover:text-emerald-600" />
                </button>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                onClick={() => setShowExportModal(false)}
                disabled={isExporting}
                className="px-4 py-2 text-sm text-gray-600 hover:text-gray-800 font-medium"
              >
                Close
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
