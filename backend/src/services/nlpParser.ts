import Groq from 'groq-sdk';
import { moneyToCents } from 'shared';

export interface ParsedParticipant {
  name: string;
  shareUnits?: number | null; // dish units, percentage, or custom amount
}

export interface ParsedExpense {
  totalAmount: number;
  description: string;
  payerName: string;
  isPayerIncluded: boolean;
  splitType: 'EQUAL' | 'DISH_COUNT' | 'PERCENTAGE' | 'CUSTOM_AMOUNT';
  isAllMembers: boolean;
  participants: ParsedParticipant[];
}

export interface ParsedSettlement {
  toUser: string;
  amount: number;
}

export interface ParsedSplitIntent {
  intent: 'EXPENSE' | 'BALANCE' | 'SETTLE' | 'HELP' | 'CANCEL' | 'UNKNOWN';
  confidence: number;
  expense?: ParsedExpense | null;
  settlement?: ParsedSettlement | null;
  missingInformation?: string | null;
}

export function validateIntent(value: unknown): ParsedSplitIntent {
  const data = value as any;
  const shortText = (v: unknown, max = 80) => typeof v === 'string' && v.length > 0 && v.length <= max;
  if (!data || !['EXPENSE', 'BALANCE', 'SETTLE', 'HELP', 'CANCEL', 'UNKNOWN'].includes(data.intent) || typeof data.confidence !== 'number' || !Number.isFinite(data.confidence) || data.confidence < 0 || data.confidence > 1) throw new Error('Invalid AI intent');
  if (data.missingInformation != null && !shortText(data.missingInformation, 500)) throw new Error('Invalid clarification');
  if (data.intent === 'EXPENSE' && !data.missingInformation) {
    const exp = data.expense;
    if (!exp || !shortText(exp.description, 500) || !shortText(exp.payerName) || typeof exp.isPayerIncluded !== 'boolean' || typeof exp.isAllMembers !== 'boolean' || !['EQUAL', 'DISH_COUNT', 'PERCENTAGE', 'CUSTOM_AMOUNT'].includes(exp.splitType) || !Array.isArray(exp.participants) || exp.participants.length > 200) throw new Error('Invalid AI expense');
    if (moneyToCents(exp.totalAmount) <= 0) throw new Error('Invalid expense amount');
    if (exp.participants.some((p: any) => !p || !shortText(p.name) || p.shareUnits != null && (typeof p.shareUnits !== 'number' || !Number.isFinite(p.shareUnits) || p.shareUnits < 0 || p.shareUnits > 1000000000))) throw new Error('Invalid AI participants');
  }
  if (data.intent === 'SETTLE') {
    if (!data.settlement || !shortText(data.settlement.toUser) || moneyToCents(data.settlement.amount) <= 0) throw new Error('Invalid AI settlement');
  }
  return data as ParsedSplitIntent;
}

export async function parseMessageWithLLM(
  message: string,
  senderName: string,
  groupMembers: string[]
): Promise<ParsedSplitIntent> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    return {
      intent: 'UNKNOWN',
      confidence: 0,
      missingInformation: 'GROQ_API_KEY is not configured.'
    };
  }

  // Read credentials at request time, after startup has loaded the environment.
  if (message.length > 4000 || groupMembers.length > 200) return { intent: 'UNKNOWN', confidence: 0, missingInformation: 'Message or group exceeds supported limits.' };
  const groq = new Groq({ apiKey, timeout: 20000, maxRetries: 0 });

  const prompt = `You are an expert expense parser for WhatsApp bill-splitting bot SplitLedger.
    Analyze the user message and extract structured data in JSON.

    Group members: ${JSON.stringify(groupMembers)}
    Message sender: "${senderName}"

    JSON Schema:
    {
    "intent": "EXPENSE" | "BALANCE" | "SETTLE" | "HELP" | "CANCEL" | "UNKNOWN",
    "confidence": number,
    "expense": {
        "totalAmount": number,
        "description": string,
        "payerName": string,
        "isPayerIncluded": boolean,
        "splitType": "EQUAL" | "DISH_COUNT" | "PERCENTAGE" | "CUSTOM_AMOUNT",
        "isAllMembers": boolean,
        "participants": [ { "name": string, "shareUnits": number | null } ]
    } | null,
    "settlement": {
        "toUser": string,
        "amount": number
    } | null,
    "missingInformation": string | null
    }

    Rules:
    1. Intent:
    - "EXPENSE": Adding or splitting any bill, food, ride, expense, payment.
    - "BALANCE": Checking who owes whom, group balances, summaries (e.g., "what's the balance", "who owes what", "hisaab").
    - "SETTLE": Recording a payment/transfer between users (e.g. "I paid Rohit 500", "settled 200 with Amit").
    - "HELP": Asking how to use bot or commands.
    - "CANCEL": Cancelling current operation ("cancel", "stop", "exit").
    - "UNKNOWN": Irrelevant or cannot understand.
    2. For "EXPENSE":
    - Match participant and payer names closely to the provided Group members list.
    - If sender says "I paid", "paid by me", or does not specify payer, payerName is "${senderName}".
    - If user says 'all', 'everyone', 'whole group' or doesn't mention specific participants, set isAllMembers: true and list all Group members in participants.
    - If a name mentioned is purely numeric (e.g. '12345') or is not recognized in Group members, do NOT invent a member. Flag it in "missingInformation".
    - If splitType is DISH_COUNT, shareUnits is the count/plates. If PERCENTAGE, shareUnits is the percentage. If CUSTOM_AMOUNT, shareUnits is the currency amount.
    - If totalAmount is missing, 0, or negative, set "missingInformation" explaining that the amount is missing.
    3. Return ONLY valid JSON matching the schema. No markdown formatting, no code fences.`;

  const models = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'];
  let lastError: any = null;

  for (const model of models) {
    try {
      const completion = await groq.chat.completions.create({
        model,
        messages: [
          { role: 'system', content: prompt },
          { role: 'user', content: message }
        ],
        response_format: { type: 'json_object' },
        temperature: 0.1
      });

      const content = completion.choices[0]?.message?.content?.trim();
      if (content) {
        if (content.length > 20000) throw new Error('AI response too large');
        return validateIntent(JSON.parse(content));
      }
    } catch (err: any) {
      lastError = err;
      if (err?.status === 401 || err?.status === 403) {
        break; // Changing models cannot fix authentication or permission errors.
      }
      console.warn(`[nlpParser] Model ${model} unavailable or returned invalid data; trying fallback.`);
    }
  }

  console.error('[nlpParser] Parsing unavailable:', lastError?.status || 'invalid response or network failure');
  return {
    intent: 'UNKNOWN',
    confidence: 0,
    missingInformation: 'Natural-language parsing is unavailable. Use /help for supported commands.'
  };
}
