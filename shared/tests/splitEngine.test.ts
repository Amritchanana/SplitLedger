import { calculateSplits, simplifyDebts } from '../src/splitEngine';
import { SplitType, SplitInput } from '../src/types';

describe('splitEngine', () => {
  describe('calculateSplits', () => {
    it('rejects excess currency precision and unsafe totals', () => {
      expect(() => calculateSplits(10.001, SplitType.EQUAL, [{ userId: 'A' }])).toThrow('decimal');
      expect(() => calculateSplits(1e20, SplitType.EQUAL, [{ userId: 'A' }])).toThrow();
    });
    it('normalizes tolerated percentage rounding without crashing or losing cents', () => {
      const result = calculateSplits(10000, SplitType.PERCENTAGE, [{ userId: 'A', shareUnits: 50 }, { userId: 'B', shareUnits: 49.995 }]);
      expect(result.reduce((sum, split) => sum + Math.round(split.amountOwed * 100), 0)).toBe(1000000);
    });
    it('should split equally', () => {
      const inputs: SplitInput[] = [{ userId: 'A' }, { userId: 'B' }, { userId: 'C' }];
      const result = calculateSplits(300, SplitType.EQUAL, inputs);
      expect(result).toEqual([
        { userId: 'A', amountOwed: 100 },
        { userId: 'B', amountOwed: 100 },
        { userId: 'C', amountOwed: 100 }
      ]);
    });

    it('should split by dish count', () => {
      const inputs: SplitInput[] = [
        { userId: 'A', shareUnits: 2 },
        { userId: 'B', shareUnits: 1.5 },
        { userId: 'C', shareUnits: 1.5 }
      ];
      const result = calculateSplits(500, SplitType.DISH_COUNT, inputs);
      expect(result).toEqual([
        { userId: 'A', amountOwed: 200 },
        { userId: 'B', amountOwed: 150 },
        { userId: 'C', amountOwed: 150 }
      ]);
    });

    it('should split by percentage', () => {
      const inputs: SplitInput[] = [
        { userId: 'A', shareUnits: 50 },
        { userId: 'B', shareUnits: 25 },
        { userId: 'C', shareUnits: 25 }
      ];
      const result = calculateSplits(200, SplitType.PERCENTAGE, inputs);
      expect(result).toEqual([
        { userId: 'A', amountOwed: 100 },
        { userId: 'B', amountOwed: 50 },
        { userId: 'C', amountOwed: 50 }
      ]);
    });

    it('should throw if percentage does not sum to 100', () => {
      const inputs: SplitInput[] = [
        { userId: 'A', shareUnits: 50 },
        { userId: 'B', shareUnits: 40 }
      ];
      expect(() => calculateSplits(100, SplitType.PERCENTAGE, inputs)).toThrow('Percentages must sum to 100');
    });

    it('should split by custom amount', () => {
      const inputs: SplitInput[] = [
        { userId: 'A', shareUnits: 150 },
        { userId: 'B', shareUnits: 50 }
      ];
      const result = calculateSplits(200, SplitType.CUSTOM_AMOUNT, inputs);
      expect(result).toEqual([
        { userId: 'A', amountOwed: 150 },
        { userId: 'B', amountOwed: 50 }
      ]);
    });

    it('should conserve cents when an equal split rounds', () => {
      const result = calculateSplits(100, SplitType.EQUAL, [{ userId: 'A' }, { userId: 'B' }, { userId: 'C' }]);
      expect(result).toEqual([
        { userId: 'A', amountOwed: 33.34 },
        { userId: 'B', amountOwed: 33.33 },
        { userId: 'C', amountOwed: 33.33 }
      ]);
      expect(result.reduce((sum, split) => sum + split.amountOwed, 0)).toBe(100);
    });

    it('should reject invalid share values', () => {
      expect(() => calculateSplits(100, SplitType.DISH_COUNT, [{ userId: 'A', shareUnits: -1 }])).toThrow('non-negative');
      expect(() => calculateSplits(100, SplitType.EQUAL, [{ userId: 'A' }, { userId: 'A' }])).toThrow('unique');
    });
  });

  describe('simplifyDebts', () => {
    it('bounds runtime for larger groups and conserves every debt', () => {
      const balances = { a: -19, b: -23, c: -31, d: -37, e: -41, f: -43, g: -47, h: -59, i: 17, j: 29, k: 37, l: 43, m: 53, n: 61, o: 60 };
      const result = simplifyDebts(balances);
      expect(result.length).toBeLessThanOrEqual(14);
      for (const [id, balance] of Object.entries(balances)) {
        const transferred = result.reduce((sum, s) => sum + (s.fromUser === id ? s.amount : 0) - (s.toUser === id ? s.amount : 0), 0);
        expect(transferred).toBeCloseTo(-balance, 2);
      }
    });
    it('should simplify simple debts', () => {
      const balances = {
        'A': -50, // owes 50
        'B': 50   // owed 50
      };
      const settlements = simplifyDebts(balances);
      expect(settlements).toEqual([
        { fromUser: 'A', toUser: 'B', amount: 50 }
      ]);
    });

    it('should simplify complex debts', () => {
      // A owes 100, B owes 50, C is owed 150
      const balances = {
        'A': -100,
        'B': -50,
        'C': 150
      };
      const settlements = simplifyDebts(balances);
      expect(settlements).toEqual([
        { fromUser: 'A', toUser: 'C', amount: 100 },
        { fromUser: 'B', toUser: 'C', amount: 50 }
      ]);
    });

    it('should find the minimum transfer count for balanced pairs', () => {
      const settlements = simplifyDebts({ A: -5, B: -5, C: 5, D: 5 });
      expect(settlements).toHaveLength(2);
      expect(settlements.reduce((sum, settlement) => sum + settlement.amount, 0)).toBe(10);
    });
  });
});

