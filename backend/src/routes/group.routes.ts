import { asyncHandler } from '../utils/http';
import { Router } from 'express';
import { generalApiLimiter } from '../middlewares/rateLimiter';
import { getGroups, createGroup, joinGroup, addGroupMember, updateGroupMember } from '../controllers/group.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { authorizeGroupAdmin } from '../middlewares/authorization.middleware';

const router = Router();

router.get('/', authenticate, generalApiLimiter, asyncHandler(getGroups));
router.post('/', authenticate, generalApiLimiter, asyncHandler(createGroup));
router.post('/join', authenticate, generalApiLimiter, asyncHandler(joinGroup));
router.post('/:id/members', authenticate, generalApiLimiter, authorizeGroupAdmin, asyncHandler(addGroupMember));
router.put('/:id/members/:userId', authenticate, generalApiLimiter, authorizeGroupAdmin, asyncHandler(updateGroupMember));

export default router;
