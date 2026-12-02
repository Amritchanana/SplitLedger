import { Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../middlewares/auth.middleware';
import { HttpError, phone, text, page } from '../utils/http';
import { publicUserSelect } from '../utils/publicUser';

const membersInclude = { members: { where: { active: true }, include: { user: { select: publicUserSelect } } } } as const;
function groupResponse(group: any, userId: string) {
  return { ...group, invite_code: group.created_by === userId && !group.whatsapp_group_id ? group.invite_code : undefined,
    members: group.members?.map((member: any) => ({ ...member, user: { ...member.user, name: (member.alias || member.user.name) + (member.user.is_guest ? ' (unverified guest)' : '') } })) };
}
export const getGroups = async (req: AuthRequest, res: Response) => {
  const groups = await prisma.group.findMany({
    where: { members: { some: { user_id: req.user!.id, active: true } } },
    include: membersInclude, orderBy: [{ created_at: 'desc' }, { id: 'asc' }], ...page(req)
  });
  res.json(groups.map(group => groupResponse(group, req.user!.id)));
};
export const createGroup = async (req: AuthRequest, res: Response) => {
  const name = text(req.body.name, 'Group name', 100);
  const participants = req.body.participants ?? [];
  if (!Array.isArray(participants) || participants.length > 199) throw new HttpError(400, 'At most 199 additional participants are allowed');
  const parsed = participants.map(participant => ({ phoneNumber: phone(participant?.phoneNumber), name: text(participant?.name, 'Participant name', 80, 2) }));
  const created = await prisma.$transaction(async tx => {
    const group = await tx.group.create({ data: { name, created_by: req.user!.id, members: { create: { user_id: req.user!.id } } } });
    for (const participant of parsed) {
      const user = await tx.user.upsert({ where: { phoneNumber: participant.phoneNumber }, update: {}, create: participant, select: publicUserSelect });
      await tx.groupMember.upsert({
        where: { group_id_user_id: { group_id: group.id, user_id: user.id } },
        update: {}, create: { group_id: group.id, user_id: user.id, alias: participant.name }
      });
    }
    return tx.group.findUniqueOrThrow({ where: { id: group.id }, include: membersInclude });
  });
  res.json(groupResponse(created, req.user!.id));
};
export const addGroupMember = async (req: AuthRequest, res: Response) => {
  const group = await prisma.group.findUnique({ where: { id: req.params.id } });
  if (!group || group.created_by !== req.user!.id) throw new HttpError(403, 'Only the group owner can add members');
  if (group.whatsapp_group_id?.endsWith('@g.us')) throw new HttpError(400, 'Add members in WhatsApp so phone identity and membership can be verified');
  const phoneNumber = phone(req.body.phoneNumber);
  const name = text(req.body.name, 'Participant name', 80, 2);
  const member = await prisma.$transaction(async tx => {
    if (await tx.groupMember.count({ where: { group_id: group.id, active: true } }) >= 200) throw new HttpError(400, 'Group member limit reached');
    const user = await tx.user.upsert({ where: { phoneNumber }, update: {}, create: { phoneNumber, name }, select: publicUserSelect });
    await tx.groupMember.upsert({ where: { group_id_user_id: { group_id: group.id, user_id: user.id } },
      update: { active: true, alias: name }, create: { group_id: group.id, user_id: user.id, alias: name } });
    return { ...user, name };
  }, { isolationLevel: 'Serializable' });
  res.json(member);
};
export const updateGroupMember = async (req: AuthRequest, res: Response) => {
  const name = text(req.body.name, 'Participant name', 80, 2);
  const membership = await prisma.groupMember.findUnique({ where: { group_id_user_id: { group_id: req.params.id, user_id: req.params.userId } } });
  if (!membership?.active) throw new HttpError(404, 'Member not found');
  await prisma.groupMember.update({ where: { group_id_user_id: { group_id: req.params.id, user_id: req.params.userId } }, data: { alias: name } });
  res.json({ id: req.params.userId, name });
};
export const joinGroup = async (req: AuthRequest, res: Response) => {
  const inviteCode = text(req.body.inviteCode, 'Invite code', 100);
  const group = await prisma.group.findUnique({ where: { invite_code: inviteCode } });
  if (!group || group.whatsapp_group_id) throw new HttpError(404, 'Invalid invite code');
  await prisma.$transaction(async tx => {
    if (await tx.groupMember.count({ where: { group_id: group.id, active: true } }) >= 200) throw new HttpError(400, 'Group member limit reached');
    await tx.groupMember.upsert({ where: { group_id_user_id: { group_id: group.id, user_id: req.user!.id } }, update: { active: true }, create: { group_id: group.id, user_id: req.user!.id } });
  }, { isolationLevel: 'Serializable' });
  res.json({ id: group.id, name: group.name });
};
