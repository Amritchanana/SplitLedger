import { Router } from 'express';
import authRoutes from './auth.routes';
import groupRoutes from './group.routes';
import expenseRoutes from './expense.routes';

import whatsappRoutes from './whatsapp.routes';

const router = Router();

router.use('/auth', authRoutes);
router.use('/whatsapp', whatsappRoutes);
router.use('/groups', groupRoutes);
router.use('/groups', expenseRoutes); // expense routes depend on /groups/:id

export default router;

