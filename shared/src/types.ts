export enum SplitType {
  EQUAL = 'EQUAL',
  DISH_COUNT = 'DISH_COUNT',
  PERCENTAGE = 'PERCENTAGE',
  CUSTOM_AMOUNT = 'CUSTOM_AMOUNT'
}

export interface SplitInput {
  userId: string;
  shareUnits?: number; // Used for DISH_COUNT (units), PERCENTAGE (%), or CUSTOM_AMOUNT (rupees)
}

export interface SplitResult {
  userId: string;
  amountOwed: number;
}

export interface Settlement {
  fromUser: string;
  toUser: string;
  amount: number;
}

