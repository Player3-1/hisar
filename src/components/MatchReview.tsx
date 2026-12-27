import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  History,
  Info,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  RotateCcw,
  Sparkles,
  Trophy,
  XCircle,
  Zap,
} from 'lucide-react';
import { analyzeGameAsync, reconstructMatchHistory } from '../engine/analysis';
import { applyMove, createInitialBoard, formatMoveNotation, getMovesForPiece } from '../engine/rules';
import {
  AnalyzedPly,
  BoardTheme,
  Coord,
  MatchAnalysisSummary,
  Move,
  MoveBadge,
  MoveClassification,
  OpeningDefinition,
  SavedMatch,
} from '../types/game';
import { soundFX } from '../utils/sound';
import { GameBoard } from './GameBoard';

interface MatchReviewProps {
  savedMatches: SavedMatch[];
  loadingMatches: boolean;
  selectedMatch: SavedMatch | null;
  openings: OpeningDefinition[];
  boardTheme: BoardTheme;
  flipped: boolean;
  onToggleFlip: () => void;
  onSelectMatch: (match: SavedMatch) => void;
  onRefreshMatches: () => void;
  onBackToPlay: () => void;
}

type MomentFilter = 'all' | 'key' | 'errors' | 'best';

const CLASSIFICATION_META: Record<
  MoveClassification,
  {
    label: string;
    labelTr: string;
    shortLabel: string;
    colorClass: string;
    bgClass: string;
    dotColor: string;
    badgeBg: string;
    badgeText: string;
    icon: React.FC<{ className?: string }>;
  }
> = {
  brilliant: {
    label: 'Brilliant',
    labelTr: 'Mükemmel',
    shortLabel: '!!',
    colorClass: 'text-[#22d3ee]',
    bgClass: 'bg-[#22d3ee]/15 border-[#22d3ee]/35',
    dotColor: '#22d3ee',
    badgeBg: '#1baca6',
    badgeText: '#ffffff',
    icon: Zap,
  },
  great: {
    label: 'Great Move',
    labelTr: 'Harika Hamle',
    shortLabel: '!',
    colorClass: 'text-[#38bdf8]',
    bgClass: 'bg-[#38bdf8]/15 border-[#38bdf8]/35',
    dotColor: '#38bdf8',
    badgeBg: '#5c8bb0',
    badgeText: '#ffffff',
    icon: Sparkles,
  },
  best: {
    label: 'Best Move',
    labelTr: 'En İyi',
    shortLabel: '⭐',
    colorClass: 'text-[#81b64c]',
    bgClass: 'bg-[#81b64c]/15 border-[#81b64c]/35',
    dotColor: '#81b64c',
    badgeBg: '#96bc4b',
    badgeText: '#ffffff',
    icon: Sparkles,
  },
  good: {
    label: 'Good Move',
    labelTr: 'İyi',
    shortLabel: '👍',
    colorClass: 'text-[#93c572]',
    bgClass: 'bg-[#93c572]/15 border-[#93c572]/35',
    dotColor: '#96af8b',
    badgeBg: '#7a9e6e',
    badgeText: '#ffffff',
    icon: CheckCircle2,
  },
  book: {
    label: 'Opening Book',
    labelTr: 'Kitap Hamlesi',
    shortLabel: '📖',
    colorClass: 'text-[#d4a359]',
    bgClass: 'bg-[#d4a359]/15 border-[#d4a359]/35',
    dotColor: '#d4a359',
    badgeBg: '#a88865',
    badgeText: '#ffffff',
    icon: BookOpen,
  },
  inaccuracy: {
    label: 'Inaccuracy',
    labelTr: 'Küçük Hata',
    shortLabel: '?!',
    colorClass: 'text-[#eab308]',
    bgClass: 'bg-[#eab308]/15 border-[#eab308]/35',
    dotColor: '#eab308',
    badgeBg: '#f7c045',
    badgeText: '#1c1b19',
    icon: Info,
  },
  mistake: {
    label: 'Mistake',
    labelTr: 'Hata',
    shortLabel: '?',
    colorClass: 'text-[#f97316]',
    bgClass: 'bg-[#f97316]/15 border-[#f97316]/35',
    dotColor: '#f97316',
    badgeBg: '#e6912c',
    badgeText: '#ffffff',
    icon: AlertTriangle,
  },
  miss: {
    label: 'Miss',
    labelTr: 'Kaçırılan Fırsat',
    shortLabel: '×',
    colorClass: 'text-[#fb7185]',
    bgClass: 'bg-[#fb7185]/15 border-[#fb7185]/35',
    dotColor: '#fb7185',
    badgeBg: '#ff7769',
    badgeText: '#ffffff',
    icon: HelpCircle,
  },
  blunder: {
    label: 'Blunder',
    labelTr: 'Büyük Hata',
    shortLabel: '??',
    colorClass: 'text-[#ef4444]',
    bgClass: 'bg-[#ef4444]/15 border-[#ef4444]/35',
    dotColor: '#ef4444',
    badgeBg: '#ca3431',
    badgeText: '#ffffff',
    icon: XCircle,
  },
};

function formatEval(evalLight: number): string {
  if (Math.abs(evalLight) >= 2400) {
    return evalLight > 0 ? '+M' : '-M';
  }
  const pawns = evalLight / 100;
  const sign = pawns > 0.05 ? '+' : '';
  return `${sign}${pawns.toFixed(1)}`;
}

