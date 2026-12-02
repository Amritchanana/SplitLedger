import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { 
  QrCode, 
  RefreshCw, 
  Smartphone, 
  AlertCircle, 
  LogOut, 
  MessageSquare,
  ShieldCheck,
  HelpCircle
} from 'lucide-react';
import { getWhatsAppStatus, connectWhatsApp, disconnectWhatsApp, WhatsAppStatusResponse } from '../api/whatsappApi';
import Button from '../components/Button';
import Card from '../components/Card';

export default function WhatsAppConnect() {
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);

  // Poll every 3 seconds while waiting for QR scan or initialization, or 12 seconds when ready
  const { data, isLoading, error } = useQuery<WhatsAppStatusResponse>({
    queryKey: ['whatsapp-status'],
    queryFn: getWhatsAppStatus,
    refetchInterval: (queryData) => {
      const status = queryData.state.data?.status;
      if (status === 'QR_READY' || status === 'INITIALIZING' || status === 'AUTHENTICATED') {
        return 3000;
      }
      return 12000;
    }
  });

  const connectMutation = useMutation({
    mutationFn: connectWhatsApp,
    onSuccess: (updated) => {
      setActionError(null);
      queryClient.setQueryData(['whatsapp-status'], updated);
    },
    onError: (err: any) => {
      setActionError(err.message || 'Failed to initialize connection');
    }
  });

  const disconnectMutation = useMutation({
    mutationFn: disconnectWhatsApp,
    onSuccess: (updated) => {
      setActionError(null);
      queryClient.setQueryData(['whatsapp-status'], updated);
    },
    onError: (err: any) => {
      setActionError(err.message || 'Failed to disconnect WhatsApp');
    }
  });

  const status = data?.status || 'DISCONNECTED';
  const isReady = status === 'READY';
  const isQrReady = status === 'QR_READY';
  const isInitializing = status === 'INITIALIZING' || connectMutation.isPending;
  const isAuthenticated = status === 'AUTHENTICATED';

  return (
    <div className="mx-auto max-w-4xl space-y-8 py-2">
      {/* Header */}
      <header className="flex flex-col gap-3 border-b border-[#dce5d9] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[.2em] text-[#d96c42]">Integration</p>
          <h1 className="mt-1 font-serif text-3xl font-bold tracking-tight text-[#1f3a2e]">WhatsApp Bot Connection</h1>
          <p className="mt-1 text-sm text-[#718078]">Connect your WhatsApp to enable automated group expense splitting via @bot.</p>
        </div>
        <div className="flex items-center gap-2">
          {isReady ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3.5 py-1.5 text-xs font-semibold text-emerald-800">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              Bot Online & Active
            </span>
          ) : isQrReady ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3.5 py-1.5 text-xs font-semibold text-amber-800">
              <span className="h-2 w-2 rounded-full bg-amber-500" />
              Waiting for QR Scan
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3.5 py-1.5 text-xs font-semibold text-slate-700">
              <span className="h-2 w-2 rounded-full bg-slate-400" />
              Disconnected
            </span>
          )}
        </div>
      </header>

      {/* Errors */}
      {(actionError || error || data?.error) && (
        <div className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertCircle className="shrink-0" size={18} />
          <p>{actionError || (error as any)?.message || data?.error}</p>
        </div>
      )}

      {/* Connected State */}
      {isReady && (
        <div className="grid gap-6 md:grid-cols-[1.4fr_1fr]">
          <Card className="space-y-6 border-[#dce5d9] bg-[#fbfcf8] p-6 shadow-sm">
            <div className="flex items-start gap-4">
              <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-emerald-100 text-emerald-700">
                <ShieldCheck size={26} />
              </div>
              <div>
                <h3 className="text-lg font-bold text-[#1f3a2e]">WhatsApp Bot Connected</h3>
                <p className="text-sm text-[#718078]">Your linked account is active and listening for expense commands in your groups.</p>
              </div>
            </div>

            <div className="space-y-3 rounded-xl border border-[#e2eae0] bg-[#f4f7f2] p-4 text-sm">
              <div className="flex justify-between">
                <span className="text-[#718078]">Connected Account</span>
                <span className="font-semibold text-[#1f3a2e]">{data?.botInfo?.name || 'Linked User'}</span>
              </div>
              {data?.botInfo?.phone && (
                <div className="flex justify-between">
                  <span className="text-[#718078]">Phone Number</span>
                  <span className="font-mono font-medium text-[#1f3a2e]">+{data.botInfo.phone}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-[#718078]">Status</span>
                <span className="font-semibold text-emerald-700">Ready to split</span>
              </div>
              {data?.autoLogoutAt && (
                <div className="flex justify-between gap-4">
                  <span className="text-[#718078]">Auto-logout if inactive</span>
                  <span className="text-right font-medium text-[#1f3a2e]">{new Date(data.autoLogoutAt).toLocaleString()}</span>
                </div>
              )}
            </div>

            <div className="flex gap-3">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => disconnectMutation.mutate()}
                isLoading={disconnectMutation.isPending}
                className="text-red-700 border-red-200 hover:bg-red-50"
              >
                <LogOut size={16} className="mr-2" />
                Disconnect WhatsApp
              </Button>
            </div>
          </Card>

          <Card className="space-y-4 border-[#dce5d9] bg-[#fbfcf8] p-6 text-sm shadow-sm">
            <h4 className="flex items-center gap-2 font-bold text-[#1f3a2e]">
              <MessageSquare size={18} className="text-[#d96c42]" />
              How to use in groups
            </h4>
            <ol className="space-y-2.5 text-xs leading-relaxed text-[#596660]">
              <li className="flex gap-2">
                <span className="font-bold text-[#1f3a2e]">1.</span>
                Add this linked phone number to your friends or flatmates WhatsApp group.
              </li>
              <li className="flex gap-2">
                <span className="font-bold text-[#1f3a2e]">2.</span>
                Whenever someone pays a bill, tag the bot:
                <br />
                <code className="mt-1 block rounded bg-[#eef4ec] p-1 font-mono text-emerald-800">
                  @bot split 690 of dinner
                </code>
              </li>
              <li className="flex gap-2">
                <span className="font-bold text-[#1f3a2e]">3.</span>
                Answer the interactive prompts (Yes/No, Split mode 1-4).
              </li>
              <li className="flex gap-2">
                <span className="font-bold text-[#1f3a2e]">4.</span>
                Type <code className="rounded bg-[#eef4ec] px-1 font-mono text-emerald-800">/balance</code> anytime to see who owes whom.
              </li>
            </ol>
          </Card>
        </div>
      )}

      {/* QR Code / Connect State */}
      {!isReady && (
        <div className="grid gap-6 md:grid-cols-[1.2fr_1fr]">
          <Card className="flex flex-col items-center justify-center p-8 text-center border-[#dce5d9] bg-[#fbfcf8] shadow-sm">
            {isQrReady && data?.qrCode ? (
              <div className="space-y-5">
                <div className="inline-block rounded-2xl border-4 border-white bg-white p-3 shadow-md">
                  <img
                    src={data.qrCode}
                    alt="WhatsApp QR Code"
                    className="h-64 w-64 rounded-lg object-contain"
                  />
                </div>
                <div>
                  <h3 className="font-bold text-[#1f3a2e]">Scan with your phone</h3>
                  <p className="mt-1 text-xs text-[#718078]">
                    Scan before it expires. An unscanned request is stopped automatically.
                    {data.qrExpiresAt && ` Expires at ${new Date(data.qrExpiresAt).toLocaleTimeString()}.`}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => connectMutation.mutate()}
                  isLoading={connectMutation.isPending}
                >
                  <RefreshCw size={14} className="mr-1.5" />
                  Refresh QR Code
                </Button>
              </div>
            ) : isInitializing || isAuthenticated ? (
              <div className="py-12 space-y-4">
                <div className="mx-auto h-12 w-12 animate-spin rounded-full border-4 border-[#dce5d9] border-t-[#d96c42]" />
                <h3 className="font-bold text-[#1f3a2e]">
                  {isAuthenticated ? 'Authenticated! Loading chats...' : 'Starting WhatsApp session...'}
                </h3>
                <p className="max-w-xs text-xs text-[#718078]">
                  {isAuthenticated 
                    ? 'Syncing active groups and contacts. This takes just a moment.' 
                    : 'Setting up headless browser and generating a secure QR code.'}
                </p>
              </div>
            ) : (
              <div className="py-10 space-y-5">
                <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-[#eef4ec] text-[#1f5b43]">
                  <QrCode size={34} />
                </div>
                <div>
                  <h3 className="text-xl font-bold text-[#1f3a2e]">WhatsApp Not Connected</h3>
                  <p className="mt-1.5 max-w-sm text-sm text-[#718078]">
                    Click the button below to generate a QR code and connect your WhatsApp account to SplitLedger.
                  </p>
                </div>
                <Button
                  onClick={() => connectMutation.mutate()}
                  isLoading={connectMutation.isPending || isLoading}
                  size="lg"
                  className="bg-[#1f5b43] hover:bg-[#184835]"
                >
                  <Smartphone size={18} className="mr-2" />
                  Connect WhatsApp via QR Code
                </Button>
              </div>
            )}
          </Card>

          {/* Instructions Column */}
          <Card className="space-y-6 border-[#dce5d9] bg-[#fbfcf8] p-6 shadow-sm">
            <div>
              <h4 className="flex items-center gap-2 font-bold text-[#1f3a2e]">
                <Smartphone size={18} className="text-[#d96c42]" />
                Linking Instructions
              </h4>
              <p className="mt-1 text-xs text-[#718078]">Follow these steps on the mobile device that will host the bot:</p>
            </div>

            <div className="space-y-4 text-sm">
              <div className="flex gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#eef4ec] text-xs font-bold text-[#1f5b43]">1</span>
                <div>
                  <p className="font-semibold text-[#1f3a2e]">Open WhatsApp</p>
                  <p className="text-xs text-[#718078]">On your Android or iPhone device.</p>
                </div>
              </div>

              <div className="flex gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#eef4ec] text-xs font-bold text-[#1f5b43]">2</span>
                <div>
                  <p className="font-semibold text-[#1f3a2e]">Go to Linked Devices</p>
                  <p className="text-xs text-[#718078]">Tap Menu (⋮) on Android or Settings on iPhone, then select <strong>Linked Devices</strong>.</p>
                </div>
              </div>

              <div className="flex gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#eef4ec] text-xs font-bold text-[#1f5b43]">3</span>
                <div>
                  <p className="font-semibold text-[#1f3a2e]">Scan this QR Code</p>
                  <p className="text-xs text-[#718078]">Tap <strong>Link a Device</strong> and point your camera at the QR code on this screen.</p>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-900">
              <p className="flex items-center gap-1.5 font-bold mb-1">
                <HelpCircle size={14} /> Tip for SaaS Reliability
              </p>
              Once linked, SplitLedger securely maintains your session. If you ever unlink your device from WhatsApp, you can return here anytime to generate a fresh QR code with 1 click.
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

