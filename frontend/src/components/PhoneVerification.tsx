import { useEffect, useRef, useState } from 'react';
import { requestVerification } from '../api/authApi';
export interface Verification { challengeId: string; code: string; }
export default function PhoneVerification({ phoneNumber, value, onChange }: { phoneNumber: string; value: Verification; onChange: (value: Verification) => void }) {
  const [sending, setSending] = useState(false), [error, setError] = useState('');
  const currentPhone = useRef(phoneNumber);
  currentPhone.current = phoneNumber;
  useEffect(() => { onChange({ challengeId: '', code: '' }); setError(''); }, [phoneNumber, onChange]);
  const send = async () => {
    setSending(true); setError('');
    const recipient = phoneNumber;
    try { const result = await requestVerification(recipient); if (currentPhone.current === recipient) onChange({ challengeId: result.challengeId, code: '' }); }
    catch (e: any) { setError(e.message || 'Unable to send verification code'); }
    finally { setSending(false); }
  };
  return <div className="space-y-2"><button type="button" onClick={send} disabled={sending || !/^[1-9]\d{7,14}$/.test(phoneNumber)} className="text-sm font-semibold text-wine-700 underline disabled:opacity-50">{sending ? 'Sending…' : value.challengeId ? 'Resend WhatsApp code' : 'Send WhatsApp verification code'}</button>
    {value.challengeId && <p className="text-xs text-gray-600">Code sent. Valid for five minutes; request another after one minute.</p>}
    <label className="block text-sm font-medium">Verification code<input aria-label="WhatsApp verification code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={value.code} onChange={e => onChange({ ...value, code: e.target.value.replace(/\D/g, '') })} className="mt-1 w-full rounded-lg border p-3" placeholder="Six-digit WhatsApp code" /></label>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </div>;
}
