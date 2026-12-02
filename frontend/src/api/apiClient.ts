export const API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '');
export class ApiError extends Error { constructor(message: string, public status: number) { super(message); } }
const pending = new Set<AbortController>();
export function cancelApiRequests() { for (const controller of pending) controller.abort(); pending.clear(); }
export async function apiResponse(path: string, options: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  pending.add(controller);
  const abort = () => controller.abort();
  options.signal?.addEventListener('abort', abort, { once: true });
  if (options.signal?.aborted) controller.abort();
  const timer = window.setTimeout(abort, 20000);
  try {
    const response = await fetch(API_BASE + path, { ...options, signal: controller.signal, credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-SplitLedger-Client': 'web', ...options.headers } });
    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'Request failed' }));
      if (response.status === 401 && !['/auth/me', '/auth/login', '/auth/signup', '/auth/verification', '/auth/operator-bootstrap'].includes(path)) window.dispatchEvent(new Event('splitledger:session-expired'));
      throw new ApiError(error.error || 'Request failed', response.status);
    }
    return response;
  } finally { window.clearTimeout(timer); pending.delete(controller); options.signal?.removeEventListener('abort', abort); }
}
export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> { return (await apiResponse(path, options)).json(); }
export async function apiList<T>(path: string, signal?: AbortSignal): Promise<T[]> {
  const result: T[] = [];
  for (let offset = 0; offset < 10000; offset += 200) {
    const rows = await apiFetch<T[]>(path + (path.includes('?') ? '&' : '?') + 'limit=200&offset=' + offset, { signal });
    result.push(...rows);
    if (rows.length < 200) return result;
  }
  throw new Error('This history is too large to load at once. Use a monthly export.');
}
export const idempotencyKey = () => crypto.randomUUID();
