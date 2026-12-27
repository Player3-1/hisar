import React from 'react';
import { BotId, Piece } from '../types/game';
import { BotAvatar } from './BotAvatar';
import { PieceIcon } from './PieceIcon';

interface PlayerBarProps {
  name: string;
  subtitle: string;
  avatarId: BotId | 'human-1' | 'human-2';
  capturedPieces: Piece[];
  materialAdvantage: number;
  isActiveTurn: boolean;
  isThinking?: boolean;
  timeRemainingSec: number | null;
}

function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, totalSeconds);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const PlayerBar: React.FC<PlayerBarProps> = ({
  name,
  subtitle,
  avatarId,
  capturedPieces,
  materialAdvantage,
  isActiveTurn,
  isThinking = false,
  timeRemainingSec,
}) => {
  const isLowTime = timeRemainingSec !== null && timeRemainingSec <= 20;

  return (
    <div className="flex items-center justify-between gap-3 py-2 px-1">
      <div className="flex items-center gap-3 min-w-0">
        <BotAvatar id={avatarId} className="w-10 h-10" />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[15px] font-semibold text-[#f1efe9] truncate">{name}</span>
            <span className="text-xs text-[#9e9b93] whitespace-nowrap tabular-nums">{subtitle}</span>
            {isActiveTurn && (
              <span className="text-xs font-semibold text-[#81b64c] whitespace-nowrap">
                {isThinking ? '· Thinking...' : '· Turn'}
              </span>
            )}
          </div>

          {/* Captured pieces & advantage */}
          <div className="flex items-center gap-1.5 min-h-[20px] mt-0.5">
            {capturedPieces.length > 0 ? (
              <div className="flex items-center -space-x-1">
                {capturedPieces.map((p) => (
                  <div key={p.id} className="w-4 h-4 shrink-0">
                    <PieceIcon type={p.type} side={p.side} />
                  </div>
                ))}
              </div>
            ) : (
              <span className="text-xs text-[#6e6b64]">No captures</span>
            )}
            {materialAdvantage > 0 && (
              <span className="text-xs font-mono font-semibold text-[#b8b5ad] tabular-nums ml-1">
                +{materialAdvantage}
              </span>
            )}
          </div>
        </div>
      </div>

      {timeRemainingSec !== null && (
        <div
          className={`px-3 py-1.5 rounded-[5px] font-mono text-base font-bold tabular-nums shrink-0 border transition-colors ${
            isActiveTurn
              ? isLowTime
                ? 'bg-[#6b2420] text-[#ffe5e3] border-[#e05248]/40'
                : 'bg-[#f1efe9] text-[#1f1e1b] border-transparent'
              : 'bg-[#2a2824] text-[#9e9b93] border-white/10'
          }`}
        >
          {formatClock(timeRemainingSec)}
        </div>
      )}
    </div>
  );
};
