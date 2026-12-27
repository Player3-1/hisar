import { BookOpen } from 'lucide-react';
import { GameMode, GameResult, Side } from '../types/game';
import { PieceIcon } from './PieceIcon';

interface GameOverModalProps {
  result: GameResult;
  gameMode: GameMode;
  playerSide: Side;
  moveCount: number;
  openingName?: string | null;
  onPlayAgain: () => void;
  onInspectBoard: () => void;
  onReviewMatch?: () => void;
  onOpenRankedArena?: () => void;
}

export const GameOverModal: React.FC<GameOverModalProps> = ({
  result,
  gameMode,
  playerSide,
  moveCount,
  openingName = null,
  onPlayAgain,
  onInspectBoard,
  onReviewMatch,
  onOpenRankedArena,
}) => {
  const isDraw = result.winner === 'draw';
  const isPlayerWin = !isDraw && (gameMode === 'local' || result.winner === playerSide);

  let heading = 'Game Over';
  if (isDraw) {
    heading = 'Draw';
  } else if (gameMode === 'local') {
    heading = result.winner === 'light' ? 'White Wins!' : 'Black Wins!';
  } else {
    heading = isPlayerWin ? 'You Won!' : 'You Lost';
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-sm bg-[#272522] border border-white/12 rounded-lg p-6 shadow-2xl text-center">
        <div className="w-14 h-14 mx-auto mb-3">
          <PieceIcon
            type="kale"
            side={result.winner === 'draw' ? 'light' : result.winner}
          />
        </div>

        <h2 className="text-2xl font-extrabold text-[#f1efe9] tracking-tight">{heading}</h2>
        <p className="text-sm text-[#cfccc4] mt-1.5 leading-relaxed">{result.message}</p>

        {typeof result.eloDelta === 'number' && typeof result.newElo === 'number' && (
          <div className="mt-3 py-2.5 px-3 rounded-md bg-[#1f1e1b] border border-white/10 flex items-center justify-center gap-3 font-mono tabular-nums">
            <span className="text-xs text-[#9e9b93]">Ranked Elo</span>
            <span className="text-base font-bold text-[#f1efe9]">{result.newElo}</span>
            <span
              className={`text-sm font-bold ${
                result.eloDelta > 0
                  ? 'text-[#81b64c]'
                  : result.eloDelta < 0
                  ? 'text-[#f87171]'
                  : 'text-[#9e9b93]'
              }`}
            >
              ({result.eloDelta > 0 ? `+${result.eloDelta}` : result.eloDelta})
            </span>
          </div>
        )}

        <div className="mt-3 py-2.5 px-3 rounded-md bg-[#1f1e1b] border border-white/8 flex items-center justify-center gap-3 text-xs text-[#9e9b93] tabular-nums">
          <span>{moveCount} moves</span>
          <span aria-hidden="true">·</span>
          <span>
            {result.reason === 'kale_yendi'
              ? 'Castle Captured'
              : result.reason === 'sure_doldu'
              ? 'Time Expired'
              : result.reason === 'pes_etti'
              ? 'Resigned'
              : result.reason === 'afk_ban'
              ? '5-Min AFK Ban'
              : result.reason === 'rakip_cikti'
              ? 'Opponent Left'
              : 'No Legal Moves'}
          </span>
        </div>

        {openingName && (
          <div className="mt-2.5 py-1.5 px-3 rounded-md bg-[#81b64c]/10 border border-[#81b64c]/25 flex items-center justify-center gap-2 text-xs font-semibold text-[#81b64c]">
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Opening: {openingName}</span>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5 mt-5">
          <button
            type="button"
            onClick={onInspectBoard}
            className="py-2.5 px-4 rounded-md bg-[#33302c] hover:bg-[#3f3b36] text-xs font-semibold text-[#f1efe9] transition-colors cursor-pointer whitespace-nowrap"
          >
            Inspect Board
          </button>
          <button
            type="button"
            onClick={onPlayAgain}
            className="py-2.5 px-4 rounded-md bg-[#81b64c] hover:bg-[#8ec557] text-xs font-bold text-[#151811] transition-colors cursor-pointer whitespace-nowrap"
          >
            {gameMode === 'ranked' ? 'Next Ranked' : 'Play Again'}
          </button>
        </div>

        {onReviewMatch && moveCount > 0 && (
          <button
            type="button"
            onClick={onReviewMatch}
            className="w-full mt-2 py-2.5 px-4 rounded-md bg-[#1f1e1b] hover:bg-[#2d2b27] text-xs font-bold text-[#81b64c] border border-[#81b64c]/35 transition-colors cursor-pointer whitespace-nowrap"
          >
            Review Match (Analysis)
          </button>
        )}

        {gameMode === 'ranked' && onOpenRankedArena && (
          <button
            type="button"
            onClick={onOpenRankedArena}
            className="w-full mt-2 py-2 px-4 rounded-md bg-[#1f1e1b] hover:bg-[#2d2b27] text-xs font-semibold text-[#cfccc4] border border-white/8 transition-colors cursor-pointer whitespace-nowrap"
          >
            Back to Ranked Arena
          </button>
        )}
      </div>
    </div>
  );
};
