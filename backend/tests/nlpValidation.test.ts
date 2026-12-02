import { validateIntent } from '../src/services/nlpParser';
describe('untrusted AI output validation', () => {
  it('rejects nonfinite confidence and invented intents', () => {
    expect(() => validateIntent({ intent: 'EXPENSE', confidence: NaN })).toThrow();
    expect(() => validateIntent({ intent: 'DELETE_EVERYTHING', confidence: 1 })).toThrow();
  });
  it('rejects unsafe or malformed settlement amounts', () => {
    for (const amount of [-10, Infinity, '500', 1.001]) expect(() => validateIntent({ intent: 'SETTLE', confidence: 1, settlement: { toUser: 'Rohan', amount } })).toThrow();
  });
  it('rejects expenses without typed participant and split data', () => {
    expect(() => validateIntent({ intent: 'EXPENSE', confidence: 1, expense: { totalAmount: 520, description: 'Breakfast', payerName: 'Amrit', splitType: 'DISH_COUNT', isAllMembers: true, isPayerIncluded: true, participants: [{ name: 'Rohan', shareUnits: '1' }] } })).toThrow();
  });
});
