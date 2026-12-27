import React from 'react';
import { Lightbulb } from 'lucide-react';
import { PIECE_INFO, formatMoveNotation } from '../engine/rules';
import { Move, Piece } from '../types/game';
import { PieceIcon } from './PieceIcon';

interface CoachBarProps {
  selectedPiece: Piece | null;
  tutorialEnabled: boolean;
  isKaleInDanger: boolean;
  hintMove: Move | null;
  canHint: boolean;
  isRanked?: boolean;
  afkRemainingSec?: number | null;
  onToggleTutorial: () => void;
  onRequestHint: () => void;
}

function formatAfkTimer(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec));
  const mins = Math.floor(clamped / 60);
  const rem = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const CoachBar: React.FC<CoachBarProps> = ({
  selectedPiece,
  tutorialEnabled,
  isKaleInDanger,
  hintMove,
  canHint,
  isRanked = false,
  afkRemainingSec = null,
  onToggleTutorial,
  onRequestHint,
}) => {
  const info = selectedPiece ? PIECE_INFO[selectedPiece.type] : null;

  return (
    <div className="mt-2.5 p-3 rounded-md bg-[#272522] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
        {selectedPiece && info ? (
          <>
            <div className="w-8 h-8 shrink-0">
              <PieceIcon type={selectedPiece.type} side={selectedPiece.side} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-bold text-[#f1efe9]">{info.name}</span>
                <span aria-hidden="true" className="text-[#7c7972]">·</span>
                <span className="font-mono font-semibold text-[#81b64c] tabular-nums">
                  {info.points !== null ? `${info.points} pts` : 'Target Piece'}
                </span>
              </div>
              <p className="text-xs text-[#cfccc4] mt-0.5 leading-snug">
                {info.moveRule}
                {(selectedPiece.type === 'oncu' || selectedPiece.type === 'muhafiz') &&
                  ` ${info.captureRule}`}
              </p>
            </div>
          </>
        ) : hintMove ? (
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-bold text-[#81b64c]">Suggested Move</span>
              <span aria-hidden="true" className="text-[#7c7972]">·</span>
              <span className="font-mono font-semibold text-[#f1efe9] tabular-nums">
                {formatMoveNotation(hintMove)}
              </span>
            </div>
            <p className="text-xs text-[#cfccc4] mt-0.5 leading-snug">
              {hintMove.captured?.type === 'kale'
                ? 'The enemy Castle is exposed! Play this move to win immediately.'
                : hintMove.captured
                ? `Captures the opponent's ${PIECE_INFO[hintMove.captured.type].name} (${
                    PIECE_INFO[hintMove.captured.type].points ?? ''
                  } pts).`
                : `Improves your ${PIECE_INFO[hintMove.piece.type].name} to a stronger square.`}
            </p>
          </div>
        ) : tutorialEnabled && isKaleInDanger ? (
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#f59e0b]">Warning: Castle Under Threat</div>
            <p className="text-xs text-[#cfccc4] mt-0.5 leading-snug">
              An enemy piece can capture your Castle on the next turn. Move it or block the line.
            </p>
          </div>
        ) : (
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#e2dfd7] tabular-nums">
              <span>{isRanked ? 'Live Ranked Match' : 'Coach Guide'}</span>
              {isRanked && afkRemainingSec !== null && (
                <>
                  <span aria-hidden="true" className="text-[#7c7972]">·</span>
                  <span
                    className={`font-mono ${
                      afkRemainingSec <= 60 ? 'text-[#f87171]' : 'text-[#9e9b93]'
                    }`}
                  >
                    AFK ban in {formatAfkTimer(afkRemainingSec)}
                  </span>
                </>
              )}
            </div>
            <p className="text-xs text-[#9e9b93] mt-0.5 leading-snug">
              {isRanked
                ? 'No match clock · Random sides. Moving within 5 minutes prevents an automatic AFK ban.'
                : tutorialEnabled
                ? 'Click or drag any friendly piece to view its point value and legal move pattern.'
                : 'Coach hints are off. Check the Pieces tab anytime for movement diagrams.'}
            </p>
          </div>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          disabled={!canHint || isRanked}
          onClick={onRequestHint}
          title={isRanked ? 'Hints disabled in Ranked mode' : 'Get move hint'}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[5px] bg-[#312e2a] hover:bg-[#3d3934] disabled:opacity-40 disabled:pointer-events-none text-xs font-semibold text-[#e2dfd7] border border-white/10 transition-colors whitespace-nowrap cursor-pointer"
        >
          <Lightbulb className="w-3.5 h-3.5 text-[#81b64c]" />
          <span>Hint</span>
        </button>

        <button
          type="button"
          onClick={onToggleTutorial}
          className={`px-2.5 py-1.5 rounded-[5px] text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
            tutorialEnabled
              ? 'bg-[#33362c] border-[#81b64c] text-[#f1efe9]'
              : 'bg-[#1f1e1b] border-white/10 text-[#9e9b93] hover:text-[#f1efe9]'
          }`}
        >
          {tutorialEnabled ? 'Coach: On' : 'Coach: Off'}
        </button>
      </div>
    </div>
  );
};
