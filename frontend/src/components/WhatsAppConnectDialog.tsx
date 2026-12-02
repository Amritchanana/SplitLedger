import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Loader2, QrCode, X } from 'lucide-react';
import { connectWhatsApp, disconnectWhatsApp, getWhatsAppStatus } from '../api/whatsappApi';
import Dialog from './Dialog';
import Button from './Button';

export default function WhatsAppConnectDialog({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const { data, error, isLoading } = useQuery({
    queryKey: ['whatsapp-status'],
    queryFn: getWhatsAppStatus,
    refetchInterval: query => {
      const status = query.state.data?.status;
      return status === 'QR_READY' || status === 'INITIALIZING' || status === 'AUTHENTICATED' ? 3000 : 12000;
    }
  });
  const connectMutation = useMutation({
    mutationFn: connectWhatsApp,
    onSuccess: status => queryClient.setQueryData(['whatsapp-status'], status)
  });
  const disconnectMutation = useMutation({
    mutationFn: disconnectWhatsApp,
    onSuccess: status => queryClient.setQueryData(['whatsapp-status'], status)
  });

  const status = data?.status;
  const ready = status === 'READY';
  const waiting = status === 'INITIALIZING' || status === 'AUTHENTICATED' || connectMutation.isPending;
  const message = connectMutation.error?.message || disconnectMutation.error?.message || (error instanceof Error ? error.message : null) || data?.error;

  return (
    <Dialog onClose={onClose} label="Connect WhatsApp">
      <section className="relative w-full max-w-lg rounded-2xl bg-[#fbfcf8] p-6 text-[#1f3a2e] shadow-xl">
        <button type="button" onClick={onClose} aria-label="Close WhatsApp connection dialog" className="absolute right-4 top-4 rounded-lg p-2 text-[#718078] hover:bg-[#eef4ec]">
          <X size={20} />
        </button>
        <div className="pr-10">
          <p className="text-xs font-bold uppercase tracking-[.2em] text-[#d96c42]">WhatsApp integration</p>
          <h2 className="mt-1 text-2xl font-bold">Connect your WhatsApp</h2>
          <p className="mt-1 text-sm text-[#718078]">Scan this QR code from WhatsApp on your phone to link the bot.</p>
        </div>

        {message && (
          <div role="alert" className="mt-5 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            <AlertCircle size={18} className="shrink-0" />
            <span>{message}</span>
          </div>
        )}

        <div className="mt-6 flex min-h-64 flex-col items-center justify-center rounded-xl border border-[#dce5d9] bg-white p-5 text-center">
          {ready ? (
            <div className="space-y-2">
              <CheckCircle2 size={42} className="mx-auto text-emerald-600" />
              <p className="font-semibold text-emerald-800">WhatsApp bot is connected</p>
              {data?.botInfo?.phone && <p className="text-sm text-[#718078]">Connected number: +{data.botInfo.phone}</p>}
              {data?.autoLogoutAt && <p className="text-xs text-[#718078]">Automatic logout after inactivity: {new Date(data.autoLogoutAt).toLocaleString()}</p>}
            </div>
          ) : status === 'QR_READY' && data?.qrCode ? (
            <div className="space-y-3">
              <img src={data?.qrCode} alt="WhatsApp linking QR code" className="mx-auto h-56 w-56" />
              <p className="text-sm font-semibold">Scan with WhatsApp &gt; Linked Devices</p>
              <p className="text-xs text-[#718078]">
                Keep this code private and scan it before it expires.
                {data.qrExpiresAt && ` Expires at ${new Date(data.qrExpiresAt).toLocaleTimeString()}.`}
              </p>
            </div>
          ) : waiting ? (
            <div className="space-y-3">
              <Loader2 size={36} className="mx-auto animate-spin text-[#1f5b43]" />
              <p className="text-sm font-semibold">{status === 'AUTHENTICATED' ? 'WhatsApp authenticated; finishing setup…' : 'Starting WhatsApp and preparing a QR code…'}</p>
            </div>
          ) : (
            <div className="space-y-3">
              <QrCode size={38} className="mx-auto text-[#1f5b43]" />
              <p className="text-sm font-semibold">{isLoading ? 'Checking WhatsApp connection…' : 'WhatsApp is not connected yet'}</p>
              <p className="max-w-xs text-xs text-[#718078]">Start the connection to display a QR code here.</p>
            </div>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-3">
          {ready ? (
            <Button variant="secondary" onClick={() => disconnectMutation.mutate()} isLoading={disconnectMutation.isPending} className="text-red-700">
              Disconnect
            </Button>
          ) : (
            <Button onClick={() => connectMutation.mutate()} isLoading={connectMutation.isPending || waiting} disabled={waiting}>
              {status === 'ERROR' || status === 'DISCONNECTED' || !status ? 'Connect WhatsApp' : 'Preparing QR code'}
            </Button>
          )}
        </div>
      </section>
    </Dialog>
  );
}
