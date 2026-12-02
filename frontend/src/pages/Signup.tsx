import PhoneVerification, { Verification } from '../components/PhoneVerification';
import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { signupApi } from '../api/authApi';
import { useAuth } from '../context/AuthContext';
import Button from '../components/Button';

export default function Signup() {
  const [name, setName] = useState('');
  const [phoneNumber, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { login } = useAuth();
  const [countryCode, setCountryCode] = useState('91');
  const [verification, setVerification] = useState<Verification>({ challengeId: '', code: '' });
  const fullPhone = countryCode + phoneNumber.replace(/\D/g, '');

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!name.trim() || name.trim().length < 2) {
      setError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (!/^[1-9]\d{7,14}$/.test(fullPhone)) {
      setError('Please enter 8 to 15 digits including your selected country code.');
      return;
    }
    if (!password || password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    setLoading(true);
    try {
      const { user } = await signupApi(name.trim(), fullPhone, password, verification.challengeId, verification.code);
      login(user);
      navigate('/dashboard');
    } catch (err: any) {
      setError(err.message || 'Signup failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-100px)] -mx-4 -my-4 flex justify-end bg-[radial-gradient(circle_at_20%_20%,rgba(216,171,90,.28),transparent_28%),linear-gradient(135deg,#3d1724_0%,#702b40_45%,#f7eee3_45%,#fffaf2_100%)] px-6 py-12 sm:px-12 lg:px-20">
      <div className="w-full max-w-md self-center rounded-2xl border border-wood-200/70 bg-cream-50/95 p-8 shadow-2xl backdrop-blur sm:p-10">
      <h2 className="text-3xl font-bold mb-2 text-wine-900">Create account</h2>
      <p className="text-gray-500 mb-6">Join SplitLedger to track group expenses</p>

      {error && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">
          {error}
        </div>
      )}

      <form onSubmit={handleSignup} className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Full Name</label>
          <input
            type="text"
            className="w-full rounded-lg border border-gray-300 p-3 focus:outline-none focus:ring-2 focus:ring-wine-600"
            placeholder="Amrit Singh"
            value={name}
            onChange={e => setName(e.target.value)}
            required
            autoComplete="name"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">WhatsApp Phone Number</label>
          <div className="flex gap-2">
            <select 
              value={countryCode} 
              onChange={e => setCountryCode(e.target.value)} 
              className="rounded-lg border border-gray-300 bg-white p-3 font-medium text-gray-700 focus:outline-none focus:ring-2 focus:ring-wine-600"
            >
              <option value="91">+91 (IN)</option>
              <option value="1">+1 (US/CA)</option>
              <option value="44">+44 (UK)</option>
              <option value="971">+971 (UAE)</option>
              <option value="65">+65 (SG)</option>
              <option value="61">+61 (AU)</option>
            </select>
            <input 
              type="tel" 
              className="min-w-0 flex-1 rounded-lg border border-gray-300 p-3 focus:outline-none focus:ring-2 focus:ring-wine-600" 
              placeholder="9876543210" 
              value={phoneNumber} 
              onChange={e => setPhone(e.target.value)} 
              required 
              autoComplete="tel"
            />
          </div>
          <p className="mt-1 text-xs text-gray-400">Use the same number you use on WhatsApp to sync group bills.</p>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Password</label>
          <input
            type="password"
            className="w-full rounded-lg border border-gray-300 p-3 focus:outline-none focus:ring-2 focus:ring-wine-600"
            placeholder="At least 8 characters"
            value={password}
            onChange={e => setPassword(e.target.value)}
            required
            autoComplete="new-password"
            minLength={8}
          />
        </div>
        <PhoneVerification phoneNumber={fullPhone} value={verification} onChange={setVerification} />
        <Button
          type="submit"
          disabled={loading}
          isLoading={loading}
          className="w-full mt-2"
        >
          Create Account
        </Button>
      </form>

      <p className="mt-5 text-center text-gray-500 text-sm">
        Already have an account?{' '}
        <Link to="/login" className="text-wine-600 font-semibold hover:underline">
          Log in
        </Link>
      </p>
      </div>
    </div>
  );
}
