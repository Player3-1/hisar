import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  GitBranch,
  Lightbulb,
  Repeat,
  RotateCcw,
  Target,
} from 'lucide-react';
import { chooseBotMove } from '../engine/bot';
import { formatOpeningStepLabel, getStepOptions } from '../engine/openings';
import {
  applyMove,
  createInitialBoard,
  formatMoveNotation,
  getAllOpeningLines,
  getMovesForPiece,
} from '../engine/rules';
import {
  BoardTheme,
  Coord,
  Move,
  OpeningDefinition,
  OpeningMoveOption,
  OpeningStep,
  Piece,
  Side,
} from '../types/game';
import { soundFX } from '../utils/sound';
import { GameBoard } from './GameBoard';

interface OpeningAcademyProps {
  openings: OpeningDefinition[];
  boardTheme: BoardTheme;
  flipped: boolean;
  onToggleFlip: () => void;
  onBackToPlay: () => void;
}

interface TimelineFrame {
  boardBefore: (Piece | null)[][];
  boardAfter: (Piece | null)[][];
  move: Move | null;
  notation: string;
  turn: Side;
}

function resolveMoveFromCoords(
  board: (Piece | null)[][],
  from: Coord,
  to: Coord
): Move | null {
  const legal = getMovesForPiece(board, from, true);
  return legal.find((m) => m.to.row === to.row && m.to.col === to.col) ?? null;
}

function resolveMoveFromNotation(
  board: (Piece | null)[][],
  side: Side,
  notation: string
): Move | null {
  for (let r = 0; r < 7; r++) {
    for (let c = 0; c < 7; c++) {
      const p = board[r][c];
      if (!p || p.side !== side) continue;
      const legal = getMovesForPiece(board, { row: r, col: c }, true);
      const match = legal.find((m) => formatMoveNotation(m) === notation);
      if (match) return match;
    }
  }
  return null;
}

