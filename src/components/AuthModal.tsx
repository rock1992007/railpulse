import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { AuthUser } from '../types/rail';
import { validateAuthInput } from '../utils/railLogic';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (user: AuthUser, token: string) => void;
}

export function AuthModal({ open, onClose, onAuthenticated }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setServerError(null);
    const validation = validateAuthInput({ mode, fullName, email, password });
    setErrors(validation.errors);
    if (!validation.valid) return;

    setSubmitting(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body = mode === 'login' ? { email, password } : { fullName, email, password };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as { user?: AuthUser; token?: string; error?: string };
      if (!res.ok || !data.user || !data.token) {
        setServerError(data.error || 'Authentication failed. Please try again.');
        return;
      }
      onAuthenticated(data.user, data.token);
      setPassword('');
      onClose();
    } catch {
      setServerError('Unable to reach the server. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md bg-white border border-[#E2E6EC] rounded-lg shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E6EC]">
          <div>
            <h2 id="auth-modal-title" className="text-lg font-semibold text-[#0F2942]">
              {mode === 'login' ? 'Sign in to RailPulse' : 'Create your account'}
            </h2>
            <p className="text-xs text-[#5A6577] mt-0.5">
              Save tickets, track platform changes, and view your trip history.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="p-2 text-[#5A6577] hover:text-[#0F2942] rounded-md hover:bg-[#F1F4F8] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-6 pt-5">
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#F1F4F8] rounded-md" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => {
                setMode('login');
                setErrors({});
                setServerError(null);
              }}
              className={`py-2 text-xs font-semibold rounded transition-colors cursor-pointer ${
                mode === 'login' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-[#5A6577]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => {
                setMode('register');
                setErrors({});
                setServerError(null);
              }}
              className={`py-2 text-xs font-semibold rounded transition-colors cursor-pointer ${
                mode === 'register' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-[#5A6577]'
              }`}
            >
              Register
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4" noValidate>
          {mode === 'register' && (
            <div>
              <label htmlFor="auth-fullname" className="block text-xs font-medium text-[#374151] mb-1.5">
                Full Name
              </label>
              <input
                id="auth-fullname"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Claire Moreau"
                className="w-full px-3 py-2.5 text-sm bg-white border border-[#CBD2DC] rounded-md text-[#111827] placeholder:text-[#9CA3AF]"
              />
              {errors.fullName && (
                <p className="mt-1 text-xs text-[#D9381E]">{errors.fullName}</p>
              )}
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium text-[#374151] mb-1.5">
              Email Address
            </label>
            <input
              id="auth-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full px-3 py-2.5 text-sm bg-white border border-[#CBD2DC] rounded-md text-[#111827] placeholder:text-[#9CA3AF]"
            />
            {errors.email && <p className="mt-1 text-xs text-[#D9381E]">{errors.email}</p>}
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-medium text-[#374151] mb-1.5">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              className="w-full px-3 py-2.5 text-sm bg-white border border-[#CBD2DC] rounded-md text-[#111827] placeholder:text-[#9CA3AF]"
            />
            {errors.password && <p className="mt-1 text-xs text-[#D9381E]">{errors.password}</p>}
          </div>

          {serverError && (
            <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-md text-xs text-[#991B1B]">
              {serverError}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0F2942] rounded-md hover:bg-[#173B5E] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {submitting
              ? 'Please wait…'
              : mode === 'login'
                ? 'Sign In'
                : 'Create Account'}
          </button>

          <p className="text-[11px] text-[#6B7280] text-center">
            Passwords are encrypted with salted scrypt hashing on the server. Sessions stay in memory for this visit.
          </p>
        </form>
      </div>
    </div>
  );
}
