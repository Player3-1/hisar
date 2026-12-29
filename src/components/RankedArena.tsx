import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Bot,
  Loader2,
  LogOut,
  RefreshCw,
  Shield,
  Swords,
  Trophy,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  fetchLeaderboard,
  loginPlayerAccount,
  registerPlayerAccount,
} from '../services/playerAuth';
import { PlayerProfile, PlayerSession, RankedQueueState } from '../types/game';

interface RankedArenaProps {
  playerSession: PlayerSession | null;
  queueState: RankedQueueState;
  socketConnected: boolean;
  rankedNotice: string | null;
  onAuthenticated: (session: PlayerSession) => void;
  onSignOut: () => void;
  onJoinQueue: (opts?: { allowBots?: boolean; immediateBot?: boolean }) => void;
  onLeaveQueue: () => void;
  onBackToBoard: () => void;
  friendKeys?: Set<string>;
  onQuickAddFriend?: (username: string) => void;
}

function getDivisionName(elo: number): string {
  if (elo < 200) return 'Initiate';
  if (elo < 600) return 'Challenger';
  if (elo < 1000) return 'Tactician';
  if (elo < 1400) return 'Master';
  return 'Grandmaster';
}

export const RankedArena: React.FC<RankedArenaProps> = ({
  playerSession,
  queueState,
  socketConnected,
  rankedNotice,
  onAuthenticated,
  onSignOut,
  onJoinQueue,
  onLeaveQueue,
  onBackToBoard,
  friendKeys,
  onQuickAddFriend,
}) => {
  // Inline username/password auth inside Ranked Arena
  const [authMode, setAuthMode] = useState<'login' | 'register'>('register');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // Ranked Bot matchmaking options
  const [allowBots, setAllowBots] = useState(true);
  const [botCountdownSec, setBotCountdownSec] = useState<number | null>(null);

  // Leaderboard
  const [leaderboard, setLeaderboard] = useState<PlayerProfile[]>([]);
  const [loadingLeaderboard, setLoadingLeaderboard] = useState(false);

  useEffect(() => {
    if (!queueState.inQueue || !queueState.botFallbackAt) {
      setBotCountdownSec(null);
      return;
    }
    const update = () => {
      const rem = Math.max(0, Math.ceil((queueState.botFallbackAt! - Date.now()) / 1000));
      setBotCountdownSec(rem);
    };
    update();
    const timer = window.setInterval(update, 500);
    return () => window.clearInterval(timer);
  }, [queueState.inQueue, queueState.botFallbackAt]);

  const loadLeaderboard = useCallback(async () => {
    setLoadingLeaderboard(true);
    try {
      const list = await fetchLeaderboard();
      setLeaderboard(list);
    } catch {
      // Handled gracefully if offline
    } finally {
      setLoadingLeaderboard(false);
    }
  }, []);

  useEffect(() => {
    loadLeaderboard();
  }, [loadLeaderboard, playerSession?.profile.elo, playerSession?.profile.usernameKey]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (authMode === 'register' && password !== confirmPassword) {
      setAuthError('Passwords do not match.');
      return;
    }

    setAuthSubmitting(true);
    try {
      const nextSession =
        authMode === 'register'
          ? await registerPlayerAccount(username, password)
          : await loginPlayerAccount(username, password);
      onAuthenticated(nextSession);
      setPassword('');
      setConfirmPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const totalGames = playerSession
    ? playerSession.profile.wins + playerSession.profile.losses + playerSession.profile.draws
    : 0;
  const winRate =
    playerSession && totalGames > 0
      ? Math.round((playerSession.profile.wins / totalGames) * 100)
      : 0;

  return (
    <section className="w-full max-w-[560px] space-y-4">
      {/* Arena Header */}
      <div className="bg-[#272522] border border-white/10 rounded-lg p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-[#9e9b93]">
              <Swords className="w-3.5 h-3.5 text-[#81b64c]" />
              <span>Ranked Arena · Live PvP &amp; Ranked Bots</span>
              <span aria-hidden="true">·</span>
              <span>Starts at 0 Elo</span>
            </div>
            <h1 className="text-xl font-extrabold text-[#f1efe9] tracking-tight mt-1">
              Ranked Matchmaking
            </h1>
          </div>

          <button
            type="button"
            onClick={onBackToBoard}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#312e2a] hover:bg-[#3d3934] text-xs font-semibold text-[#e2dfd7] border border-white/10 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Board</span>
          </button>
        </div>

        {/* Live Lobby Queue Telemetry */}
        <div className="mt-4 p-3 rounded-md bg-[#1f1e1b] border border-white/8 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
          <div className="flex items-center gap-2 text-[#cfccc4]">
            <Users className="w-3.5 h-3.5 text-[#81b64c]" />
            <span>
              <strong className="text-[#f1efe9] font-mono">{queueState.queueCount}</strong> waiting in
              queue
            </span>
            <span aria-hidden="true" className="text-[#7c7972]">·</span>
            <span>
              <strong className="text-[#f1efe9] font-mono">{queueState.activeMatchesCount}</strong>{' '}
              live Ranked {queueState.activeMatchesCount === 1 ? 'match' : 'matches'}
            </span>
          </div>
          <span className="text-[11px] text-[#9e9b93]">
            {socketConnected ? 'Matchmaker Connected' : 'Connecting...'}
          </span>
        </div>

        {/* Account Gate or Ranked Player Card */}
        {!playerSession ? (
          <div className="mt-5 pt-5 border-t border-white/10 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-[#f1efe9]">
                Sign In to Play Ranked Matches
              </h2>
              <p className="text-xs text-[#9e9b93] mt-0.5">
                No email required. Create an account with username &amp; password starting at 0 Elo.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 bg-[#1f1e1b] rounded-md border border-white/8">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('register');
                  setAuthError(null);
                }}
                className={`py-2 px-3 rounded-[4px] text-xs font-semibold transition-colors cursor-pointer ${
                  authMode === 'register'
                    ? 'bg-[#35322d] text-[#f1efe9]'
                    : 'text-[#9e9b93] hover:text-[#f1efe9]'
                }`}
              >
                Create Account (0 Elo)
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setAuthError(null);
                }}
                className={`py-2 px-3 rounded-[4px] text-xs font-semibold transition-colors cursor-pointer ${
                  authMode === 'login'
                    ? 'bg-[#35322d] text-[#f1efe9]'
                    : 'text-[#9e9b93] hover:text-[#f1efe9]'
                }`}
              >
                Sign In
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#cfccc4] mb-1">
                  Username
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="3–24 chars (letters, numbers, _)"
                  maxLength={24}
                  className="w-full px-3 py-2 rounded-md bg-[#1b1a17] border border-white/15 focus:border-[#81b64c] focus:outline-none text-sm text-[#f1efe9]"
                />
              </div>

              <div className={authMode === 'register' ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : ''}>
                <div>
                  <label className="block text-xs font-semibold text-[#cfccc4] mb-1">
                    Password
                  </label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Min 6 characters"
                    maxLength={128}
                    className="w-full px-3 py-2 rounded-md bg-[#1b1a17] border border-white/15 focus:border-[#81b64c] focus:outline-none text-sm text-[#f1efe9] font-mono"
                  />
                </div>

                {authMode === 'register' && (
                  <div>
                    <label className="block text-xs font-semibold text-[#cfccc4] mb-1">
                      Confirm Password
                    </label>
                    <input
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repeat password"
                      maxLength={128}
                      className="w-full px-3 py-2 rounded-md bg-[#1b1a17] border border-white/15 focus:border-[#81b64c] focus:outline-none text-sm text-[#f1efe9] font-mono"
                    />
                  </div>
                )}
              </div>

              {authError && <p className="text-xs font-semibold text-[#f87171]">{authError}</p>}

              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full py-2.5 px-4 rounded-md bg-[#81b64c] hover:bg-[#8ec557] disabled:opacity-50 text-xs font-bold text-[#151811] transition-colors cursor-pointer"
              >
                {authSubmitting
                  ? 'Connecting...'
                  : authMode === 'register'
                  ? 'Create Ranked Account (Start at 0 Elo)'
                  : 'Sign In to Ranked Arena'}
              </button>
            </form>
          </div>
        ) : (
          <div className="mt-5 pt-5 border-t border-white/10 space-y-4">
            {/* Active Ranked Profile Summary */}
            <div className="p-4 rounded-md bg-[#1f1e1b] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-[#9e9b93]">
                  <Shield className="w-3.5 h-3.5 text-[#81b64c]" />
                  <span>{getDivisionName(playerSession.profile.elo)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{winRate}% Win Rate</span>
                </div>
                <p className="text-lg font-extrabold text-[#f1efe9] truncate mt-0.5">
                  {playerSession.profile.username}
                </p>
                <p className="text-xs text-[#cfccc4] tabular-nums mt-0.5">
                  {playerSession.profile.wins}W · {playerSession.profile.losses}L ·{' '}
                  {playerSession.profile.draws}D
                </p>
              </div>

              <div className="flex items-center sm:flex-col sm:items-end justify-between gap-2 shrink-0">
                <div className="sm:text-right">
                  <span className="text-[11px] text-[#9e9b93] block">Current Elo</span>
                  <span className="text-2xl font-mono font-extrabold text-[#81b64c] tabular-nums">
                    {playerSession.profile.elo}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="flex items-center gap-1 text-[11px] font-semibold text-[#9e9b93] hover:text-[#f1efe9] cursor-pointer"
                >
                  <LogOut className="w-3 h-3" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>

            {/* Locked Ranked Match Rules */}
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="p-2.5 rounded bg-[#1f1e1b] border border-white/8">
                <span className="text-[11px] text-[#9e9b93] block">Opponent</span>
                <span className="font-semibold text-[#f1efe9] mt-0.5 block">
                  {allowBots ? 'Human or Bot' : 'Human Only'}
                </span>
              </div>
              <div className="p-2.5 rounded bg-[#1f1e1b] border border-white/8">
                <span className="text-[11px] text-[#9e9b93] block">Side</span>
                <span className="font-semibold text-[#f1efe9] mt-0.5 block">Always Random</span>
              </div>
              <div className="p-2.5 rounded bg-[#1f1e1b] border border-white/8">
                <span className="text-[11px] text-[#9e9b93] block">Match Clock</span>
                <span className="font-semibold text-[#f1efe9] mt-0.5 block">5 min / side</span>
              </div>
            </div>

            {/* Bot Matchmaking Preference */}
            {!playerSession.profile.banned && !queueState.inQueue && (
              <label className="flex items-center justify-between gap-3 p-3 rounded-md bg-[#1f1e1b] border border-white/8 cursor-pointer select-none">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Bot className="w-4 h-4 text-[#81b64c] shrink-0" />
                  <div className="min-w-0">
                    <span className="text-xs font-semibold text-[#f1efe9] block">
                      Include Ranked Bots if queue is empty
                    </span>
                    <span className="text-[11px] text-[#9e9b93] block">
                      Auto-matches a rating-scaled Ranked Bot after 6s if no human joins
                    </span>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={allowBots}
                  onChange={(e) => setAllowBots(e.target.checked)}
                  className="w-4 h-4 accent-[#81b64c] shrink-0 cursor-pointer"
                />
              </label>
            )}

            {rankedNotice && (
              <p className="text-xs font-semibold text-[#f59e0b]">{rankedNotice}</p>
            )}

            {/* Banned State vs Queue Controls */}
            {playerSession.profile.banned ? (
              <div className="p-4 rounded-md bg-[#331b1a] border border-[#f87171]/40 space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-bold text-[#fca5a5]">
                  <Ban className="w-4 h-4 shrink-0" />
                  <span>Account Banned from Ranked</span>
                </div>
                <p className="text-xs text-[#fecaca] leading-relaxed">
                  {playerSession.profile.banReason ||
                    'This account has been banned from Ranked play by an administrator.'}
                </p>
              </div>
            ) : queueState.inQueue ? (
              <div className="p-4 rounded-md bg-[#2f3328] border border-[#81b64c] space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Loader2 className="w-5 h-5 text-[#81b64c] animate-spin shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#f1efe9]">
                        Searching for an opponent...
                      </p>
                      <p className="text-xs text-[#cfccc4] mt-0.5 tabular-nums">
                        {botCountdownSec !== null && botCountdownSec > 0
                          ? `Matching with a Ranked Bot in ${botCountdownSec}s if no human joins.`
                          : 'Waiting for another human player to enter the queue.'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onLeaveQueue}
                    className="px-3 py-2 rounded-md bg-[#312e2a] hover:bg-[#3d3934] text-xs font-semibold text-[#f1efe9] border border-white/10 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Cancel
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onJoinQueue({ allowBots: true, immediateBot: true })}
                  className="w-full py-2 px-3 rounded-md bg-[#312e2a] hover:bg-[#3d3934] text-xs font-semibold text-[#f1efe9] border border-white/10 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Bot className="w-3.5 h-3.5 text-[#81b64c]" />
                  <span>Match with Ranked Bot Now</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!socketConnected}
                  onClick={() => onJoinQueue({ allowBots, immediateBot: false })}
                  className="w-full py-3 px-4 rounded-md bg-[#81b64c] hover:bg-[#8ec557] disabled:opacity-50 text-[#151811] font-extrabold text-sm transition-colors shadow-sm cursor-pointer"
                >
                  {socketConnected ? 'Enter Ranked Queue' : 'Connecting...'}
                </button>
                <button
                  type="button"
                  disabled={!socketConnected}
                  onClick={() => onJoinQueue({ allowBots: true, immediateBot: true })}
                  className="w-full py-3 px-4 rounded-md bg-[#312e2a] hover:bg-[#3d3934] disabled:opacity-50 text-[#f1efe9] font-bold text-sm border border-white/10 flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Bot className="w-4 h-4 text-[#81b64c]" />
                  <span>Play Ranked Bot Now</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Match Clock Note */}
      <div className="bg-[#272522] border border-white/10 rounded-lg p-4 space-y-1.5">
        <div className="flex items-center justify-between text-xs font-semibold text-[#f1efe9]">
          <span>5-Minute Match Clock</span>
          <span className="text-[#9e9b93] font-normal">Random Sides</span>
        </div>
        <p className="text-xs text-[#cfccc4] leading-relaxed">
          Colors are assigned randomly and every player has a{' '}
          <strong className="text-[#f1efe9]">5-minute clock</strong>. If a player&apos;s clock runs
          out, their opponent wins the match.
        </p>
      </div>

      {/* Global Elo Leaderboard */}
      <div className="bg-[#272522] border border-white/10 rounded-lg p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Trophy className="w-4 h-4 text-[#f59e0b]" />
            <h2 className="text-sm font-bold text-[#f1efe9]">Global Elo Standings</h2>
          </div>
          <button
            type="button"
            onClick={loadLeaderboard}
            disabled={loadingLeaderboard}
            className="text-xs text-[#9e9b93] hover:text-[#f1efe9] flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingLeaderboard ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {leaderboard.length === 0 ? (
          <p className="text-xs text-[#7c7972] py-3">
            {loadingLeaderboard ? 'Loading standings...' : 'No ranked accounts recorded yet.'}
          </p>
        ) : (
          <div className="space-y-1.5 max-h-[240px] overflow-y-auto custom-scroll pr-1">
            {leaderboard.map((p, idx) => {
              const isMe = playerSession?.profile.usernameKey === p.usernameKey;
              return (
                <div
                  key={p.usernameKey}
                  className={`px-3 py-2 rounded-md bg-[#1f1e1b] flex items-center justify-between text-xs tabular-nums ${
                    isMe ? 'border border-[#81b64c]/70' : 'border border-white/6'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono text-[#7c7972] w-6 shrink-0">#{idx + 1}</span>
                    <span className="font-semibold text-[#f1efe9] truncate">{p.username}</span>
                    {p.banned && (
                      <span className="text-[11px] font-semibold text-[#f87171] shrink-0">
                        Banned
                      </span>
                    )}
                    {isMe && (
                      <span className="text-[11px] font-semibold text-[#81b64c] shrink-0">
                        You
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="text-[#9e9b93]">
                      {p.wins}W / {p.losses}L / {p.draws}D
                    </span>
                    <span className="font-mono font-bold text-[#81b64c] w-10 text-right">
                      {p.elo}
                    </span>
                    {playerSession &&
                      onQuickAddFriend &&
                      !isMe &&
                      !friendKeys?.has(p.usernameKey) && (
                        <button
                          type="button"
                          onClick={() => onQuickAddFriend(p.username)}
                          title={`Add ${p.username} as friend`}
                          className="p-1 rounded bg-[#2a2824] hover:bg-[#81b64c] text-[#9e9b93] hover:text-[#151811] transition-colors cursor-pointer"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                        </button>
                      )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
