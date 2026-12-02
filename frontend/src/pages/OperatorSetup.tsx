import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { bootstrapOperatorApi } from '../api/authApi';
import { useAuth } from '../context/AuthContext';
import Button from '../components/Button';

export default function OperatorSetup() {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [secret, setSecret] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { login } = useAuth();

  const handleSetup = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { user } = await bootstrapOperatorApi(name.trim(), password, secret);
      login(user);
      navigate('/dashboard');
    } catch (err: any) {
      setError(err.message || 'Operator setup failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-100px)] -mx-4 -my-4 flex justify-end bg-[radial-gradient(circle_at_20%_20%,rgba(216,171,90,.28),transparent_28%),linear-gradient(135deg,#3d1724_0%,#702b40_45%,#f7eee3_45%,#fffaf2_100%)] px-6 py-12 sm:px-12 lg:px-20">
      <div className="w-full max-w-md self-center rounded-2xl border border-wood-200/70 bg-cream-50/95 p-8 shadow-2xl backdrop-blur sm:p-10">
        <h2 className="mb-2 text-3xl font-bold text-wine-900">Operator setup or recovery</h2>
        <p className="mb-6 text-sm text-gray-500">
          Use the temporary setup secret and operator password. If the account does not exist, enter a name to create it;
          otherwise this restores dashboard access for the configured <code className="mx-1">WHATSAPP_OPERATOR_PHONE</code>.
        </p>

        {error && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

        <form onSubmit={handleSetup} className="space-y-4">
          <label className="block text-sm font-medium text-gray-700">
            Full name (only needed for first-time setup)
            <input
              type="text"
              autoComplete="name"
              className="mt-1 w-full rounded-lg border border-gray-300 p-3 focus:outline-none focus:ring-2 focus:ring-wine-600"
              value={name}
              onChange={event => setName(event.target.value)}
              minLength={2}
              maxLength={80}
            />
          </label>
          <label className="block text-sm font-medium text-gray-700">
            Password
            <input
              type="password"
              autoComplete="current-password"
              className="mt-1 w-full rounded-lg border border-gray-300 p-3 focus:outline-none focus:ring-2 focus:ring-wine-600"
              value={password}
              onChange={event => setPassword(event.target.value)}
              minLength={8}
              required
            />
            <span className="mt-1 block text-xs text-gray-500">At least 8 characters; at most 72 UTF-8 bytes.</span>
          </label>
          <label className="block text-sm font-medium text-gray-700">
            Temporary setup secret
            <input
              type="password"
              autoComplete="off"
              className="mt-1 w-full rounded-lg border border-gray-300 p-3 focus:outline-none focus:ring-2 focus:ring-wine-600"
              value={secret}
              onChange={event => setSecret(event.target.value)}
              required
            />
          </label>
          <Button type="submit" disabled={loading} isLoading={loading} className="w-full">
            Continue
          </Button>
        </form>

        <p className="mt-5 text-center text-sm text-gray-500">
          Already set up? <Link to="/login" className="font-medium text-wine-600 hover:underline">Log in</Link>
        </p>
      </div>
    </div>
  );
}
