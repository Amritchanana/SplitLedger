import { apiFetch } from './apiClient';
export interface User { id: string; name: string; phoneNumber: string; isOperator: boolean; }
export interface AuthResponse { user: User; }
export const requestVerification = (phoneNumber: string) => apiFetch<{ challengeId: string }>('/auth/verification', { method: 'POST', body: JSON.stringify({ phoneNumber }) });
export const loginApi = (phoneNumber: string, password: string, challengeId: string, code: string) =>
  apiFetch<AuthResponse>('/auth/login', { method: 'POST', body: JSON.stringify({ phoneNumber, password, challengeId, code }) });
export const signupApi = (name: string, phoneNumber: string, password: string, challengeId: string, code: string) =>
  apiFetch<AuthResponse>('/auth/signup', { method: 'POST', body: JSON.stringify({ name, phoneNumber, password, challengeId, code }) });
export const bootstrapOperatorApi = (name: string, password: string, secret: string) =>
  apiFetch<AuthResponse>('/auth/operator-bootstrap', { method: 'POST', body: JSON.stringify({ name, password, secret }) });
export const meApi = () => apiFetch<AuthResponse>('/auth/me');
export const logoutApi = () => apiFetch('/auth/logout', { method: 'POST', body: '{}' });
