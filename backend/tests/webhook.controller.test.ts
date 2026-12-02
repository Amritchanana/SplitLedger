import { parseSplitCommand, parseUnitAssignments, parseMemberNames, findMemberInList } from '../src/controllers/webhook.controller';

describe('webhook controller parsing', () => {
  describe('findMemberInList edge cases', () => {
    const mockMembers = [
      { user: { id: 'u1', name: 'Rohit Sharma', phoneNumber: '919876543210' } },
      { user: { id: 'u2', name: 'Amit Kumar', phoneNumber: '918765432109' } },
      { user: { id: 'u3', name: 'Pooja', phoneNumber: '917654321098' } }
    ];

    it('matches exact full name', () => {
      const match = findMemberInList('Rohit Sharma', mockMembers);
      expect(match?.user.id).toBe('u1');
    });

    it('matches first name', () => {
      const match = findMemberInList('Amit', mockMembers);
      expect(match?.user.id).toBe('u2');
    });

    it('matches phone number or phone ending', () => {
      const match = findMemberInList('919876543210', mockMembers);
      expect(match?.user.id).toBe('u1');
      const matchSuffix = findMemberInList('9876543210', mockMembers);
      expect(matchSuffix?.user.id).toBe('u1');
    });

    it('rejects short numbers at the place of names (e.g. "123", "500", "0")', () => {
      expect(findMemberInList('123', mockMembers)).toBeNull();
      expect(findMemberInList('500', mockMembers)).toBeNull();
      expect(findMemberInList('0', mockMembers)).toBeNull();
      expect(findMemberInList('12345', mockMembers)).toBeNull();
    });

    it('rejects missing or empty names', () => {
      expect(findMemberInList('', mockMembers)).toBeNull();
      expect(findMemberInList('   ', mockMembers)).toBeNull();
    });

    it('rejects names of strangers not in group', () => {
      expect(findMemberInList('Donald Trump', mockMembers)).toBeNull();
      expect(findMemberInList('John Doe', mockMembers)).toBeNull();
    });

    it('rejects "bot" tag as member name', () => {
      expect(findMemberInList('@bot', mockMembers)).toBeNull();
      expect(findMemberInList('bot', mockMembers)).toBeNull();
    });
  });
  describe('parseSplitCommand', () => {
    it('parses "split 690 of dinner"', () => {
      const result = parseSplitCommand('split 690 of dinner');
      expect(result).toEqual({ amount: 690, description: 'dinner' });
    });

    it('parses "@bot split 690 of dinner"', () => {
      const result = parseSplitCommand('@bot split 690 of dinner');
      expect(result).toEqual({ amount: 690, description: 'dinner' });
    });

    it('parses "@bot split 2000 at cafe"', () => {
      const result = parseSplitCommand('@bot split 2000 at cafe');
      expect(result).toEqual({ amount: 2000, description: 'cafe' });
    });

    it('parses "@bot split 1500 for groceries"', () => {
      const result = parseSplitCommand('@bot split 1500 for groceries');
      expect(result).toEqual({ amount: 1500, description: 'groceries' });
    });

    it('parses "@bot split 500 on pizza"', () => {
      const result = parseSplitCommand('@bot split 500 on pizza');
      expect(result).toEqual({ amount: 500, description: 'pizza' });
    });

    it('parses "@bot split 350 lunch"', () => {
      const result = parseSplitCommand('@bot split 350 lunch');
      expect(result).toEqual({ amount: 350, description: 'lunch' });
    });

    it('parses "@bot split 1000"', () => {
      const result = parseSplitCommand('@bot split 1000');
      expect(result).toEqual({ amount: 1000, description: 'Expense' });
    });

    it('parses amounts with commas: "@bot split 2,500.50 for dinner"', () => {
      const result = parseSplitCommand('@bot split 2,500.50 for dinner');
      expect(result).toEqual({ amount: 2500.5, description: 'dinner' });
    });

    it('returns null for invalid amount: "@bot split abc"', () => {
      const result = parseSplitCommand('@bot split abc');
      expect(result).toBeNull();
    });

    it('returns null for non-split message: "@bot hello"', () => {
      const result = parseSplitCommand('@bot hello');
      expect(result).toBeNull();
    });
  });

  describe('parseUnitAssignments', () => {
    it('parses "@alice 2 @bob 1.5"', () => {
      const result = parseUnitAssignments('@alice 2 @bob 1.5');
      expect(result).toEqual({ alice: 2, bob: 1.5 });
    });

    it('parses "@bot @alice: 2, @bob: 3"', () => {
      const result = parseUnitAssignments('@bot @alice: 2, @bob: 3');
      expect(result).toEqual({ alice: 2, bob: 3 });
    });

    it('parses plain names "alice 2 bob 1.5"', () => {
      const result = parseUnitAssignments('alice 2 bob 1.5');
      expect(result).toEqual({ alice: 2, bob: 1.5 });
    });
  });

  describe('parseMemberNames', () => {
    it('parses tagged members: "@bot @alice @bob"', () => {
      const result = parseMemberNames('@bot @alice @bob');
      expect(result).toEqual(['alice', 'bob']);
    });

    it('parses comma-separated names: "alice, bob and charlie"', () => {
      const result = parseMemberNames('alice, bob and charlie');
      expect(result).toEqual(['alice', 'bob', 'charlie']);
    });
  });
});

