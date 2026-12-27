import React, { useState } from 'react';
import { RotateCcw, Settings, ShieldAlert, Volume2, VolumeX, X } from 'lucide-react';
import { BOARD_THEMES } from '../engine/rules';
import { resetOwnPlayerElo } from '../services/playerAuth';
import { BoardThemeId, PlayerSession } from '../types/game';

interface SettingsModalProps {
  playerSession: PlayerSession | null;
  boardTheme: BoardThemeId;
  soundEnabled: boolean;
  tutorialEnabled: boolean;
  onChangeTheme: (id: BoardThemeId) => void;
  onToggleSound: () => void;
  onToggleTutorial: () => void;
  onOpenAuth: () => void;
  onSessionUpdated: (session: PlayerSession) => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  playerSession,
  boardTheme,
  soundEnabled,
  tutorialEnabled,
  onChangeTheme,
  onToggleSound,
  onToggleTutorial,
  onOpenAuth,
  onSessionUpdated,
  onClose,
}) => {
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetMessage, setResetMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );

  const handleConfirmResetElo = async () => {
    if (!playerSession) return;
    setResetting(true);
    setResetMessage(null);
    try {
      const updated = await resetOwnPlayerElo(playerSession);
      onSessionUpdated(updated);
      setConfirmingReset(false);
      setResetMessage({ kind: 'ok', text: 'Your Elo rating and W/L/D record have been reset to 0.' });
    } catch (err) {
      setResetMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to reset Elo.',
      });
    } finally {
      setResetting(false);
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
            <Settings className="w-4 h-4 text-[#81b64c]" />
            <h2 className="text-base font-bold text-[#f1efe9]">Settings</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-[#9e9b93] hover:text-[#f1efe9] hover:bg-white/8 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto custom-scroll">
          {/* Account & Elo Reset */}
          <div className="p-4 rounded-md bg-[#1f1e1b] border border-white/10 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#f1efe9]">Ranked Account &amp; Elo</span>
              {playerSession && (
                <span className="text-xs font-mono font-bold text-[#81b64c] tabular-nums">
                  {playerSession.profile.elo} Elo
                </span>
              )}
            </div>

            {!playerSession ? (
              <div className="space-y-2.5">
                <p className="text-xs text-[#9e9b93] leading-relaxed">
                  Sign in to manage or reset your Ranked Elo rating.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAuth();
                  }}
                  className="w-full py-2 px-3 rounded-md bg-[#81b64c] hover:bg-[#8ec557] text-xs font-bold text-[#151811] cursor-pointer"
                >
                  Sign In / Create Account
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-[#cfccc4] tabular-nums">
                  <span className="font-semibold text-[#f1efe9] truncate">
                    {playerSession.profile.username}
                  </span>
                  <span>
                    {playerSession.profile.wins}W · {playerSession.profile.losses}L ·{' '}
                    {playerSession.profile.draws}D
                  </span>
                </div>

                {!confirmingReset ? (
                  <button
                    type="button"
                    disabled={
                      resetting ||
                      (playerSession.profile.elo === 0 &&
                        playerSession.profile.wins === 0 &&
                        playerSession.profile.losses === 0 &&
                        playerSession.profile.draws === 0)
                    }
                    onClick={() => {
                      setResetMessage(null);
                      setConfirmingReset(true);
                    }}
                    className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-md bg-[#312e2a] hover:bg-[#3d3934] disabled:opacity-40 text-xs font-semibold text-[#f1efe9] border border-white/10 cursor-pointer transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset My Elo to 0</span>
                  </button>
                ) : (
                  <div className="p-3 rounded-md bg-[#331b1a] border border-[#f87171]/40 space-y-2.5">
                    <div className="flex items-start gap-2 text-xs text-[#fecaca]">
                      <ShieldAlert className="w-4 h-4 text-[#f87171] shrink-0 mt-0.5" />
                      <span>
                        Reset your Elo rating and Ranked W/L/D record back to 0? Solved puzzles are
                        kept.
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={resetting}
                        onClick={() => setConfirmingReset(false)}
                        className="py-1.5 px-3 rounded bg-[#312e2a] hover:bg-[#3d3934] text-xs font-semibold text-[#e2dfd7] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={resetting}
                        onClick={handleConfirmResetElo}
                        className="py-1.5 px-3 rounded bg-[#dc2626] hover:bg-[#ef4444] disabled:opacity-50 text-xs font-bold text-white cursor-pointer"
                      >
                        {resetting ? 'Resetting...' : 'Confirm Reset'}
                      </button>
                    </div>
                  </div>
                )}

                {resetMessage && (
                  <p
                    className={`text-xs font-semibold ${
                      resetMessage.kind === 'ok' ? 'text-[#81b64c]' : 'text-[#f87171]'
                    }`}
                  >
                    {resetMessage.text}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Audio & Coach Toggles */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#b8b5ad]">Gameplay Preferences</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onToggleSound}
                className={`p-2.5 rounded-md border flex items-center justify-between text-xs font-semibold cursor-pointer transition-colors ${
                  soundEnabled
                    ? 'bg-[#33362c] border-[#81b64c] text-[#f1efe9]'
                    : 'bg-[#1f1e1b] border-white/8 text-[#9e9b93]'
                }`}
              >
                <span>Sound FX</span>
                {soundEnabled ? (
                  <Volume2 className="w-4 h-4 text-[#81b64c]" />
                ) : (
                  <VolumeX className="w-4 h-4" />
                )}
              </button>

              <button
                type="button"
                onClick={onToggleTutorial}
                className={`p-2.5 rounded-md border flex items-center justify-between text-xs font-semibold cursor-pointer transition-colors ${
                  tutorialEnabled
                    ? 'bg-[#33362c] border-[#81b64c] text-[#f1efe9]'
                    : 'bg-[#1f1e1b] border-white/8 text-[#9e9b93]'
                }`}
              >
                <span>Coach Alerts</span>
                <span className="font-mono text-[11px]">{tutorialEnabled ? 'ON' : 'OFF'}</span>
              </button>
            </div>
          </div>

          {/* Board Theme */}
          <div>
            <p className="text-xs font-semibold text-[#b8b5ad] mb-2">Board Theme</p>
            <div className="grid grid-cols-3 gap-2">
              {(Object.keys(BOARD_THEMES) as BoardThemeId[]).map((id) => {
                const t = BOARD_THEMES[id];
                const active = boardTheme === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onChangeTheme(id)}
                    className={`p-2 rounded-md border text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#33362c] border-[#81b64c]'
                        : 'bg-[#1f1e1b] border-white/8 hover:border-white/20'
                    }`}
                  >
                    <div className="grid grid-cols-2 w-full h-5 rounded-[3px] overflow-hidden mb-1.5">
                      <div style={{ backgroundColor: t.lightSquare }} />
                      <div style={{ backgroundColor: t.darkSquare }} />
                    </div>
                    <span className="text-[11px] font-medium text-[#e2dfd7] block truncate">
                      {t.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
