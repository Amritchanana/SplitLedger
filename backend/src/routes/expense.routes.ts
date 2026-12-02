import { asyncHandler } from '../utils/http';
import { Router } from 'express';
import { getExpenses, createExpense, updateExpense } from '../controllers/expense.controller';
import { getBalances, getSettlementHistory, settleBalance } from '../controllers/balance.controller';
import { getAnalytics } from '../controllers/analytics.controller';
import { getStatement } from '../controllers/statement.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { authorizeGroupMember } from '../middlewares/authorization.middleware';
import { generalApiLimiter } from '../middlewares/rateLimiter';

const router = Router();

router.use(authenticate);
router.use(generalApiLimiter);
router.use('/:id', authorizeGroupMember);

router.get('/:id/expenses', asyncHandler(getExpenses));
router.post('/:id/expenses', asyncHandler(createExpense));
router.put('/:id/expenses/:expenseId', asyncHandler(updateExpense));
router.get('/:id/balances', asyncHandler(getBalances));
router.get('/:id/settlements', asyncHandler(getSettlementHistory));
router.post('/:id/settle', asyncHandler(settleBalance));
router.get('/:id/analytics', asyncHandler(getAnalytics));
router.get('/:id/statement', asyncHandler(getStatement));

export default router;
