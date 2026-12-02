import { apiFetch } from './apiClient';

export interface WhatsAppStatusResponse {
  status: 'DISCONNECTED' | 'INITIALIZING' | 'QR_READY' | 'AUTHENTICATED' | 'READY' | 'ERROR';
  qrCode: string | null;
  botInfo: {
    phone?: string;
    name?: string;
    pushname?: string;
  } | null;
  error: string | null;
  updatedAt: string;
  qrExpiresAt: string | null;
  autoLogoutAt: string | null;
}

export const getWhatsAppStatus = async (): Promise<WhatsAppStatusResponse> => {
  return apiFetch<WhatsAppStatusResponse>('/whatsapp/status');
};

export const connectWhatsApp = async (): Promise<WhatsAppStatusResponse> => {
  return apiFetch<WhatsAppStatusResponse>('/whatsapp/connect', {
    method: 'POST'
  });
};

export const disconnectWhatsApp = async (): Promise<WhatsAppStatusResponse> => {
  return apiFetch<WhatsAppStatusResponse>('/whatsapp/disconnect', {
    method: 'POST'
  });
};

