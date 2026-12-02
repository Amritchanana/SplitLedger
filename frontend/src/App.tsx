import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, Link } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './context/AuthContext';
import MainLayout from './components/MainLayout';
const Login = lazy(() => import('./pages/Login'));
const Signup = lazy(() => import('./pages/Signup'));
const OperatorSetup = lazy(() => import('./pages/OperatorSetup'));
const LandingPage = lazy(() => import('./pages/LandingPage'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const GroupDetail = lazy(() => import('./pages/GroupDetail'));
const DashboardPages = lazy(() => import('./pages/DashboardPages'));
const WhatsAppConnect = lazy(() => import('./pages/WhatsAppConnect'));
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 10000, refetchInterval: 60000 } } });
function ProtectedRoute({ children, operator = false }: { children: React.ReactNode; operator?: boolean }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (operator && !user.isOperator) return <p>Only the bot operator can manage the WhatsApp connection.</p>;
  return <>{children}</>;
}
function AppRoutes() {
  const { isAuthenticated, loading, authError } = useAuth();
  if (loading) return <p className="p-8" role="status">Checking your session…</p>;
  return <MainLayout>{authError && <p role="alert" className="mb-4 rounded border border-amber-300 bg-amber-50 p-3">{authError}</p>}<Suspense fallback={<p role="status">Loading…</p>}><Routes>
    <Route path="/" element={isAuthenticated ? <Navigate to="/dashboard" replace /> : <LandingPage />} />
    <Route path="/login" element={<Login />} /><Route path="/signup" element={<Signup />} /><Route path="/setup-operator" element={<OperatorSetup />} />
    <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
    <Route path="/group/:id" element={<ProtectedRoute><GroupDetail /></ProtectedRoute>} />
    <Route path="/whatsapp" element={<ProtectedRoute operator><WhatsAppConnect /></ProtectedRoute>} />
    {(['expenses', 'analytics', 'visualizations', 'settlements', 'settings'] as const).map(page => <Route key={page} path={'/' + page} element={<ProtectedRoute><DashboardPages page={page} /></ProtectedRoute>} />)}
    <Route path="*" element={<p>Page not found. <Link to="/">Go home</Link></p>} />
  </Routes></Suspense></MainLayout>;
}
export default function App() { return <QueryClientProvider client={queryClient}><AuthProvider><AppRoutes /></AuthProvider></QueryClientProvider>; }
