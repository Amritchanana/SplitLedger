import { prisma } from '../db';

export async function requireGroupMember(groupId: string, userId: string) {
  const membership = await prisma.groupMember.findUnique({
    where: { group_id_user_id: { group_id: groupId, user_id: userId } }
  });
  return membership !== null && membership.active !== false;
}
