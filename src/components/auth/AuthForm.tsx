'use client';

import { useState } from 'react';
import { signIn, signUp, signOut, enableMFA, verifyMFA, unenrollMFA, listMFAFactors, updateProfile, acceptTerms, revokeSession, revokeAllSessions, createAPIKey, revokeAPIKey, listAPIKeys } from '@/lib/auth/client';
import { useAuth } from '@/lib/auth/client';

export function SignInForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    const result = await signIn(email, password);
    if (result.error) {
      setError(result.error);
    } else {
      window.location.href = '/dashboard';
    }
    setLoading(false);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && <div className="text-red-600 text-sm">{error}</div>}
      <div>
        <label htmlFor="email" className="block text-sm font-medium text-gray-700">Email</label>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoComplete="email"
          className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500"
        />
      </div>
      <div>
        <label htmlFor="password" className="block text-sm font-medium text-gray-700">Password</label>
        <div className="relative">
          <input
            id="password"
            type={showPassword ? 'text' : 'password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
            className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 pr-10"
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700"
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" /></svg>
            ) : (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
            )}
          </button>
        </div>
      </div>
      <div className="flex items-center">
        <input
          id="rememberMe"
          type="checkbox"
          checked={rememberMe}
          onChange={(e) => setRememberMe(e.target.checked)}
          className="h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300 rounded"
        />
        <label htmlFor="rememberMe" className="ml-2 block text-sm text-gray-700">Remember me</label>
      </div>
      <button
        type="submit"
        disabled={loading}
        className="w-full py-2 px-4 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50"
      >
        {loading ? 'Signing in...' : 'Sign In'}
      </button>
    </form>
  );
}

export function SignUpForm() {
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (password !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    if (password.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }

    if (!/^[a-zA-Z0-9_]+$/.test(username)) {
      setError('Username can only contain letters, numbers, and underscores');
      return;
    }

    if (username.length < 3 || username.length > 30) {
      setError('Username must be 3-30 characters');
      return;
    }

    setLoading(true);

    const result = await signUp(email, password, username, { full_name: username });
    if (result.error) {
      setError(result.error);
    } else {
      alert('Check your email to confirm your account.');
    }
    setLoading(false);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && <div className="text-red-600 text-sm">{error}</div>}
      <div>
        <label htmlFor="username" className="block text-sm font-medium text-gray-700">Username</label>
        <input
          id="username"
          type="text"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          required
          autoComplete="username"
          minLength={3}
          maxLength={30}
          pattern="[a-zA-Z0-9_]+"
          className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500"
        />
        <p className="mt-1 text-xs text-gray-500">3-30 characters, letters, numbers, underscores only</p>
      </div>
      <div>
        <label htmlFor="email" className="block text-sm font-medium text-gray-700">Email</label>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoComplete="email"
          className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500"
        />
      </div>
      <div>
        <label htmlFor="password" className="block text-sm font-medium text-gray-700">Password</label>
        <div className="relative">
          <input
            id="password"
            type={showPassword ? 'text' : 'password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="new-password"
            minLength={8}
            className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 pr-10"
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700"
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" /></svg>
            ) : (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
            )}
          </button>
        </div>
      </div>
      <div>
        <label htmlFor="confirmPassword" className="block text-sm font-medium text-gray-700">Confirm Password</label>
        <div className="relative">
          <input
            id="confirmPassword"
            type={showPassword ? 'text' : 'password'}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            autoComplete="new-password"
            minLength={8}
            className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 pr-10"
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700"
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" /></svg>
            ) : (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
            )}
          </button>
        </div>
      </div>
      <button
        type="submit"
        disabled={loading}
        className="w-full py-2 px-4 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50"
      >
        {loading ? 'Creating account...' : 'Create Account'}
      </button>
    </form>
  );
}

