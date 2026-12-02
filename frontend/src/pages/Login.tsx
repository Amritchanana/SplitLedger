import PhoneVerification, { Verification } from '../components/PhoneVerification';
import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { loginApi } from '../api/authApi';
import { useAuth } from '../context/AuthContext';
import Button from '../components/Button';

export default function Login() {
  const [phoneNumber, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { login } = useAuth();
  const [countryCode, setCountryCode] = useState('91');
  const [verification, setVerification] = useState<Verification>({ challengeId: '', code: '' });
  const fullPhone = countryCode + phoneNumber.replace(/\D/g, '');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { user } = await loginApi(fullPhone, password, verification.challengeId, verification.code);
      login(user);
      navigate('/dashboard');
    } catch (err: any) {
      setError(err.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-100px)] -mx-4 -my-4 flex justify-end bg-[radial-gradient(circle_at_20%_20%,rgba(216,171,90,.28),transparent_28%),linear-gradient(135deg,#3d1724_0%,#702b40_45%,#f7eee3_45%,#fffaf2_100%)] px-6 py-12 sm:px-12 lg:px-20">
      <div className="w-full max-w-md self-center rounded-2xl border border-wood-200/70 bg-cream-50/95 p-8 shadow-2xl backdrop-blur sm:p-10">
      <h2 className="text-3xl font-bold mb-2 text-wine-900">Welcome back</h2>
      <p className="text-gray-500 mb-6">Login to SplitLedger</p>

      {error && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">
          {error}
        </div>
      )}

      <form onSubmit={handleLogin} className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Phone Number</label>
          <div className="flex gap-2"><select value={countryCode} onChange={e => setCountryCode(e.target.value)} className="rounded-lg border border-gray-300 bg-white p-3"><option value="91">+91</option><option value="1">+1</option><option value="44">+44</option></select><input type="tel" aria-label="Phone number" autoComplete="tel-national" className="min-w-0 flex-1 rounded-lg border border-gray-300 p-3 focus:outline-none focus:ring-2 focus:ring-wine-600" placeholder="9876543210" value={phoneNumber} onChange={e => setPhone(e.target.value)} required /></div>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Password</label>
          <input
            type="password" aria-label="Password" autoComplete="current-password"
            className="w-full rounded-lg border border-gray-300 p-3 focus:outline-none focus:ring-2 focus:ring-blue-500"
            value={password}
            onChange={e => setPassword(e.target.value)}
            required
          />
        </div>
        <PhoneVerification phoneNumber={fullPhone} value={verification} onChange={setVerification} />
        <Button
          type="submit"
          disabled={loading}
          isLoading={loading}
          className="w-full"
        >
          Login
        </Button>
      </form>

      <p className="mt-4 text-center text-gray-500 text-sm">
        Don't have an account?{' '}
        <Link to="/signup" className="text-wine-600 font-medium hover:underline">
          Sign up
        </Link>
      </p>
      <p className="mt-2 text-center text-sm">
        <Link to="/setup-operator" className="text-wine-600 hover:underline">
          First deployment? Set up the operator account
        </Link>
      </p>
      </div>
    </div>
  );
}
