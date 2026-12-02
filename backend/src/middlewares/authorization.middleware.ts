import { Response, NextFunction } from 'express';
import { prisma } from '../db';
import { AuthRequest } from './auth.middleware';

/**
 * Middleware that verifies the authenticated user is an active member of the requested group.
 * Checks req.params.id, req.params.groupId, or req.body.groupId.
 */
export async function authorizeGroupMember(req: AuthRequest, res: Response, next: NextFunction) {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const groupId = req.params.id || req.params.groupId || req.body.groupId;
  if (!groupId) {
    return res.status(400).json({ error: 'Group ID is required' });
  }

  try {
    const membership = await prisma.groupMember.findUnique({
      where: {
        group_id_user_id: {
          group_id: groupId,
          user_id: userId
        }
      }
    });

    if (!membership || membership.active === false) {
      return res.status(403).json({ error: 'Access denied. You are not a member of this group.' });
    }

    next();
  } catch (error: any) {
    return res.status(500).json({ error: 'Failed to verify group membership authorization' });
  }
}

/**
 * Middleware that verifies the authenticated user is the creator/owner (admin) of the group.
 */
export async function authorizeGroupAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const groupId = req.params.id || req.params.groupId || req.body.groupId;
  if (!groupId) {
    return res.status(400).json({ error: 'Group ID is required' });
  }

  try {
    const group = await prisma.group.findUnique({
      where: { id: groupId }
    });

    if (!group) {
      return res.status(404).json({ error: 'Group not found' });
    }

    if (group.created_by !== userId) {
      return res.status(403).json({ error: 'Forbidden. Only the group administrator can perform this action.' });
    }

    next();
  } catch (error: any) {
    return res.status(500).json({ error: 'Failed to verify admin authorization' });
  }
}

