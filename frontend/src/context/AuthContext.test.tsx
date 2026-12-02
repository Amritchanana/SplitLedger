import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
vi.mock('../api/authApi', () => ({ meApi: vi.fn(), logoutApi: vi.fn() }));
import { meApi, logoutApi } from '../api/authApi';
import { AuthProvider, useAuth } from './AuthContext';
const a = { id: 'a', name: 'Amrit', phoneNumber: '919000000000', isOperator: false };
const b = { id: 'b', name: 'Rohan', phoneNumber: '919000000001', isOperator: false };
function Probe() {
  const auth = useAuth();
  return <><span>{auth.loading ? 'checking' : auth.user?.name || 'signed out'}</span><button onClick={() => auth.login(b)}>Switch account</button><button onClick={() => void auth.logout()}>Logout</button><span>{auth.authError}</span></>;
}
describe('private auth state', () => {
  beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); vi.mocked(meApi).mockResolvedValue({ user: a }); vi.mocked(logoutApi).mockResolvedValue({ success: true }); });
  afterEach(cleanup);
  const setup = () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><AuthProvider><Probe /></AuthProvider></QueryClientProvider>);
    return client;
  };
  it('does not trust corrupt or legacy localStorage sessions', async () => {
    localStorage.setItem('user', '{invalid json'); localStorage.setItem('token', 'old-token');
    setup(); await screen.findByText('Amrit');
    expect(localStorage.getItem('user')).toBeNull(); expect(localStorage.getItem('token')).toBeNull();
  });
  it('clears previous account financial caches when switching accounts', async () => {
    const client = setup(); await screen.findByText('Amrit'); client.setQueryData(['groups'], [{ name: 'Private-A' }]);
    fireEvent.click(screen.getByText('Switch account')); await screen.findByText('Rohan');
    expect(client.getQueryData(['groups'])).toBeUndefined();
  });
  it('revokes the server session before completing logout and clears cached data', async () => {
    const client = setup(); await screen.findByText('Amrit'); client.setQueryData(['groups'], ['secret']);
    fireEvent.click(screen.getByText('Logout')); await screen.findByText('signed out');
    expect(logoutApi).toHaveBeenCalledTimes(1); expect(client.getQueryData(['groups'])).toBeUndefined();
  });
  it('shows failed logout so a live server session is not silently left behind', async () => {
    vi.mocked(logoutApi).mockRejectedValue(new Error('offline')); setup(); await screen.findByText('Amrit');
    fireEvent.click(screen.getByText('Logout')); await waitFor(() => expect(screen.getByText(/Logout could not be completed/)).toBeTruthy());
  });
});
