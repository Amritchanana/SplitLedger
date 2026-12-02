import { randomUUID } from 'crypto';
import { prisma } from '../db';
import { HttpError } from '../utils/http';

export function guestKey(groupId: string, name: string) {
  return groupId + ':' + name.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
}
export async function createGuest(groupId: string, name: string) {
  const label = name.trim();
  if (label.length < 2 || label.length > 80 || !/\p{L}/u.test(label)) throw new HttpError(400, 'Guest names must have 2 to 80 characters, including a letter');
  return prisma.$transaction(async tx => {
    const group = await tx.group.findUnique({ where: { id: groupId } });
    if (!group || group.whatsapp_group_id?.endsWith('@g.us')) throw new HttpError(400, 'Real WhatsApp groups require actual participants');
    const key = guestKey(groupId, label);
    const user = await tx.user.upsert({ where: { guest_key: key }, update: {}, create: { name: label, phoneNumber: 'guest:' + randomUUID(), is_guest: true, guest_key: key } });
    await tx.groupMember.upsert({ where: { group_id_user_id: { group_id: groupId, user_id: user.id } }, update: { active: true }, create: { group_id: groupId, user_id: user.id } });
    return user;
  });
}