export const OpeningAcademy: React.FC<OpeningAcademyProps> = ({
  openings,
  boardTheme,
  flipped,
  onToggleFlip,
  onBackToPlay,
}) => {
  const [selectedOpeningId, setSelectedOpeningId] = useState<string>(
    () => openings[0]?.id ?? ''
  );
  const [selectedLineIdx, setSelectedLineIdx] = useState<number>(0);
  const [mode, setMode] = useState<'study' | 'practice'>('study');
  const [studyIndex, setStudyIndex] = useState<number>(-1);
  const [selectedOptionIdxByStep, setSelectedOptionIdxByStep] = useState<Record<number, number>>(
    {}
  );

  // Interactive Practice Drill State
  const [practiceSide, setPracticeSide] = useState<Side>('light');
  const [practiceBoard, setPracticeBoard] = useState<(Piece | null)[][]>(() =>
    createInitialBoard()
  );
  const [practiceStepIdx, setPracticeStepIdx] = useState<number>(0);
  const [practiceSelected, setPracticeSelected] = useState<Coord | null>(null);
  const [practiceLastMove, setPracticeLastMove] = useState<Move | null>(null);
  const [practiceHint, setPracticeHint] = useState<Move | null>(null);
  const [practiceFeedback, setPracticeFeedback] = useState<{
    kind: 'info' | 'error' | 'success';
    text: string;
  } | null>(null);
  const [practiceBusy, setPracticeBusy] = useState<boolean>(false);

  const activeOpening = useMemo(() => {
    return openings.find((o) => o.id === selectedOpeningId) ?? openings[0] ?? null;
  }, [openings, selectedOpeningId]);

  const openingLines = useMemo<OpeningStep[][]>(() => {
    if (!activeOpening) return [];
    return getAllOpeningLines(activeOpening);
  }, [activeOpening]);

  const activeSteps = useMemo<OpeningStep[]>(() => {
    if (openingLines.length === 0) return [];
    return openingLines[Math.min(selectedLineIdx, openingLines.length - 1)] ?? openingLines[0];
  }, [openingLines, selectedLineIdx]);

  useEffect(() => {
    if (activeOpening && activeOpening.id !== selectedOpeningId) {
      setSelectedOpeningId(activeOpening.id);
    } else if (!activeOpening && selectedOpeningId !== '') {
      setSelectedOpeningId('');
    }
  }, [activeOpening, selectedOpeningId]);

  // Build deterministic study timeline for the selected line + option selections
  const studyFrames = useMemo<TimelineFrame[]>(() => {
    if (activeSteps.length === 0) return [];
    const frames: TimelineFrame[] = [];
    let board = createInitialBoard();

    for (let i = 0; i < activeSteps.length; i++) {
      const step = activeSteps[i];
      const side: Side = i % 2 === 0 ? 'light' : 'dark';
      let chosenMove: Move | null = null;
      let label = formatOpeningStepLabel(step);

      if (step.kind === 'move') {
        const opts = getStepOptions(step);
        const chosenIdx = Math.min(selectedOptionIdxByStep[i] ?? 0, Math.max(0, opts.length - 1));
        const opt = opts[chosenIdx];
        if (opt) {
          chosenMove = resolveMoveFromCoords(board, opt.from, opt.to);
          label = opt.notation;
        }
      } else {
        if (step.sampleNotation) {
          chosenMove = resolveMoveFromNotation(board, side, step.sampleNotation);
        }
        if (!chosenMove) {
          chosenMove = chooseBotMove(board, side, 'kalfa');
        }
        label = chosenMove ? `${formatMoveNotation(chosenMove)} (*)` : 'Any Move (*)';
      }

      if (!chosenMove) break;
      const nextBoard = applyMove(board, chosenMove);
      frames.push({
        boardBefore: board,
        boardAfter: nextBoard,
        move: chosenMove,
        notation: label,
        turn: side,
      });
      board = nextBoard;
    }

    return frames;
  }, [activeSteps, selectedOptionIdxByStep]);

  const resetPractice = (targetOpening = activeOpening, sideOverride = practiceSide) => {
    setPracticeBoard(createInitialBoard());
    setPracticeStepIdx(0);
    setPracticeSelected(null);
    setPracticeLastMove(null);
    setPracticeHint(null);
    setPracticeBusy(false);
    setPracticeFeedback(
      targetOpening
        ? {
            kind: 'info',
            text:
              sideOverride === 'light'
                ? 'Play White’s first move in this opening.'
                : 'Opponent plays first, then it is your turn.',
          }
        : null
    );
  };

  useEffect(() => {
    setSelectedLineIdx(0);
    setStudyIndex(-1);
    setSelectedOptionIdxByStep({});
    resetPractice(activeOpening, practiceSide);
  }, [activeOpening?.id]);

  // Auto-play opponent moves during Practice Drill
  useEffect(() => {
    if (mode !== 'practice' || !activeOpening || activeSteps.length === 0) return;
    if (practiceStepIdx >= activeSteps.length) return;

    const currentTurn: Side = practiceStepIdx % 2 === 0 ? 'light' : 'dark';
    if (currentTurn === practiceSide) return;

    const step = activeSteps[practiceStepIdx];
    setPracticeBusy(true);

    const timer = window.setTimeout(() => {
      let replyMove: Move | null = null;
      if (step.kind === 'move') {
        const opts = getStepOptions(step);
        const opt = opts[0];
        if (opt) {
          replyMove = resolveMoveFromCoords(practiceBoard, opt.from, opt.to);
        }
      } else {
        if (step.sampleNotation) {
          replyMove = resolveMoveFromNotation(practiceBoard, currentTurn, step.sampleNotation);
        }
        if (!replyMove) {
          replyMove = chooseBotMove(practiceBoard, currentTurn, 'kalfa');
        }
      }

      if (replyMove) {
        const nextBoard = applyMove(practiceBoard, replyMove);
        setPracticeBoard(nextBoard);
        setPracticeLastMove(replyMove);
        if (replyMove.captured) soundFX.playCapture();
        else soundFX.playMove();

        const nextIdx = practiceStepIdx + 1;
        setPracticeStepIdx(nextIdx);
        if (nextIdx >= activeSteps.length) {
          soundFX.playVictory();
          setPracticeFeedback({
            kind: 'success',
            text: `Completed "${activeOpening.name}"!`,
          });
        } else {
          setPracticeFeedback({
            kind: 'info',
            text: `Opponent played ${formatMoveNotation(replyMove)}. Your move!`,
          });
        }
      }
      setPracticeBusy(false);
    }, 360);

    return () => {
      window.clearTimeout(timer);
      setPracticeBusy(false);
    };
  }, [activeOpening, activeSteps, mode, practiceBoard, practiceSide, practiceStepIdx]);

  const practiceTurn: Side = practiceStepIdx % 2 === 0 ? 'light' : 'dark';
  const practiceComplete =
    Boolean(activeOpening) && activeSteps.length > 0 && practiceStepIdx >= activeSteps.length;
  const canPracticeInteract =
    mode === 'practice' &&
    Boolean(activeOpening) &&
    !practiceComplete &&
    !practiceBusy &&
    practiceTurn === practiceSide;

  const practiceLegalMoves = useMemo(() => {
    if (!canPracticeInteract || !practiceSelected) return [];
    const p = practiceBoard[practiceSelected.row]?.[practiceSelected.col];
    if (!p || p.side !== practiceSide) return [];
    return getMovesForPiece(practiceBoard, practiceSelected, true);
  }, [canPracticeInteract, practiceBoard, practiceSelected, practiceSide]);

  const handlePracticeSelectSquare = (coord: Coord) => {
    if (!canPracticeInteract) {
      setPracticeSelected(null);
      return;
    }
    const p = practiceBoard[coord.row]?.[coord.col];
    if (p && p.side === practiceSide) {
      if (practiceSelected && practiceSelected.row === coord.row && practiceSelected.col === coord.col) {
        setPracticeSelected(null);
      } else {
        setPracticeSelected(coord);
      }
    } else {
      setPracticeSelected(null);
    }
  };

  const handlePracticeExecuteMove = (playedMove: Move) => {
    if (!canPracticeInteract || !activeOpening) return;
    const step = activeSteps[practiceStepIdx];
    if (!step) return;

    if (step.kind === 'move') {
      const options = getStepOptions(step);
      const matched = options.some(
        (opt) =>
          opt.from.row === playedMove.from.row &&
          opt.from.col === playedMove.from.col &&
          opt.to.row === playedMove.to.row &&
          opt.to.col === playedMove.to.col
      );
      if (!matched) {
        soundFX.playDefeat();
        setPracticeSelected(null);
        setPracticeFeedback({
          kind: 'error',
          text: `Off-book move (${formatMoveNotation(playedMove)}). Expected ${options
            .map((o) => o.notation)
            .join(' or ')}.`,
        });
        return;
      }
    }

    const nextBoard = applyMove(practiceBoard, playedMove);
    setPracticeBoard(nextBoard);
    setPracticeLastMove(playedMove);
    setPracticeSelected(null);
    setPracticeHint(null);
    if (playedMove.captured) soundFX.playCapture();
    else soundFX.playMove();

    const nextIdx = practiceStepIdx + 1;
    setPracticeStepIdx(nextIdx);
    if (nextIdx >= activeSteps.length) {
      soundFX.playVictory();
      setPracticeFeedback({
        kind: 'success',
        text: `Opening mastered: "${activeOpening.name}"!`,
      });
    } else {
      setPracticeFeedback({
        kind: 'info',
        text: `Correct — ${formatMoveNotation(playedMove)}.`,
      });
    }
  };

  const handlePracticeHint = () => {
    if (!canPracticeInteract || !activeOpening) return;
    const step = activeSteps[practiceStepIdx];
    if (!step) return;

    let hint: Move | null = null;
    if (step.kind === 'move') {
      const opt = getStepOptions(step)[0];
      if (opt) {
        hint = resolveMoveFromCoords(practiceBoard, opt.from, opt.to);
      }
    } else if (step.sampleNotation) {
      hint = resolveMoveFromNotation(practiceBoard, practiceSide, step.sampleNotation);
    } else {
      hint = chooseBotMove(practiceBoard, practiceSide, 'kalfa');
    }

    if (hint) {
      setPracticeHint(hint);
      setPracticeSelected(hint.from);
    }
  };

  // Board props depending on Study vs Practice mode
  const initialBoard = useMemo(() => createInitialBoard(), []);
  const studyCurrentFrame =
    studyIndex >= 0 && studyIndex < studyFrames.length ? studyFrames[studyIndex] : null;
  const studyNextFrame =
    studyIndex + 1 >= 0 && studyIndex + 1 < studyFrames.length
      ? studyFrames[studyIndex + 1]
      : null;

  const displayedBoard =
    mode === 'study'
      ? studyCurrentFrame
        ? studyCurrentFrame.boardAfter
        : initialBoard
      : practiceBoard;

  const displayedLastMove =
    mode === 'study' ? studyCurrentFrame?.move ?? null : practiceLastMove;

  const displayedHintMove =
    mode === 'study' ? studyNextFrame?.move ?? null : practiceHint;

  const boardFlipped =
    mode === 'practice' ? (practiceSide === 'dark' ? !flipped : flipped) : flipped;
  const studyTurn: Side = (studyIndex + 1) % 2 === 0 ? 'light' : 'dark';

  return (
    <div className="w-full flex flex-col lg:flex-row items-center lg:items-start justify-center gap-6">
      {/* Left Board Column */}
      <div className="w-full max-w-[560px] flex flex-col">
        <div className="flex items-center justify-between gap-3 py-2 px-1">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-[#9e9b93] tabular-nums">
              <span>Opening Academy</span>
              <span aria-hidden="true">·</span>
              <span>{activeOpening ? `${activeSteps.length} plies` : 'Admin Book'}</span>
              {openingLines.length > 1 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Line {selectedLineIdx + 1}/{openingLines.length}
                  </span>
                </>
              )}
            </div>
            <h1 className="text-base font-bold text-[#f1efe9] truncate mt-0.5">
              {activeOpening ? activeOpening.name : 'No Admin Openings Added Yet'}
            </h1>
          </div>

          <button
            type="button"
            onClick={onBackToPlay}
            className="px-3 py-1.5 rounded-md bg-[#312e2a] hover:bg-[#3d3934] text-xs font-semibold text-[#e2dfd7] border border-white/10 cursor-pointer whitespace-nowrap shrink-0"
          >
            Back to Match
          </button>
        </div>

        <GameBoard
          board={displayedBoard}
          theme={boardTheme}
          flipped={boardFlipped}
          turn={mode === 'practice' ? practiceTurn : studyTurn}
          canInteract={canPracticeInteract}
          selected={mode === 'practice' ? practiceSelected : null}
          legalMovesForSelected={mode === 'practice' ? practiceLegalMoves : []}
          lastMove={displayedLastMove}
          hintMove={displayedHintMove}
          onSelectSquare={(coord) => {
            if (mode === 'practice') {
              setPracticeHint(null);
              handlePracticeSelectSquare(coord);
            }
          }}
          onExecuteMove={(move) => {
            if (mode === 'practice') {
              handlePracticeExecuteMove(move);
            }
          }}
        />

        {/* Bottom Instruction / Control Strip */}
        <div className="mt-3 p-3.5 rounded-md bg-[#272522] border border-white/10 space-y-2.5">
          {!activeOpening ? (
            <p className="text-xs text-[#9e9b93] leading-snug">
              Open the <strong className="text-[#f1efe9]">Admin</strong> panel and record openings
              to study and drill them here.
            </p>
          ) : mode === 'study' ? (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#f1efe9]">
                  {studyNextFrame
                    ? `Next Book Move (${studyIndex + 2}/${studyFrames.length}): ${studyNextFrame.notation}`
                    : studyFrames.length > 0
                    ? 'End of Opening Line'
                    : 'Starting Position'}
                </div>
                <p className="text-[11px] text-[#9e9b93] mt-0.5 leading-snug">
                  Step through the line or switch to Practice mode to play the moves yourself.
                </p>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={studyIndex <= -1}
                  onClick={() => setStudyIndex(-1)}
                  title="Start"
                  className="p-2 rounded-[5px] bg-[#1f1e1b] hover:bg-[#33302c] disabled:opacity-35 disabled:pointer-events-none text-[#e2dfd7] border border-white/8 cursor-pointer"
                >
                  <ChevronFirst className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={studyIndex <= -1}
                  onClick={() => setStudyIndex((i) => Math.max(-1, i - 1))}
                  title="Previous step"
                  className="p-2 rounded-[5px] bg-[#1f1e1b] hover:bg-[#33302c] disabled:opacity-35 disabled:pointer-events-none text-[#e2dfd7] border border-white/8 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={studyIndex >= studyFrames.length - 1}
                  onClick={() => setStudyIndex((i) => Math.min(studyFrames.length - 1, i + 1))}
                  title="Next step"
                  className="p-2 rounded-[5px] bg-[#81b64c] hover:bg-[#8ec557] disabled:opacity-35 disabled:pointer-events-none text-[#151811] cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={studyIndex >= studyFrames.length - 1}
                  onClick={() => setStudyIndex(studyFrames.length - 1)}
                  title="Final step"
                  className="p-2 rounded-[5px] bg-[#1f1e1b] hover:bg-[#33302c] disabled:opacity-35 disabled:pointer-events-none text-[#e2dfd7] border border-white/8 cursor-pointer"
                >
                  <ChevronLast className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onToggleFlip}
                  title="Flip Board"
                  className="p-2 rounded-[5px] bg-[#1f1e1b] hover:bg-[#33302c] text-[#e2dfd7] border border-white/8 cursor-pointer"
                >
                  <Repeat className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div
                  className={`text-xs font-bold flex items-center gap-1.5 ${
                    practiceFeedback?.kind === 'success'
                      ? 'text-[#81b64c]'
                      : practiceFeedback?.kind === 'error'
                      ? 'text-[#f87171]'
                      : 'text-[#f1efe9]'
                  }`}
                >
                  {practiceFeedback?.kind === 'success' && (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>
                    {practiceComplete
                      ? 'Opening Mastered'
                      : `Step ${practiceStepIdx + 1} of ${activeSteps.length} · ${
                          practiceTurn === practiceSide ? 'Your Move' : 'Opponent Replying...'
                        }`}
                  </span>
                </div>
                <p className="text-[11px] text-[#cfccc4] mt-0.5 leading-snug">
                  {practiceFeedback?.text || 'Play the highlighted opening moves on the board.'}
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {!practiceComplete && (
                  <button
                    type="button"
                    disabled={!canPracticeInteract}
                    onClick={handlePracticeHint}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[5px] bg-[#312e2a] hover:bg-[#3d3934] disabled:opacity-40 text-xs font-semibold text-[#e2dfd7] border border-white/10 cursor-pointer whitespace-nowrap"
                  >
                    <Lightbulb className="w-3.5 h-3.5 text-[#81b64c]" />
                    <span>Hint</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => resetPractice()}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[5px] bg-[#312e2a] hover:bg-[#3d3934] text-xs font-semibold text-[#e2dfd7] border border-white/10 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right Column: Admin Opening Book & Sequence Explorer */}
      <aside className="w-full lg:w-[410px] shrink-0 bg-[#272522] border border-white/10 rounded-lg flex flex-col overflow-hidden lg:h-[min(680px,calc(100vh-110px))]">
        <div className="p-2.5 bg-[#1f1e1b] border-b border-white/10 space-y-2 shrink-0">
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#272522] rounded-md border border-white/8">
            <button
              type="button"
              onClick={() => setMode('study')}
              className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-[4px] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'study'
                  ? 'bg-[#35322d] text-[#f1efe9]'
                  : 'text-[#9e9b93] hover:text-[#f1efe9]'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Study Line</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('practice');
                resetPractice(activeOpening, practiceSide);
              }}
              className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-[4px] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'practice'
                  ? 'bg-[#81b64c] text-[#151811]'
                  : 'text-[#9e9b93] hover:text-[#f1efe9]'
              }`}
            >
              <Target className="w-3.5 h-3.5" />
              <span>Practice Drill</span>
            </button>
          </div>

          {mode === 'practice' && (
            <div className="grid grid-cols-2 gap-1.5">
              {(['light', 'dark'] as Side[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setPracticeSide(s);
                    resetPractice(activeOpening, s);
                  }}
                  className={`py-1.5 px-2 rounded-[4px] text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                    practiceSide === s
                      ? 'bg-[#33362c] border-[#81b64c] text-[#f1efe9]'
                      : 'bg-[#272522] border-white/8 text-[#9e9b93] hover:text-[#f1efe9]'
                  }`}
                >
                  {s === 'light' ? 'Drill as White' : 'Drill as Black'}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto custom-scroll p-4 space-y-5">
          {activeOpening && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs pb-2 border-b border-white/8">
                <span className="font-bold text-[#f1efe9] truncate">{activeOpening.name}</span>
                <span className="font-mono text-[#9e9b93] tabular-nums shrink-0">
                  {activeSteps.length} moves
                </span>
              </div>

              {openingLines.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {openingLines.map((_, lineIdx) => (
                    <button
                      key={`line-${lineIdx}`}
                      type="button"
                      onClick={() => {
                        setSelectedLineIdx(lineIdx);
                        setStudyIndex(-1);
                        setSelectedOptionIdxByStep({});
                        resetPractice(activeOpening, practiceSide);
                      }}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold border cursor-pointer transition-colors ${
                        selectedLineIdx === lineIdx
                          ? 'bg-[#33362c] border-[#81b64c] text-[#f1efe9]'
                          : 'bg-[#1f1e1b] border-white/10 text-[#9e9b93] hover:text-[#f1efe9]'
                      }`}
                    >
                      <GitBranch className="w-3 h-3" />
                      <span>{lineIdx === 0 ? 'Main Line' : `Branch ${lineIdx + 1}`}</span>
                    </button>
                  ))}
                </div>
              )}

              <div className="space-y-1.5">
                {activeSteps.map((step, idx) => {
                  const isActiveStudy = mode === 'study' && studyIndex === idx;
                  const isCurrentPractice = mode === 'practice' && practiceStepIdx === idx;
                  const isCompletedPractice = mode === 'practice' && idx < practiceStepIdx;
                  const options: OpeningMoveOption[] = getStepOptions(step);
                  const chosenOptIdx = selectedOptionIdxByStep[idx] ?? 0;

                  return (
                    <div
                      key={`${activeOpening.id}-line-${selectedLineIdx}-step-${idx}`}
                      className={`p-2 rounded-md border transition-colors ${
                        isActiveStudy || isCurrentPractice
                          ? 'bg-[#33362c] border-[#81b64c]'
                          : isCompletedPractice
                          ? 'bg-[#1f1e1b] border-[#81b64c]/35'
                          : 'bg-[#1f1e1b] border-white/8'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (mode === 'study') setStudyIndex(idx);
                          }}
                          className={`text-left text-xs font-mono flex-1 min-w-0 truncate ${
                            mode === 'study' ? 'cursor-pointer hover:text-white' : 'cursor-default'
                          } text-[#e2dfd7]`}
                        >
                          <span className="text-[#7c7972] mr-2">
                            {idx + 1}. {idx % 2 === 0 ? 'W' : 'B'}
                          </span>
                          <span className="font-semibold">{formatOpeningStepLabel(step)}</span>
                        </button>
                        {step.kind === 'any' && (
                          <span className="text-[10px] font-semibold text-[#d4a359] shrink-0">
                            Any legal
                          </span>
                        )}
                      </div>

                      {mode === 'study' && options.length > 1 && (
                        <div className="flex flex-wrap gap-1.5 mt-2">
                          {options.map((opt, optIdx) => (
                            <button
                              key={`${opt.notation}-${optIdx}`}
                              type="button"
                              onClick={() => {
                                setSelectedOptionIdxByStep((prev) => ({
                                  ...prev,
                                  [idx]: optIdx,
                                }));
                                setStudyIndex(idx);
                              }}
                              className={`px-2 py-1 rounded text-[11px] font-mono border cursor-pointer transition-colors ${
                                chosenOptIdx === optIdx
                                  ? 'bg-[#81b64c] border-[#81b64c] text-[#151811] font-bold'
                                  : 'bg-[#272522] border-white/10 text-[#cfccc4] hover:text-white'
                              }`}
                            >
                              {opt.notation}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Admin Openings Catalog */}
          <div className="pt-3 border-t border-white/10 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#b8b5ad]">
                Admin Openings ({openings.length})
              </span>
            </div>

            {openings.length === 0 ? (
              <p className="text-xs text-[#7c7972] py-4 text-center">
                No admin openings saved yet. Create openings in the Admin Studio to study them
                here.
              </p>
            ) : (
              <div className="space-y-1.5">
                {openings.map((op) => {
                  const selected = activeOpening?.id === op.id;
                  const branchCount = 1 + (op.variants?.length ?? 0);
                  return (
                    <button
                      key={op.id}
                      type="button"
                      onClick={() => setSelectedOpeningId(op.id)}
                      className={`w-full text-left p-2.5 rounded-md border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#33362c] border-[#81b64c]'
                          : 'bg-[#1f1e1b] border-white/8 hover:border-white/20'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#f1efe9] truncate">
                          {op.name}
                        </span>
                        <span className="text-[11px] font-mono text-[#9e9b93] shrink-0 tabular-nums">
                          {op.steps.length} moves
                          {branchCount > 1 ? ` · ${branchCount} lines` : ''}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#9e9b93] font-mono truncate mt-1">
                        {op.steps.map(formatOpeningStepLabel).join('  ·  ')}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
};
