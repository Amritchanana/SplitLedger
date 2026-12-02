import { apiFetch, apiList } from './apiClient';

export interface Group {
  id: string;
  name: string;
  created_at: string;
  created_by: string;
  invite_code?: string;
  whatsapp_group_id?: string;
  members: { user: { id: string; name: string } }[];
}

export const getGroups = (): Promise<Group[]> =>
  apiList<Group>('/groups');

export const createGroup = (name: string, participants: { phoneNumber: string; name: string }[] = []): Promise<Group> =>
  apiFetch<Group>('/groups', {
    method: 'POST',
    body: JSON.stringify({ name, participants })
  });

export const addGroupMember = (groupId: string, phoneNumber: string, name: string) =>
  apiFetch(`/groups/${groupId}/members`, { method: 'POST', body: JSON.stringify({ phoneNumber, name }) });

export const updateGroupMember = (groupId: string, userId: string, name: string) =>
  apiFetch(`/groups/${groupId}/members/${userId}`, { method: 'PUT', body: JSON.stringify({ name }) });

export const joinGroup = (inviteCode: string): Promise<Group> =>
  apiFetch<Group>('/groups/join', {
    method: 'POST',
    body: JSON.stringify({ inviteCode })
  });
