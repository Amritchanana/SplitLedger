import { describe, it, expect, vi, afterEach } from 'vitest';
import { apiFetch, ApiError, cancelApiRequests } from './apiClient';
afterEach(() => { vi.restoreAllMocks(); });
describe('credentialed API requests', () => {
  it('sends cookies and CSRF protection without localStorage bearer tokens', async () => {
    localStorage.setItem('token', 'stale-token');
    const fetcher = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"ok":true}', { status: 200 }));
    await apiFetch('/groups', { method: 'POST', body: '{}' });
    const options = fetcher.mock.calls[0][1]!;
    expect(options.credentials).toBe('include'); expect(options.headers).toMatchObject({ 'X-SplitLedger-Client': 'web' });
    expect(options.headers).not.toHaveProperty('Authorization');
  });
  it('broadcasts session expiry on protected 401 responses', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"error":"expired"}', { status: 401 }));
    const expired = vi.fn(); window.addEventListener('splitledger:session-expired', expired);
    await expect(apiFetch('/groups')).rejects.toBeInstanceOf(ApiError); expect(expired).toHaveBeenCalledOnce();
    window.removeEventListener('splitledger:session-expired', expired);
  });
  it('aborts in-flight private requests when accounts change', async () => {
    let signal: AbortSignal | undefined;
    vi.spyOn(globalThis, 'fetch').mockImplementation((_path, options) => { signal = options!.signal!; return new Promise((_resolve, reject) => signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))); });
    const request = apiFetch('/groups'); cancelApiRequests();
    await expect(request).rejects.toMatchObject({ name: 'AbortError' }); expect(signal!.aborted).toBe(true);
  });
});
