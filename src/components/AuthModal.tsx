import React, { useState } from 'react';
import { Award, Lock, LogOut, UserCheck, X } from 'lucide-react';
import { loginPlayerAccount, registerPlayerAccount } from '../services/playerAuth';
import { PlayerSession } from '../types/game';

interface AuthModalProps {
  session: PlayerSession | null;
  onAuthenticated: (session: PlayerSession) => void;
  onSignOut: () => void;
  onClose: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  session,
  onAuthenticated,
  onSignOut,
  onClose,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'register' && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const nextSession =
        mode === 'register'
          ? await registerPlayerAccount(username, password)
          : await loginPlayerAccount(username, password);
      onAuthenticated(nextSession);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-[#272522] border border-white/12 rounded-lg shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2">
            {session ? (
              <UserCheck className="w-4 h-4 text-[#81b64c]" />
            ) : (
              <Lock className="w-4 h-4 text-[#81b64c]" />
            )}
            <h2 className="text-base font-bold text-[#f1efe9]">
              {session
                ? 'Player Account'
                : mode === 'login'
                ? 'Sign In'
                : 'Create Player Account'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-[#9e9b93] hover:text-[#f1efe9] hover:bg-white/8 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5">
          {session ? (
            <div className="space-y-4">
              <div className="p-4 rounded-md bg-[#1f1e1b] border border-white/8 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-xs text-[#9e9b93]">Username</p>
                  <p className="text-base font-bold text-[#f1efe9] truncate">
                    {session.profile.username}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-xs text-[#9e9b93]">Ranked Elo</p>
                  <p className="text-xl font-mono font-extrabold text-[#81b64c] tabular-nums">
                    {session.profile.elo}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2 text-center">
                <div className="p-2.5 rounded-md bg-[#1f1e1b] border border-white/8">
                  <p className="text-[11px] text-[#9e9b93]">Wins</p>
                  <p className="text-sm font-mono font-bold text-[#81b64c] tabular-nums mt-0.5">
                    {session.profile.wins}
                  </p>
                </div>
                <div className="p-2.5 rounded-md bg-[#1f1e1b] border border-white/8">
                  <p className="text-[11px] text-[#9e9b93]">Losses</p>
                  <p className="text-sm font-mono font-bold text-[#f87171] tabular-nums mt-0.5">
                    {session.profile.losses}
                  </p>
                </div>
                <div className="p-2.5 rounded-md bg-[#1f1e1b] border border-white/8">
                  <p className="text-[11px] text-[#9e9b93]">Draws</p>
                  <p className="text-sm font-mono font-bold text-[#cfccc4] tabular-nums mt-0.5">
                    {session.profile.draws}
                  </p>
                </div>
                <div className="p-2.5 rounded-md bg-[#1f1e1b] border border-white/8">
                  <p className="text-[11px] text-[#9e9b93]">Puzzles</p>
                  <p className="text-sm font-mono font-bold text-[#f1efe9] tabular-nums mt-0.5">
                    {session.profile.solvedPuzzles.length}
                  </p>
                </div>
              </div>

              {session.profile.banned && (
                <div className="p-3 rounded-md bg-[#331b1a] border border-[#f87171]/40 text-xs text-[#fecaca]">
                  <strong className="text-[#fca5a5] block mb-0.5">Ranked Ban Active</strong>
                  {session.profile.banReason ||
                    'This account has been banned from Ranked play by an administrator.'}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-2">
                <span className="text-xs text-[#9e9b93] flex items-center gap-1.5">
                  <Award className="w-3.5 h-3.5 text-[#81b64c]" />
                  <span>Saved in Firebase</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onSignOut();
                    onClose();
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#312e2a] hover:bg-[#3d3934] text-xs font-semibold text-[#e2dfd7] cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#1f1e1b] rounded-md border border-white/8">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className={`py-2 px-3 rounded-[4px] text-xs font-semibold transition-colors cursor-pointer ${
                    mode === 'login'
                      ? 'bg-[#35322d] text-[#f1efe9]'
                      : 'text-[#9e9b93] hover:text-[#f1efe9]'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                  }}
                  className={`py-2 px-3 rounded-[4px] text-xs font-semibold transition-colors cursor-pointer ${
                    mode === 'register'
                      ? 'bg-[#35322d] text-[#f1efe9]'
                      : 'text-[#9e9b93] hover:text-[#f1efe9]'
                  }`}
                >
                  Create Account
                </button>
              </div>

              <p className="text-xs text-[#9e9b93] leading-relaxed">
                No email required. Create an account with a username and password to save your
                Ranked Elo and puzzle progress in Firebase.
              </p>

              <div>
                <label className="block text-xs font-semibold text-[#cfccc4] mb-1.5">
                  Username
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. tactician_7x7"
                  autoFocus
                  maxLength={24}
                  className="w-full px-3 py-2 rounded-md bg-[#1b1a17] border border-white/15 focus:border-[#81b64c] focus:outline-none text-sm text-[#f1efe9]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#cfccc4] mb-1.5">
                  Password
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  maxLength={128}
                  className="w-full px-3 py-2 rounded-md bg-[#1b1a17] border border-white/15 focus:border-[#81b64c] focus:outline-none text-sm text-[#f1efe9] font-mono"
                />
              </div>

              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-semibold text-[#cfccc4] mb-1.5">
                    Confirm Password
                  </label>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    maxLength={128}
                    className="w-full px-3 py-2 rounded-md bg-[#1b1a17] border border-white/15 focus:border-[#81b64c] focus:outline-none text-sm text-[#f1efe9] font-mono"
                  />
                </div>
              )}

              {error && <p className="text-xs font-semibold text-[#f87171]">{error}</p>}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-md bg-[#81b64c] hover:bg-[#8ec557] disabled:opacity-50 text-xs font-bold text-[#151811] transition-colors cursor-pointer"
              >
                {submitting
                  ? 'Please wait...'
                  : mode === 'register'
                  ? 'Create Account (Start at 0 Elo)'
                  : 'Sign In'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
