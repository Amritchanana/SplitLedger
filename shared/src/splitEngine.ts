import { SplitType, SplitInput, SplitResult, Settlement } from './types';

export function moneyToCents(amount: number): number {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || Math.abs(amount) > 1_000_000_000) throw new Error('Amount must be a finite number no greater than 1,000,000,000');
  const cents = Math.round(amount * 100);
  if (Math.abs(amount * 100 - cents) > 0.00001) throw new Error('Amounts must have at most two decimal places');
  return cents;
}

export function calculateSplits(totalAmount: number, splitType: SplitType, inputs: SplitInput[]): SplitResult[] {
  if (!Number.isFinite(totalAmount) || totalAmount <= 0) throw new Error('Total amount must be a positive finite number');
  const totalCents = moneyToCents(totalAmount);
  if (!Array.isArray(inputs) || inputs.length === 0 || inputs.length > 200) throw new Error('Between 1 and 200 participants are required');
  if (inputs.some(input => !input || typeof input.userId !== 'string' || !input.userId || input.userId.length > 100)) throw new Error('Invalid participant');
  if (new Set(inputs.map(input => input.userId)).size !== inputs.length) throw new Error('Participants must be unique');

  let rawShares: number[];
  if (splitType === SplitType.EQUAL) {
    rawShares = inputs.map(() => totalCents / inputs.length);
  } else {
    const units = inputs.map(input => input.shareUnits);
    if (units.some(value => typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1_000_000_000)) throw new Error('Share values must be non-negative finite numbers within limits');
    const values = units as number[];
    if (splitType === SplitType.DISH_COUNT) {
      const totalUnits = values.reduce((sum, value) => sum + value, 0);
      if (totalUnits <= 0) throw new Error('Total units must be greater than zero for DISH_COUNT');
      rawShares = values.map(value => totalCents * value / totalUnits);
    } else if (splitType === SplitType.PERCENTAGE) {
      const totalPercentage = values.reduce((sum, value) => sum + value, 0);
      if (Math.abs(totalPercentage - 100) > 0.010000001) throw new Error('Percentages must sum to 100');
      rawShares = values.map(value => totalCents * value / totalPercentage);
    } else if (splitType === SplitType.CUSTOM_AMOUNT) {
      const customCents = values.map(moneyToCents);
      if (customCents.reduce((sum, value) => sum + value, 0) !== totalCents) throw new Error('Custom amounts must sum to total amount');
      rawShares = customCents;
    } else {
      throw new Error('Invalid split type');
    }
  }

  const shares = rawShares.map((value, index) => ({ index, cents: Math.floor(value), remainder: value - Math.floor(value) }));
  const remainder = totalCents - shares.reduce((sum, share) => sum + share.cents, 0);
  if (remainder < 0 || remainder > shares.length) throw new Error('Unable to allocate shares safely');
  shares.sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (let index = 0; index < remainder; index++) shares[index].cents++;
  shares.sort((a, b) => a.index - b.index);
  return shares.map((share, index) => ({ userId: inputs[index].userId, amountOwed: share.cents / 100 }));
}

export function simplifyDebts(balances: Record<string, number>): Settlement[] {
  const entries = Object.entries(balances).map(([userId, amount]) => {
    if (!Number.isFinite(amount)) throw new Error('Balances must be finite');
    return { userId, cents: Math.round(amount * 100) };
  }).filter(entry => Math.abs(entry.cents) > 0);
  const total = entries.reduce((sum, entry) => sum + entry.cents, 0);
  if (total !== 0) {
    throw new Error('Balances must sum to zero');
  }
  const debtors = entries.filter(entry => entry.cents < 0).map(entry => ({ userId: entry.userId, cents: -entry.cents }));
  const creditors = entries.filter(entry => entry.cents > 0).map(entry => ({ userId: entry.userId, cents: entry.cents }));
  // A deterministic linear fallback guarantees bounded latency for larger groups.
  const greedyDebtors = debtors.map(item => ({ ...item }));
  const greedyCreditors = creditors.map(item => ({ ...item }));
  const greedy: Settlement[] = [];
  let di = 0, ci = 0;
  while (di < greedyDebtors.length && ci < greedyCreditors.length) {
    const amount = Math.min(greedyDebtors[di].cents, greedyCreditors[ci].cents);
    greedy.push({ fromUser: greedyDebtors[di].userId, toUser: greedyCreditors[ci].userId, amount: amount / 100 });
    greedyDebtors[di].cents -= amount;
    greedyCreditors[ci].cents -= amount;
    if (!greedyDebtors[di].cents) di++;
    if (!greedyCreditors[ci].cents) ci++;
  }
  if (entries.length > 10) return greedy;
  let best: Settlement[] = greedy;
  let searchBudget = 5000;

  const search = (debtorIndex: number, remainingCreditors: number[], current: Settlement[]) => {
    if (--searchBudget < 0) return;
    while (debtorIndex < debtors.length && debtors[debtorIndex].cents === 0) debtorIndex++;
    if (debtorIndex === debtors.length){
      if (!best || current.length < best.length) best = [...current];
      return;
    }
    if (best && current.length >= best.length){
      return;
    }
    const debtor = debtors[debtorIndex];
    const seen = new Set<number>();
    for (let index = 0; index < remainingCreditors.length; index++) {
      const credit = remainingCreditors[index];
      if (credit === 0 || seen.has(credit)) continue;
      seen.add(credit);
      const amount = Math.min(debtor.cents, credit);
      const nextCreditors = [...remainingCreditors];
      nextCreditors[index] -= amount;
      const previous = debtors[debtorIndex].cents;
      debtors[debtorIndex].cents -= amount;
      current.push({ fromUser: debtor.userId, toUser: creditors[index].userId, amount: amount / 100 });
      search(debtorIndex, nextCreditors, current);
      current.pop();
      debtors[debtorIndex].cents = previous;
    }
  };
  search(0, creditors.map(creditor => creditor.cents), []);
  return best || [];
}