export function SignInForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    const result = await signIn(email, password);
    if (result.error) {
      setError(result.error);
    } else {
      window.location.href = '/dashboard';
    }
    setLoading(false);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && <div className="text-red-600 text-sm">{error}</div>}
      <div>
        <label htmlFor="email" className="block text-sm font-medium text-gray-700">Email</label>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoComplete="email"
          className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500"
        />
      </div>
      <div>
        <label htmlFor="password" className="block text-sm font-medium text-gray-700">Password</label>
        <div className="relative">
          <input
            id="password"
            type={showPassword ? 'text' : 'password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
            className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 pr-10"
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700"
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" /></svg>
            ) : (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
            )}
          </button>
        </div>
      </div>
      <div className="flex items-center">
        <input
          id="rememberMe"
          type="checkbox"
          checked={rememberMe}
          onChange={(e) => setRememberMe(e.target.checked)}
          className="h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300 rounded"
        />
        <label htmlFor="rememberMe" className="ml-2 block text-sm text-gray-700">Remember me</label>
      </div>
      <button
        type="submit"
        disabled={loading}
        className="w-full py-2 px-4 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50"
      >
        {loading ? 'Signing in...' : 'Sign In'}
      </button>
    </form>
  );
}

export function MFASection() {
  const { user } = useAuth();
  const [factors, setFactors] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [challengeId, setChallengeId] = useState<string | null>(null);

  const loadFactors = async () => {
    const result = await listMFAFactors();
    if (result.factors) setFactors(result.factors.all || []);
  };

  const handleEnroll = async () => {
    setEnrolling(true);
    const result = await enableMFA();
    if (result.factor) {
      setQrCode(result.factor.qr_code);
      setSecret(result.factor.secret);
      setChallengeId(result.factor.id);
    }
    setEnrolling(false);
  };

  const handleVerify = async () => {
    if (!challengeId || verifyCode.length !== 6) return;
    const result = await verifyMFA(verifyCode, challengeId);
    if (!result.error) {
      setQrCode(null);
      setSecret(null);
      setChallengeId(null);
      setVerifyCode('');
      loadFactors();
    } else {
      alert(result.error);
    }
  };

  const handleUnenroll = async (factorId: string) => {
    if (!confirm('Remove this MFA factor?')) return;
    const result = await unenrollMFA(factorId);
    if (!result.error) loadFactors();
  };

  return (
    <div className="space-y-6">
      <h3 className="text-lg font-medium">Two-Factor Authentication</h3>

      {factors.filter(f => f.factor_type === 'totp' && f.status === 'verified').length === 0 ? (
        <div className="p-4 border rounded-lg bg-yellow-50">
          <p className="text-yellow-800 mb-4">No authenticator app configured. Add one to secure your account.</p>
          <button
            onClick={handleEnroll}
            disabled={enrolling}
            className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700"
          >
            {enrolling ? 'Setting up...' : 'Add Authenticator App'}
          </button>
        </div>
      ) : (
        <div className="p-4 border rounded-lg bg-green-50">
          <p className="text-green-800 mb-2">MFA is enabled. You have {factors.filter(f => f.factor_type === 'totp' && f.status === 'verified').length} verified factor(s).</p>
        </div>
      )}

      {qrCode && (
        <div className="p-4 border rounded-lg bg-white">
          <h4 className="font-medium mb-2">Scan QR Code with Authenticator App</h4>
          <img src={qrCode} alt="QR Code" className="mx-auto mb-4" />
          <p className="text-sm text-gray-600 mb-2">Secret: <code className="bg-gray-100 px-1 rounded">{secret}</code></p>
          <div className="flex gap-2">
            <input
              type="text"
              value={verifyCode}
              onChange={(e) => setVerifyCode(e.target.value)}
              maxLength={6}
              placeholder="6-digit code"
              className="w-24 px-2 py-1 border rounded"
            />
            <button
              onClick={handleVerify}
              className="px-4 py-1 bg-blue-600 text-white rounded hover:bg-blue-700"
            >
              Verify
            </button>
          </div>
        </div>
      )}

      <div className="border-t pt-6">
        <h4 className="font-medium mb-3">Configured Factors</h4>
        <ul className="space-y-2">
          {factors.map(factor => (
            <li key={factor.id} className="flex items-center justify-between p-3 border rounded">
              <div>
                <span className="font-medium capitalize">{factor.factor_type}</span>
                <span className={`ml-2 px-2 py-0.5 text-xs rounded ${factor.status === 'verified' ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800'}`}>
                  {factor.status}
                </span>
                {factor.friendly_name && <span className="ml-2 text-sm text-gray-500">{factor.friendly_name}</span>}
              </div>
              {factor.status === 'verified' && (
                <button
                  onClick={() => handleUnenroll(factor.id)}
                  className="text-red-600 hover:text-red-800 text-sm"
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function SessionsSection() {
  const { user } = useAuth();
  const [sessions, setSessions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h3 className="text-lg font-medium">Active Sessions</h3>
        <button
          onClick={() => revokeAllSessions().then(() => setSessions([]))}
          className="text-red-600 hover:text-red-800 text-sm"
        >
          Revoke All Sessions
        </button>
      </div>

      {sessions.length === 0 ? (
        <p className="text-gray-500">Loading sessions...</p>
      ) : (
        <ul className="space-y-2">
          {sessions.map((session: any) => (
            <li key={session.id} className="flex items-center justify-between p-3 border rounded">
              <div>
                <p className="font-medium">{session.device_name || 'Unknown Device'}</p>
                <p className="text-sm text-gray-500">
                  {session.ip} • Last active: {new Date(session.last_used_at).toLocaleString()}
                </p>
              </div>
              <button
                onClick={() => revokeSession(session.id).then(() => setSessions(s => s.filter(s => s.id !== session.id)))}
                className="text-red-600 hover:text-red-800 text-sm"
              >
                Revoke
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function APIKeysSection() {
  const [keys, setKeys] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [selectedScopes, setSelectedScopes] = useState<string[]>([]);

  const scopes = [
    'projects:read',
    'projects:write',
    'simulations:read',
    'simulations:write',
    'exports:read',
    'exports:write',
    'teams:read',
    'teams:write',
  ];

  const loadKeys = async () => {
    const result = await listAPIKeys();
    if (result.keys) setKeys(result.keys);
    setLoading(false);
  };

  const handleCreate = async () => {
    if (!name) return;
    setCreating(true);
    const formData = new FormData();
    formData.append('name', name);
    selectedScopes.forEach(s => formData.append('scopes', s));
    const result = await createAPIKey(formData);
    if (result.key) {
      alert(`API Key: ${result.key}\n\nSave this now - it won't be shown again!`);
      setName('');
      setSelectedScopes([]);
      if (result.keyData) setKeys([result.keyData, ...keys]);
    }
    setCreating(false);
  };

  const handleRevoke = async (keyId: string) => {
    if (!confirm('Revoke this API key?')) return;
    const result = await revokeAPIKey(keyId);
    if (!result.error) setKeys(keys.filter(k => k.id !== keyId));
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h3 className="text-lg font-medium">API Keys</h3>
        <div className="flex gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Key name"
            className="px-3 py-1 border rounded w-48"
          />
          <select
            multiple
            value={selectedScopes}
            onChange={(e) => setSelectedScopes(Array.from(e.target.selectedOptions).map(o => o.value))}
            className="px-3 py-1 border rounded w-60 h-24"
          >
            {scopes.map(scope => (
              <option key={scope} value={scope}>{scope}</option>
            ))}
          </select>
          <button
            onClick={handleCreate}
            disabled={creating || !name}
            className="px-4 py-1 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50"
          >
            {creating ? 'Creating...' : 'Create Key'}
          </button>
        </div>
      </div>

      {loading ? (
        <p>Loading...</p>
      ) : keys.length === 0 ? (
        <p className="text-gray-500">No API keys yet. Create one to access the API.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b">
                <th className="pb-2">Name</th>
                <th className="pb-2">Prefix</th>
                <th className="pb-2">Scopes</th>
                <th className="pb-2">Status</th>
                <th className="pb-2">Last Used</th>
                <th className="pb-2"></th>
              </tr>
            </thead>
            <tbody>
              {keys.map(key => (
                <tr key={key.id} className="border-b">
                  <td className="py-2">{key.name}</td>
                  <td className="py-2 font-mono">{key.key_prefix}...</td>
                  <td className="py-2">
                    <div className="flex flex-wrap gap-1">
                      {key.scopes.map((s: string) => (
                        <span key={s} className="px-1.5 py-0.5 text-xs bg-gray-100 rounded">{s}</span>
                      ))}
                    </div>
                  </td>
                  <td className="py-2">
                    {key.revoked_at ? (
                      <span className="text-red-600">Revoked</span>
                    ) : key.expires_at && new Date(key.expires_at) < new Date() ? (
                      <span className="text-yellow-600">Expired</span>
                    ) : (
                      <span className="text-green-600">Active</span>
                    )}
                  </td>
                  <td className="py-2 text-sm text-gray-500">
                    {key.last_used_at ? new Date(key.last_used_at).toLocaleDateString() : 'Never'}
                  </td>
                  <td className="py-2">
                    {!key.revoked_at && (
                      <button
                        onClick={() => revokeAPIKey(key.id)}
                        className="text-red-600 hover:text-red-800 text-sm"
                      >
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function ProfileForm() {
  const { user } = useAuth();
  const [fullName, setFullName] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState('en');
  const [timezone, setTimezone] = useState('UTC');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const formData = new FormData();
    formData.append('fullName', fullName);
    formData.append('preferredLanguage', preferredLanguage);
    formData.append('timezone', timezone);
    const result = await updateProfile(formData);
    if (result.error) alert(result.error);
    else alert('Profile updated');
    setSaving(false);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label htmlFor="fullName" className="block text-sm font-medium">Full Name</label>
        <input
          id="fullName"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500"
        />
      </div>
      <div>
        <label htmlFor="preferredLanguage" className="block text-sm font-medium">Language</label>
        <select
          id="preferredLanguage"
          value={preferredLanguage}
          onChange={(e) => setPreferredLanguage(e.target.value)}
          className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500"
        >
          <option value="en">English</option>
          <option value="es">Spanish</option>
          <option value="fr">French</option>
          <option value="de">German</option>
          <option value="zh">Chinese</option>
        </select>
      </div>
      <div>
        <label htmlFor="timezone" className="block text-sm font-medium">Timezone</label>
        <select
          id="timezone"
          value={timezone}
          onChange={(e) => setTimezone(e.target.value)}
          className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500"
        >
          <option value="UTC">UTC</option>
          <option value="America/New_York">Eastern Time</option>
          <option value="America/Chicago">Central Time</option>
          <option value="America/Denver">Mountain Time</option>
          <option value="America/Los_Angeles">Pacific Time</option>
          <option value="Europe/London">London</option>
          <option value="Europe/Paris">Paris</option>
          <option value="Asia/Tokyo">Tokyo</option>
        </select>
      </div>
      <button type="submit" disabled={saving} className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50">
        {saving ? 'Saving...' : 'Save Changes'}
      </button>
    </form>
  );
}

export function TermsAcceptance() {
  const [accepted, setAccepted] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleAccept = async () => {
    setLoading(true);
    const result = await acceptTerms();
    if (result.error) alert(result.error);
    else {
      setAccepted(true);
      window.location.reload();
    }
    setLoading(false);
  };

  return (
    <div className="p-6 border rounded-lg bg-yellow-50">
      <h3 className="text-lg font-medium mb-4">Terms of Service & Privacy Policy</h3>
      <div className="prose max-h-64 overflow-y-auto mb-4">
        <p>By using framework-labs, you agree to our <a href="/terms" className="text-blue-600 underline">Terms of Service</a> and <a href="/privacy" className="text-blue-600 underline">Privacy Policy</a>.</p>
        <p>Your data will be processed in accordance with GDPR and CCPA. You can request data deletion at any time.</p>
      </div>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={accepted}
          onChange={(e) => setAccepted(e.target.checked)}
          className="h-4 w-4 text-blue-600"
        />
        <span>I have read and agree to the Terms of Service and Privacy Policy</span>
      </label>
      <button
        onClick={handleAccept}
        disabled={!accepted || loading}
        className="mt-4 px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50"
      >
        {loading ? 'Accepting...' : 'Accept & Continue'}
      </button>
    </div>
  );
}