function evalToWhitePercent(evalLight: number): number {
  const capped = Math.max(-900, Math.min(900, evalLight));
  const pct = 50 + (capped / 900) * 44;
  return Math.max(5, Math.min(95, pct));
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function getPerformanceTier(accuracy: number, blunders: number): { title: string; desc: string } {
  if (accuracy >= 88 && blunders === 0) {
    return { title: 'Grandmaster / Büyükusta', desc: 'Flawless precision & deep tactical mastery.' };
  }
  if (accuracy >= 80 && blunders <= 1) {
    return { title: 'Master / Usta', desc: 'Strong positional play with minimal tactical slip-ups.' };
  }
  if (accuracy >= 68 && blunders <= 3) {
    return { title: 'Tactician / Taktisyen', desc: 'Solid play with active attacking ideas.' };
  }
  if (accuracy >= 55) {
    return { title: 'Challenger / Meydan Okuyan', desc: 'Good tactical moments; room to reduce errors.' };
  }
  return { title: 'Initiate / Çırak', desc: 'Learning foundational pieces & tactical patterns.' };
}

export const MatchReview: React.FC<MatchReviewProps> = ({
  savedMatches,
  loadingMatches,
  selectedMatch,
  openings,
  boardTheme,
  flipped,
  onToggleFlip,
  onSelectMatch,
  onRefreshMatches,
  onBackToPlay,
}) => {
  const [panelTab, setPanelTab] = useState<'analysis' | 'history'>('analysis');
  const [momentFilter, setMomentFilter] = useState<MomentFilter>('all');
  const [viewPlyIndex, setViewPlyIndex] = useState<number>(-1);
  const [analysis, setAnalysis] = useState<MatchAnalysisSummary | null>(null);
  const [analyzing, setAnalyzing] = useState<boolean>(false);
  const [progress, setProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
  const [showBestArrow, setShowBestArrow] = useState<boolean>(true);
  const [isAutoplaying, setIsAutoplaying] = useState<boolean>(false);

  // Interactive "Try Best Move" exploration mode
  const [practiceActive, setPracticeActive] = useState<boolean>(false);
  const [practiceSelected, setPracticeSelected] = useState<Coord | null>(null);
  const [practiceBoard, setPracticeBoard] = useState<(import('../types/game').Piece | null)[][] | null>(null);
  const [practiceFeedback, setPracticeFeedback] = useState<{
    success: boolean;
    text: string;
  } | null>(null);

  const initialBoard = useMemo(() => createInitialBoard(), []);

  const reconstructedHistory = useMemo(() => {
    if (!selectedMatch) return [];
    return reconstructMatchHistory(selectedMatch.moves);
  }, [selectedMatch]);

  // Reset practice state when ply or match changes
  useEffect(() => {
    setPracticeActive(false);
    setPracticeSelected(null);
    setPracticeBoard(null);
    setPracticeFeedback(null);
  }, [viewPlyIndex, selectedMatch?.id]);

  // Run game analysis async
  useEffect(() => {
    let cancelled = false;
    setViewPlyIndex(reconstructedHistory.length > 0 ? 0 : -1);
    setAnalysis(null);
    setIsAutoplaying(false);

    if (!selectedMatch || reconstructedHistory.length === 0) {
      setAnalyzing(false);
      setProgress({ done: 0, total: 0 });
      return;
    }

    setAnalyzing(true);
    setProgress({ done: 0, total: reconstructedHistory.length });

    analyzeGameAsync(
      reconstructedHistory,
      openings,
      (done, total) => {
        if (!cancelled) setProgress({ done, total });
      },
      () => cancelled
    ).then((summary) => {
      if (!cancelled && summary) {
        setAnalysis(summary);
        setAnalyzing(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [selectedMatch?.id, reconstructedHistory, openings]);

  // Autoplay timer
  useEffect(() => {
    if (!isAutoplaying || reconstructedHistory.length === 0) return;
    const timer = window.setInterval(() => {
      setViewPlyIndex((prev) => {
        if (prev >= reconstructedHistory.length - 1) {
          setIsAutoplaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 1250);
    return () => window.clearInterval(timer);
  }, [isAutoplaying, reconstructedHistory.length]);

  // Keyboard navigation shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (reconstructedHistory.length === 0) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIsAutoplaying(false);
        setViewPlyIndex((i) => Math.max(-1, i - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIsAutoplaying(false);
        setViewPlyIndex((i) => Math.min(reconstructedHistory.length - 1, i + 1));
      } else if (e.key === 'Home') {
        e.preventDefault();
        setIsAutoplaying(false);
        setViewPlyIndex(-1);
      } else if (e.key === 'End') {
        e.preventDefault();
        setIsAutoplaying(false);
        setViewPlyIndex(reconstructedHistory.length - 1);
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsAutoplaying((p) => !p);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [reconstructedHistory.length]);

  const displayedRecord =
    viewPlyIndex >= 0 && viewPlyIndex < reconstructedHistory.length
      ? reconstructedHistory[viewPlyIndex]
      : null;

  const currentAnalyzedPly: AnalyzedPly | null =
    analysis && viewPlyIndex >= 0 && viewPlyIndex < analysis.plies.length
      ? analysis.plies[viewPlyIndex]
      : null;

  // Board to display: either live practice board or match history board
  const displayedBoard = practiceActive && practiceBoard
    ? practiceBoard
    : displayedRecord
    ? displayedRecord.boardAfter
    : initialBoard;

  const displayedLastMove = practiceActive
    ? null
    : displayedRecord
    ? displayedRecord.move
    : null;

  const currentEvalLight = currentAnalyzedPly ? currentAnalyzedPly.evalAfterLight : 0;
  const whitePercent = evalToWhitePercent(currentEvalLight);

  const hintArrowMove = useMemo(() => {
    if (!showBestArrow || !currentAnalyzedPly || !currentAnalyzedPly.bestMove) return null;
    if (
      currentAnalyzedPly.classification === 'book' ||
      currentAnalyzedPly.classification === 'best' ||
      currentAnalyzedPly.classification === 'great' ||
      currentAnalyzedPly.classification === 'brilliant'
    ) {
      return null;
    }
    return currentAnalyzedPly.bestMove;
  }, [currentAnalyzedPly, showBestArrow]);

  const activeMoveBadge: MoveBadge | null = useMemo(() => {
    if (practiceActive || !currentAnalyzedPly) return null;
    const meta = CLASSIFICATION_META[currentAnalyzedPly.classification];
    return {
      coord: currentAnalyzedPly.move.to,
      glyph: meta.shortLabel,
      bgColor: meta.badgeBg,
      textColor: meta.badgeText,
      label: `${meta.label} (${meta.labelTr})`,
      classification: currentAnalyzedPly.classification,
    };
  }, [currentAnalyzedPly, practiceActive]);

  // Move Pairs for Moves Tab
  const movePairs: {
    turnNumber: number;
    lightIdx: number;
    lightNotation: string;
    lightPly: AnalyzedPly | null;
    darkIdx: number;
    darkNotation?: string;
    darkPly?: AnalyzedPly | null;
  }[] = [];

  for (let i = 0; i < reconstructedHistory.length; i += 2) {
    movePairs.push({
      turnNumber: Math.floor(i / 2) + 1,
      lightIdx: i,
      lightNotation: reconstructedHistory[i].notation,
      lightPly: analysis?.plies[i] ?? null,
      darkIdx: i + 1,
      darkNotation: reconstructedHistory[i + 1]?.notation,
      darkPly: analysis?.plies[i + 1] ?? null,
    });
  }

  // Key moments list (blunders, mistakes, misses, brilliant/great moves)
  const keyMoments = useMemo(() => {
    if (!analysis) return [];
    return analysis.plies
      .filter((p) => {
        if (momentFilter === 'key') {
          return (
            p.classification === 'blunder' ||
            p.classification === 'miss' ||
            p.classification === 'mistake' ||
            p.classification === 'great' ||
            p.classification === 'brilliant'
          );
        }
        if (momentFilter === 'errors') {
          return (
            p.classification === 'blunder' ||
            p.classification === 'miss' ||
            p.classification === 'mistake' ||
            p.classification === 'inaccuracy'
          );
        }
        if (momentFilter === 'best') {
          return (
            p.classification === 'brilliant' ||
            p.classification === 'great' ||
            p.classification === 'best' ||
            p.classification === 'book'
          );
        }
        return true;
      })
      .map((p) => ({
        plyIndex: p.plyIndex,
        turnNumber: Math.floor(p.plyIndex / 2) + 1,
        side: p.side,
        notation: p.notation,
        classification: p.classification,
        note: p.tacticalNoteTr || p.tacticalNote || '',
      }));
  }, [analysis, momentFilter]);

  // Jump to next blunder, miss or mistake
  const handleJumpNextMistake = () => {
    if (!analysis) return;
    setIsAutoplaying(false);
    const isErr = (cls: MoveClassification) =>
      cls === 'blunder' || cls === 'miss' || cls === 'mistake' || cls === 'inaccuracy';
    const nextIdx = analysis.plies.findIndex(
      (p, idx) => idx > viewPlyIndex && isErr(p.classification)
    );
    if (nextIdx !== -1) {
      setViewPlyIndex(nextIdx);
    } else {
      const firstIdx = analysis.plies.findIndex((p) => isErr(p.classification));
      if (firstIdx !== -1) setViewPlyIndex(firstIdx);
    }
  };

  // Jump to previous mistake
  const handleJumpPrevMistake = () => {
    if (!analysis) return;
    setIsAutoplaying(false);
    for (let i = viewPlyIndex - 1; i >= 0; i--) {
      const p = analysis.plies[i];
      if (
        p.classification === 'blunder' ||
        p.classification === 'miss' ||
        p.classification === 'mistake' ||
        p.classification === 'inaccuracy'
      ) {
        setViewPlyIndex(i);
        return;
      }
    }
  };

  // Start "Try Best Move" exploration
  const handleStartPractice = () => {
    if (!currentAnalyzedPly) return;
    setIsAutoplaying(false);
    setPracticeActive(true);
    setPracticeBoard(currentAnalyzedPly.boardBefore);
    setPracticeSelected(null);
    setPracticeFeedback({
      success: false,
      text: 'Find the engine’s best continuation from this position.',
    });
  };

  // Exit practice exploration
  const handleExitPractice = () => {
    setPracticeActive(false);
    setPracticeSelected(null);
    setPracticeBoard(null);
    setPracticeFeedback(null);
  };

  // Play best move on board automatically
  const handleShowSolution = () => {
    if (!currentAnalyzedPly || !currentAnalyzedPly.bestMove) return;
    const best = currentAnalyzedPly.bestMove;
    const next = applyMove(currentAnalyzedPly.boardBefore, best);
    setPracticeBoard(next);
    setPracticeSelected(null);
    soundFX.playVictory();
    setPracticeFeedback({
      success: true,
      text: `Top engine move: ${currentAnalyzedPly.bestMoveNotation || 'Best move'}.`,
    });
  };

  // Handle board square click during practice mode
  const handlePracticeSquareClick = (coord: Coord) => {
    if (!practiceActive || !currentAnalyzedPly || !practiceBoard) return;
    const sideToMove = currentAnalyzedPly.side;

    if (!practiceSelected) {
      const p = practiceBoard[coord.row]?.[coord.col];
      if (p && p.side === sideToMove) {
        setPracticeSelected(coord);
      }
      return;
    }

    // Attempt move
    const legalMoves = getMovesForPiece(practiceBoard, practiceSelected, true);
    const chosen = legalMoves.find((m) => m.to.row === coord.row && m.to.col === coord.col);

    if (!chosen) {
      const p = practiceBoard[coord.row]?.[coord.col];
      if (p && p.side === sideToMove) {
        setPracticeSelected(coord);
      } else {
        setPracticeSelected(null);
      }
      return;
    }

    const next = applyMove(practiceBoard, chosen);
    setPracticeBoard(next);
    setPracticeSelected(null);

    const isMatch =
      currentAnalyzedPly.bestMove &&
      chosen.from.row === currentAnalyzedPly.bestMove.from.row &&
      chosen.from.col === currentAnalyzedPly.bestMove.from.col &&
      chosen.to.row === currentAnalyzedPly.bestMove.to.row &&
      chosen.to.col === currentAnalyzedPly.bestMove.to.col;

    if (isMatch) {
      soundFX.playVictory();
      setPracticeFeedback({
        success: true,
        text: `Tebrikler! En iyi hamleyi buldun: ${formatMoveNotation(chosen)}!`,
      });
    } else {
      soundFX.playMove();
      setPracticeFeedback({
        success: false,
        text: `Farklı bir hamle denedin: ${formatMoveNotation(chosen)}. Önerilen: ${
          currentAnalyzedPly.bestMoveNotation || 'En iyi hamle'
        }.`,
      });
    }
  };

  const resolvedOpeningTitle =
    analysis?.openingName || selectedMatch?.openingName || 'Standard / Open Book';

  const whiteTier = analysis ? getPerformanceTier(analysis.whiteAccuracy, analysis.counts.light.blunder) : null;
  const darkTier = analysis ? getPerformanceTier(analysis.blackAccuracy, analysis.counts.dark.blunder) : null;

  return (
    <div className="w-full flex flex-col lg:flex-row items-center lg:items-start justify-center gap-6">
      {/* Left Column: Eval Bar + Board + Playback Controls + Diagnosis Coach Card */}
      <div className="w-full max-w-[596px] flex flex-col">
        {/* Header Bar */}
        <div className="flex items-center justify-between gap-3 py-2 px-1">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-[#9e9b93] tabular-nums truncate">
              <span className="font-semibold text-[#81b64c]">Match Analysis & Review</span>
              <span aria-hidden="true">·</span>
              <span className="truncate text-[#d4a359] font-medium">{resolvedOpeningTitle}</span>
            </div>
            <h1 className="text-base font-bold text-[#f1efe9] truncate mt-0.5">
              {selectedMatch
                ? `${selectedMatch.whiteName} vs ${selectedMatch.blackName}`
                : 'Select a Completed Match'}
            </h1>
          </div>

          <button
            type="button"
            onClick={onBackToPlay}
            className="px-3 py-1.5 rounded-md bg-[#312e2a] hover:bg-[#3d3934] text-xs font-semibold text-[#e2dfd7] border border-white/10 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            Back to Match
          </button>
        </div>

        {/* Eval Bar + 7x7 Board */}
        <div className="flex items-stretch gap-2.5 w-full">
          {/* Vertical Evaluation Bar */}
          <div className="w-6 shrink-0 rounded-[5px] overflow-hidden border border-white/15 bg-[#2d2b27] flex flex-col justify-between relative select-none">
            <div
              className="w-full bg-[#34312d] transition-all duration-300"
              style={{ height: `${100 - whitePercent}%` }}
            />
            <div
              className="w-full bg-[#eae7de] transition-all duration-300"
              style={{ height: `${whitePercent}%` }}
            />
            <div className="absolute inset-x-0 top-1/2 h-px bg-[#81b64c]/60 pointer-events-none" />
            <span
              className={`absolute left-0 right-0 text-center text-[9px] font-mono font-bold tabular-nums pointer-events-none ${
                currentEvalLight >= 0 ? 'bottom-1 text-[#1b1a17]' : 'top-1 text-[#f1efe9]'
              }`}
            >
              {formatEval(currentEvalLight)}
            </span>
          </div>

          <div className="flex-1 min-w-0">
            <GameBoard
              board={displayedBoard}
              theme={boardTheme}
              flipped={flipped}
              turn={
                practiceActive && currentAnalyzedPly
                  ? currentAnalyzedPly.side
                  : viewPlyIndex < 0 || viewPlyIndex % 2 === 1
                  ? 'light'
                  : 'dark'
              }
              canInteract={practiceActive}
              selected={practiceSelected}
              legalMovesForSelected={
                practiceActive && practiceSelected && practiceBoard
                  ? getMovesForPiece(practiceBoard, practiceSelected, true)
                  : []
              }
              lastMove={displayedLastMove}
              hintMove={hintArrowMove}
              moveBadge={activeMoveBadge}
              onSelectSquare={handlePracticeSquareClick}
              onExecuteMove={() => {}}
            />
          </div>
        </div>

        {/* Board Navigation Control Bar */}
        <div className="mt-2.5 p-2 rounded-md bg-[#1f1e1b] border border-white/10 flex items-center justify-between gap-2 select-none">
          {/* Step buttons */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={reconstructedHistory.length === 0 || viewPlyIndex === -1}
              onClick={() => {
                setIsAutoplaying(false);
                setViewPlyIndex(-1);
              }}
              title="First move (Home)"
              className="p-1.5 rounded-[4px] bg-[#2a2824] hover:bg-[#36332e] disabled:opacity-30 disabled:pointer-events-none text-[#d8d5cd] cursor-pointer"
            >
              <ChevronFirst className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={reconstructedHistory.length === 0 || viewPlyIndex === -1}
              onClick={() => {
                setIsAutoplaying(false);
                setViewPlyIndex((i) => Math.max(-1, i - 1));
              }}
              title="Previous move (Left arrow)"
              className="p-1.5 rounded-[4px] bg-[#2a2824] hover:bg-[#36332e] disabled:opacity-30 disabled:pointer-events-none text-[#d8d5cd] cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={reconstructedHistory.length === 0}
              onClick={() => setIsAutoplaying((p) => !p)}
              title={isAutoplaying ? 'Pause (Space)' : 'Autoplay (Space)'}
              className={`p-1.5 rounded-[4px] cursor-pointer transition-colors ${
                isAutoplaying
                  ? 'bg-[#81b64c] text-[#151811] font-bold'
                  : 'bg-[#2a2824] hover:bg-[#36332e] text-[#d8d5cd]'
              }`}
            >
              {isAutoplaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </button>
            <button
              type="button"
              disabled={
                reconstructedHistory.length === 0 ||
                viewPlyIndex >= reconstructedHistory.length - 1
              }
              onClick={() => {
                setIsAutoplaying(false);
                setViewPlyIndex((i) => Math.min(reconstructedHistory.length - 1, i + 1));
              }}
              title="Next move (Right arrow)"
              className="p-1.5 rounded-[4px] bg-[#2a2824] hover:bg-[#36332e] disabled:opacity-30 disabled:pointer-events-none text-[#d8d5cd] cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={
                reconstructedHistory.length === 0 ||
                viewPlyIndex >= reconstructedHistory.length - 1
              }
              onClick={() => {
                setIsAutoplaying(false);
                setViewPlyIndex(reconstructedHistory.length - 1);
              }}
              title="Final move (End)"
              className="p-1.5 rounded-[4px] bg-[#2a2824] hover:bg-[#36332e] disabled:opacity-30 disabled:pointer-events-none text-[#d8d5cd] cursor-pointer"
            >
              <ChevronLast className="w-4 h-4" />
            </button>
          </div>

          {/* Quick jump to mistake */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!analysis || analysis.plies.length === 0}
              onClick={handleJumpPrevMistake}
              title="Previous mistake"
              className="p-1.5 rounded-[4px] bg-[#2a2824] hover:bg-[#36332e] disabled:opacity-30 text-[#eab308] cursor-pointer"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!analysis || analysis.plies.length === 0}
              onClick={handleJumpNextMistake}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] bg-[#2a2824] hover:bg-[#36332e] disabled:opacity-30 text-xs font-semibold text-[#f97316] border border-white/10 cursor-pointer whitespace-nowrap"
            >
              <span>Next Mistake</span>
              <ChevronRight className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={onToggleFlip}
              title="Flip Board"
              className="p-1.5 rounded-[4px] bg-[#2a2824] hover:bg-[#36332e] text-[#d8d5cd] cursor-pointer"
            >
              <Repeat className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Move Diagnosis Coach Card */}
        <div className="mt-2.5 p-3.5 rounded-md bg-[#272522] border border-white/10">
          {analyzing ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#f1efe9]">
                  Evaluating moves, openings & tactical alternatives...
                </span>
                <span className="font-mono text-[#81b64c] tabular-nums">
                  {progress.done} / {progress.total}
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-[#1f1e1b] overflow-hidden">
                <div
                  className="h-full bg-[#81b64c] transition-all duration-150"
                  style={{
                    width: `${
                      progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          ) : practiceActive ? (
            /* Interactive Exploration Mode Active */
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-xs font-bold bg-[#81b64c]/20 border-[#81b64c]/40 text-[#81b64c]">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Practice Mode / En İyi Hamleyi Dene</span>
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleShowSolution}
                    className="px-2.5 py-1 rounded bg-[#33302c] hover:bg-[#3f3b36] text-[11px] font-semibold text-[#f1efe9] cursor-pointer border border-white/10"
                  >
                    Show Solution
                  </button>
                  <button
                    type="button"
                    onClick={handleExitPractice}
                    className="px-2.5 py-1 rounded bg-[#1f1e1b] hover:bg-[#2b2824] text-[11px] font-semibold text-[#9e9b93] hover:text-[#f1efe9] cursor-pointer border border-white/10"
                  >
                    Exit
                  </button>
                </div>
              </div>

              {practiceFeedback && (
                <p
                  className={`text-xs font-medium leading-relaxed ${
                    practiceFeedback.success ? 'text-[#81b64c]' : 'text-[#f1efe9]'
                  }`}
                >
                  {practiceFeedback.text}
                </p>
              )}
            </div>
          ) : currentAnalyzedPly ? (
            /* Standard Diagnosis View */
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-1.5">
                {(() => {
                  const meta = CLASSIFICATION_META[currentAnalyzedPly.classification];
                  const Icon = meta.icon;
                  return (
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className="w-6 h-6 rounded-full inline-flex items-center justify-center font-black leading-none shrink-0 shadow-sm"
                        style={{
                          backgroundColor: meta.badgeBg,
                          color: meta.badgeText,
                          fontSize:
                            meta.shortLabel === '!!' ||
                            meta.shortLabel === '??' ||
                            meta.shortLabel === '?!'
                              ? '11px'
                              : '13px',
                        }}
                      >
                        {meta.shortLabel}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-xs font-bold ${meta.bgClass} ${meta.colorClass}`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>
                          {currentAnalyzedPly.notation} · {meta.label} ({meta.labelTr})
                        </span>
                      </span>
                      {currentAnalyzedPly.openingName && (
                        <span className="text-xs text-[#d4a359] font-medium flex items-center gap-1">
                          <BookOpen className="w-3 h-3" />
                          <span>{currentAnalyzedPly.openingName}</span>
                        </span>
                      )}
                    </div>
                  );
                })()}

                {/* Tactical Explanation */}
                <p className="text-xs text-[#cfccc4] leading-relaxed">
                  {currentAnalyzedPly.tacticalNoteTr || currentAnalyzedPly.tacticalNote}
                </p>

                {currentAnalyzedPly.bestMoveNotation &&
                  currentAnalyzedPly.classification !== 'best' &&
                  currentAnalyzedPly.classification !== 'great' &&
                  currentAnalyzedPly.classification !== 'brilliant' &&
                  currentAnalyzedPly.classification !== 'book' && (
                    <div className="flex items-center gap-2 text-xs text-[#9e9b93]">
                      <span>Best alternative:</span>
                      <span className="font-mono font-bold text-[#81b64c]">
                        {currentAnalyzedPly.bestMoveNotation}
                      </span>
                      <span className="text-[11px] text-[#7c7972]">
                        (Diff: {(currentAnalyzedPly.cpLoss / 100).toFixed(1)} Pioneers)
                      </span>
                    </div>
                  )}

                {/* Top Scanned Candidate Moves */}
                {currentAnalyzedPly.topCandidates && currentAnalyzedPly.topCandidates.length > 0 && (
                  <div className="pt-1.5 flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-[#7c7972] mr-0.5">
                      Top Candidates:
                    </span>
                    {currentAnalyzedPly.topCandidates.slice(0, 4).map((cand, idx) => {
                      const cMeta = CLASSIFICATION_META[cand.classification];
                      const moverSign = currentAnalyzedPly.side === 'light' ? 1 : -1;
                      const lightEval = cand.evalCentipawns * moverSign;
                      return (
                        <span
                          key={`${cand.notation}-${idx}`}
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono border ${
                            idx === 0
                              ? 'bg-[#81b64c]/15 border-[#81b64c]/35 text-[#f1efe9]'
                              : 'bg-[#1f1e1b] border-white/10 text-[#cfccc4]'
                          }`}
                        >
                          <span className={cMeta.colorClass}>{cMeta.shortLabel}</span>
                          <span className="font-semibold">{cand.notation}</span>
                          <span className="text-[10px] text-[#9e9b93]">
                            ({formatEval(lightEval)})
                          </span>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex sm:flex-col gap-1.5 shrink-0">
                {currentAnalyzedPly.classification !== 'best' &&
                  currentAnalyzedPly.classification !== 'great' &&
                  currentAnalyzedPly.classification !== 'brilliant' &&
                  currentAnalyzedPly.classification !== 'book' && (
                    <button
                      type="button"
                      onClick={handleStartPractice}
                      className="px-2.5 py-1.5 rounded-[5px] text-xs font-bold bg-[#81b64c] hover:bg-[#8ec557] text-[#151811] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Try Best Move
                    </button>
                  )}

                <button
                  type="button"
                  onClick={() => setShowBestArrow((v) => !v)}
                  className={`px-2.5 py-1.5 rounded-[5px] text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                    showBestArrow
                      ? 'bg-[#33362c] border-[#81b64c] text-[#f1efe9]'
                      : 'bg-[#1f1e1b] border-white/10 text-[#9e9b93]'
                  }`}
                >
                  Best Arrow: {showBestArrow ? 'On' : 'Off'}
                </button>
              </div>
            </div>
          ) : (
            <p className="text-xs text-[#9e9b93]">
              {selectedMatch
                ? 'Use the controls or arrow keys to step through moves and inspect errors.'
                : 'Select a match from Saved Games to begin deep review.'}
            </p>
          )}
        </div>
      </div>

      {/* Right Column: Review Summary, Eval Timeline, Key Moments, & Move List */}
      <aside className="w-full lg:w-[410px] shrink-0 bg-[#272522] border border-white/10 rounded-lg flex flex-col overflow-hidden lg:h-[min(720px,calc(100vh-100px))]">
        {/* Tab switcher */}
        <div className="grid grid-cols-2 bg-[#1f1e1b] border-b border-white/10 p-1 gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setPanelTab('analysis')}
            className={`py-2 px-2 rounded-[5px] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              panelTab === 'analysis'
                ? 'bg-[#312e2a] text-[#f1efe9]'
                : 'text-[#9e9b93] hover:text-[#f1efe9]'
            }`}
          >
            Match Analysis
          </button>
          <button
            type="button"
            onClick={() => setPanelTab('history')}
            className={`py-2 px-2 rounded-[5px] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              panelTab === 'history'
                ? 'bg-[#312e2a] text-[#f1efe9]'
                : 'text-[#9e9b93] hover:text-[#f1efe9]'
            }`}
          >
            Saved Games ({savedMatches.length})
          </button>
        </div>

        <div className="flex-1 overflow-y-auto custom-scroll p-4 space-y-4">
          {panelTab === 'analysis' ? (
            !selectedMatch ? (
              <div className="py-12 text-center space-y-2">
                <History className="w-7 h-7 text-[#7c7972] mx-auto" />
                <p className="text-sm font-semibold text-[#e2dfd7]">No match selected</p>
                <p className="text-xs text-[#9e9b93]">
                  Play a ranked, bot or local game, or pick one from Saved Games.
                </p>
              </div>
            ) : (
              <>
                {/* Accuracy & Performance Summary */}
                {analysis && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <div className="p-2.5 rounded-md bg-[#1f1e1b] border border-white/8 space-y-0.5">
                        <div className="text-[11px] text-[#9e9b93] truncate">
                          White · {selectedMatch.whiteName}
                        </div>
                        <div className="text-xl font-extrabold text-[#f1efe9] font-mono tabular-nums">
                          {analysis.whiteAccuracy}%
                        </div>
                        {whiteTier && (
                          <div className="text-[10px] font-semibold text-[#81b64c] truncate">
                            {whiteTier.title}
                          </div>
                        )}
                      </div>
                      <div className="p-2.5 rounded-md bg-[#1f1e1b] border border-white/8 space-y-0.5">
                        <div className="text-[11px] text-[#9e9b93] truncate">
                          Black · {selectedMatch.blackName}
                        </div>
                        <div className="text-xl font-extrabold text-[#f1efe9] font-mono tabular-nums">
                          {analysis.blackAccuracy}%
                        </div>
                        {darkTier && (
                          <div className="text-[10px] font-semibold text-[#81b64c] truncate">
                            {darkTier.title}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Quality Classification Breakdown */}
                    <div className="p-2.5 rounded-md bg-[#1f1e1b] border border-white/8 space-y-2 text-xs tabular-nums">
                      {(
                        [
                          'brilliant',
                          'great',
                          'best',
                          'good',
                          'book',
                          'inaccuracy',
                          'mistake',
                          'miss',
                          'blunder',
                        ] as MoveClassification[]
                      ).map((cls) => {
                        const meta = CLASSIFICATION_META[cls];
                        const lightCount = analysis.counts.light[cls] || 0;
                        const darkCount = analysis.counts.dark[cls] || 0;
                        const isDoubleAscii =
                          meta.shortLabel === '!!' ||
                          meta.shortLabel === '??' ||
                          meta.shortLabel === '?!';
                        return (
                          <div
                            key={cls}
                            className="grid grid-cols-[1fr_44px_44px] items-center text-xs"
                          >
                            <span className={`font-semibold flex items-center gap-2 ${meta.colorClass}`}>
                              <span
                                className="w-6 h-6 rounded-full inline-flex items-center justify-center font-black shrink-0 leading-none shadow-sm"
                                style={{
                                  backgroundColor: meta.badgeBg,
                                  color: meta.badgeText,
                                  fontSize: isDoubleAscii ? '11px' : '13px',
                                }}
                              >
                                {meta.shortLabel}
                              </span>
                              <span>
                                {meta.label} ({meta.labelTr})
                              </span>
                            </span>
                            <span className="text-right font-mono text-[#f1efe9]">{lightCount}</span>
                            <span className="text-right font-mono text-[#9e9b93]">{darkCount}</span>
                          </div>
                        );
                      })}
                    </div>

                    {/* Interactive Advantage Timeline Chart */}
                    {analysis.plies.length > 0 && (
                      <div className="p-2.5 rounded-md bg-[#1f1e1b] border border-white/8">
                        <div className="flex items-center justify-between text-[11px] text-[#9e9b93] mb-1.5">
                          <span>Advantage Timeline</span>
                          <span className="text-[10px] text-[#7c7972]">Click move to view</span>
                        </div>
                        <svg
                          viewBox={`0 0 ${Math.max(1, analysis.plies.length)} 60`}
                          preserveAspectRatio="none"
                          className="w-full h-16 bg-[#272522] rounded overflow-hidden"
                        >
                          {/* Neutral Center Line */}
                          <line
                            x1="0"
                            y1="30"
                            x2={analysis.plies.length}
                            y2="30"
                            stroke="rgba(255,255,255,0.15)"
                            strokeWidth="0.8"
                          />
                          {analysis.plies.map((ply, idx) => {
                            const capped = Math.max(-700, Math.min(700, ply.evalAfterLight));
                            const barHeight = Math.max(2, (Math.abs(capped) / 700) * 28);
                            const y = capped >= 0 ? 30 - barHeight : 30;
                            const isSelected = viewPlyIndex === idx;
                            const meta = CLASSIFICATION_META[ply.classification];

                            return (
                              <g key={idx} className="cursor-pointer" onClick={() => setViewPlyIndex(idx)}>
                                <rect
                                  x={idx + 0.08}
                                  y={y}
                                  width={0.84}
                                  height={barHeight}
                                  fill={
                                    isSelected
                                      ? '#81b64c'
                                      : capped >= 0
                                      ? 'rgba(241, 239, 233, 0.72)'
                                      : 'rgba(120, 117, 110, 0.75)'
                                  }
                                />
                                {/* Marker for blunders / misses / mistakes / great / brilliant */}
                                {(ply.classification === 'blunder' ||
                                  ply.classification === 'miss' ||
                                  ply.classification === 'mistake' ||
                                  ply.classification === 'great' ||
                                  ply.classification === 'brilliant') && (
                                  <circle
                                    cx={idx + 0.5}
                                    cy={capped >= 0 ? Math.max(4, y - 2) : Math.min(56, y + barHeight + 2)}
                                    r="1.4"
                                    fill={meta.dotColor}
                                  />
                                )}
                              </g>
                            );
                          })}
                        </svg>
                      </div>
                    )}

                    {/* Filter Pills */}
                    <div className="flex items-center gap-1.5 text-xs overflow-x-auto pb-1">
                      <button
                        type="button"
                        onClick={() => setMomentFilter('all')}
                        className={`px-2.5 py-1 rounded-[4px] cursor-pointer whitespace-nowrap transition-colors ${
                          momentFilter === 'all'
                            ? 'bg-[#81b64c] text-[#151811] font-bold'
                            : 'bg-[#1f1e1b] text-[#9e9b93] hover:text-[#f1efe9]'
                        }`}
                      >
                        All Moves
                      </button>
                      <button
                        type="button"
                        onClick={() => setMomentFilter('key')}
                        className={`px-2.5 py-1 rounded-[4px] cursor-pointer whitespace-nowrap transition-colors ${
                          momentFilter === 'key'
                            ? 'bg-[#81b64c] text-[#151811] font-bold'
                            : 'bg-[#1f1e1b] text-[#9e9b93] hover:text-[#f1efe9]'
                        }`}
                      >
                        Key Moments
                      </button>
                      <button
                        type="button"
                        onClick={() => setMomentFilter('errors')}
                        className={`px-2.5 py-1 rounded-[4px] cursor-pointer whitespace-nowrap transition-colors ${
                          momentFilter === 'errors'
                            ? 'bg-[#ef4444] text-[#ffffff] font-bold'
                            : 'bg-[#1f1e1b] text-[#9e9b93] hover:text-[#f1efe9]'
                        }`}
                      >
                        Mistakes & Blunders
                      </button>
                      <button
                        type="button"
                        onClick={() => setMomentFilter('best')}
                        className={`px-2.5 py-1 rounded-[4px] cursor-pointer whitespace-nowrap transition-colors ${
                          momentFilter === 'best'
                            ? 'bg-[#22d3ee] text-[#151811] font-bold'
                            : 'bg-[#1f1e1b] text-[#9e9b93] hover:text-[#f1efe9]'
                        }`}
                      >
                        Best & Brilliant
                      </button>
                    </div>

                    {/* Filtered Moments Quick-Chips */}
                    {momentFilter !== 'all' && (
                      <div className="space-y-1.5">
                        {keyMoments.length === 0 ? (
                          <p className="text-xs text-[#7c7972] py-2">No moves matched this filter.</p>
                        ) : (
                          <div className="flex flex-col gap-1 max-h-48 overflow-y-auto custom-scroll">
                            {keyMoments.map((km) => {
                              const meta = CLASSIFICATION_META[km.classification];
                              return (
                                <button
                                  key={km.plyIndex}
                                  type="button"
                                  onClick={() => setViewPlyIndex(km.plyIndex)}
                                  className={`w-full text-left p-1.5 rounded-[4px] border flex items-center justify-between text-xs cursor-pointer transition-colors ${
                                    viewPlyIndex === km.plyIndex
                                      ? 'bg-[#33362c] border-[#81b64c]'
                                      : 'bg-[#1f1e1b] border-white/8 hover:border-white/20'
                                  }`}
                                >
                                  <div className="flex items-center gap-2 truncate">
                                    <span className="font-mono text-[#9e9b93]">
                                      {km.turnNumber}.{km.side === 'dark' ? '..' : ''}
                                    </span>
                                    <span className="font-bold text-[#f1efe9]">{km.notation}</span>
                                    <span className={`text-[10px] font-semibold ${meta.colorClass}`}>
                                      {meta.labelTr}
                                    </span>
                                  </div>
                                  <ChevronRight className="w-3.5 h-3.5 text-[#7c7972] shrink-0" />
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Move Notation List */}
                <div className="space-y-1 font-mono text-xs tabular-nums">
                  <div className="grid grid-cols-[30px_1fr_1fr] gap-1 px-1 text-[10px] text-[#7c7972] uppercase font-semibold">
                    <span>#</span>
                    <span>White</span>
                    <span>Black</span>
                  </div>
                  {movePairs.map((pair) => (
                    <div
                      key={pair.turnNumber}
                      className="grid grid-cols-[30px_1fr_1fr] gap-1 items-center rounded-[4px] odd:bg-[#22201d] p-0.5"
                    >
                      <span className="px-1.5 text-[#7c7972] text-[11px]">
                        {pair.turnNumber}.
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setIsAutoplaying(false);
                          setViewPlyIndex(pair.lightIdx);
                        }}
                        className={`flex items-center justify-between gap-1 px-2 py-1.5 rounded-[3px] text-left cursor-pointer transition-colors ${
                          viewPlyIndex === pair.lightIdx
                            ? 'bg-[#81b64c]/25 text-[#f1efe9] font-semibold ring-1 ring-[#81b64c]'
                            : 'text-[#d8d5cd] hover:bg-white/6'
                        }`}
                      >
                        <span className="truncate">{pair.lightNotation}</span>
                        {pair.lightPly && (() => {
                          const lMeta = CLASSIFICATION_META[pair.lightPly.classification];
                          const isDoubleAscii =
                            lMeta.shortLabel === '!!' ||
                            lMeta.shortLabel === '??' ||
                            lMeta.shortLabel === '?!';
                          return (
                            <span
                              className="w-5 h-5 rounded-full inline-flex items-center justify-center font-black shrink-0 leading-none"
                              style={{
                                backgroundColor: lMeta.badgeBg,
                                color: lMeta.badgeText,
                                fontSize: isDoubleAscii ? '10px' : '12px',
                              }}
                            >
                              {lMeta.shortLabel}
                            </span>
                          );
                        })()}
                      </button>

                      {pair.darkNotation ? (
                        <button
                          type="button"
                          onClick={() => {
                            setIsAutoplaying(false);
                            setViewPlyIndex(pair.darkIdx);
                          }}
                          className={`flex items-center justify-between gap-1 px-2 py-1.5 rounded-[3px] text-left cursor-pointer transition-colors ${
                            viewPlyIndex === pair.darkIdx
                              ? 'bg-[#81b64c]/25 text-[#f1efe9] font-semibold ring-1 ring-[#81b64c]'
                              : 'text-[#d8d5cd] hover:bg-white/6'
                          }`}
                        >
                          <span className="truncate">{pair.darkNotation}</span>
                          {pair.darkPly && (() => {
                            const dMeta = CLASSIFICATION_META[pair.darkPly.classification];
                            const isDoubleAscii =
                              dMeta.shortLabel === '!!' ||
                              dMeta.shortLabel === '??' ||
                              dMeta.shortLabel === '?!';
                            return (
                              <span
                                className="w-5 h-5 rounded-full inline-flex items-center justify-center font-black shrink-0 leading-none"
                                style={{
                                  backgroundColor: dMeta.badgeBg,
                                  color: dMeta.badgeText,
                                  fontSize: isDoubleAscii ? '10px' : '12px',
                                }}
                              >
                                {dMeta.shortLabel}
                              </span>
                            );
                          })()}
                        </button>
                      ) : (
                        <span />
                      )}
                    </div>
                  ))}
                </div>
              </>
            )
          ) : (
            /* Saved Games Tab */
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs pb-2 border-b border-white/8">
                <span className="font-semibold text-[#cfccc4]">Recent Played Matches</span>
                <button
                  type="button"
                  onClick={onRefreshMatches}
                  disabled={loadingMatches}
                  className="flex items-center gap-1 text-[11px] text-[#9e9b93] hover:text-[#f1efe9] cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingMatches ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>

              {savedMatches.length === 0 ? (
                <p className="text-xs text-[#7c7972] py-8 text-center">
                  Complete any Ranked, Bot, or Local game to review it here.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {savedMatches.map((m) => {
                    const isSelected = selectedMatch?.id === m.id;
                    const resultText =
                      m.winner === 'draw'
                        ? 'Draw'
                        : m.winner === 'light'
                        ? `${m.whiteName} won`
                        : `${m.blackName} won`;

                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          onSelectMatch(m);
                          setPanelTab('analysis');
                        }}
                        className={`w-full text-left p-2.5 rounded-md border transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#33362c] border-[#81b64c]'
                            : 'bg-[#1f1e1b] border-white/8 hover:border-white/20'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#f1efe9] truncate">
                            {m.whiteName} vs {m.blackName}
                          </span>
                          <span className="text-[11px] font-mono text-[#81b64c] shrink-0 tabular-nums">
                            {m.moves.length} moves
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-[#9e9b93] mt-1 truncate">
                          <span className="font-semibold text-[#81b64c]">{m.gameMode.toUpperCase()}</span>
                          <span aria-hidden="true">·</span>
                          <span>{resultText}</span>
                          {m.openingName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate text-[#d4a359]">{m.openingName}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{formatShortDate(m.createdAt)}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
