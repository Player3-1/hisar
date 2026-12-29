import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileSearch,
  Repeat,
} from 'lucide-react';
import { reconstructMatchHistory } from '../engine/analysis';
import {
  createInitialBoard,
  getMaterialScore,
  getOpeningMatchDetails,
} from '../engine/rules';
import { RankedRoomDoc } from '../services/rankedMultiplayer';
import {
  BoardTheme,
  OpeningDefinition,
  SavedMatch,
  Side,
} from '../types/game';
import { GameBoard } from './GameBoard';
import { PlayerBar } from './PlayerBar';

interface SpectatorViewProps {
  room: RankedRoomDoc | null;
  boardTheme: BoardTheme;
  openings: OpeningDefinition[];
  flipped: boolean;
  onToggleFlip: () => void;
  onReviewMatch: (match: SavedMatch) => void;
  onBack: () => void;
}

export const SpectatorView: React.FC<SpectatorViewProps> = ({
  room,
  boardTheme,
  openings,
  flipped,
  onToggleFlip,
  onReviewMatch,
  onBack,
}) => {
  const [viewIndex, setViewIndex] = useState<number>(-1);
  const prevLenRef = useRef<number>(-1);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const anchorRef = useRef<{
    roomId: string;
    moveCount: number;
    turn: Side;
    localMs: number;
    baseLightMs: number;
    baseDarkMs: number;
  } | null>(null);

  const history = useMemo(() => {
    if (!room) return [];
    return reconstructMatchHistory(room.moves);
  }, [room]);

  // Keep spectator pinned to live move unless user stepped back
  useEffect(() => {
    if (!room) return;
    const len = history.length;
    if (prevLenRef.current === -1 || viewIndex === prevLenRef.current - 1) {
      setViewIndex(len - 1);
    }
    prevLenRef.current = len;
  }, [room, history.length, viewIndex]);

  // Locally anchor clocks so client/server clock skew never produces jumping timers
  useEffect(() => {
    if (!room) {
      anchorRef.current = null;
      return;
    }
    const prev = anchorRef.current;
    if (
      !prev ||
      prev.roomId !== room.id ||
      prev.moveCount !== room.moves.length ||
      prev.turn !== room.turn
    ) {
      const now = Date.now();
      anchorRef.current = {
        roomId: room.id,
        moveCount: room.moves.length,
        turn: room.turn,
        localMs: now,
        baseLightMs: room.lightTimeMs,
        baseDarkMs: room.darkTimeMs,
      };
      setNowMs(now);
    }
  }, [room]);

  useEffect(() => {
    if (!room || room.status !== 'active') return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [room]);

  if (!room) {
    return (
      <div className="w-full max-w-[560px] bg-[#272522] border border-white/10 rounded-lg p-8 text-center space-y-3">
        <p className="text-sm font-bold text-[#f1efe9]">Connecting to live match...</p>
        <p className="text-xs text-[#9e9b93]">
          Waiting for the room snapshot from the game server.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="px-4 py-2 rounded-md bg-[#312e2a] hover:bg-[#3d3934] text-xs font-semibold text-[#e2dfd7] border border-white/10 cursor-pointer"
        >
          Back to Live Matches
        </button>
      </div>
    );
  }

  const isViewingLive = viewIndex === history.length - 1;
  const displayedRecord = viewIndex >= 0 ? history[viewIndex] : null;
  const displayedBoard = displayedRecord ? displayedRecord.boardAfter : createInitialBoard();
  const displayedLastMove = displayedRecord ? displayedRecord.move : null;
  const displayedHistory = viewIndex >= 0 ? history.slice(0, viewIndex + 1) : [];
  const openingDetails = getOpeningMatchDetails(displayedHistory, openings);

  const anchor = anchorRef.current;
  const elapsedMs =
    room.status === 'active' && anchor ? Math.max(0, nowMs - anchor.localMs) : 0;
  const lightTimeSec =
    room.status === 'active' && anchor
      ? Math.max(0, Math.ceil((anchor.baseLightMs - (room.turn === 'light' ? elapsedMs : 0)) / 1000))
      : Math.max(0, Math.ceil(room.lightTimeMs / 1000));
  const darkTimeSec =
    room.status === 'active' && anchor
      ? Math.max(0, Math.ceil((anchor.baseDarkMs - (room.turn === 'dark' ? elapsedMs : 0)) / 1000))
      : Math.max(0, Math.ceil(room.darkTimeMs / 1000));

  const lightMat = getMaterialScore(displayedBoard, 'light');
  const darkMat = getMaterialScore(displayedBoard, 'dark');
  const capturedByLight = displayedRecord ? displayedRecord.capturedByLight : [];
  const capturedByDark = displayedRecord ? displayedRecord.capturedByDark : [];

  const topSide: Side = flipped ? 'light' : 'dark';
  const bottomSide: Side = flipped ? 'dark' : 'light';

  const getMeta = (side: Side) => ({
    name: side === 'light' ? room.lightName : room.darkName,
    subtitle: `${side === 'light' ? room.lightElo : room.darkElo} Elo${
      (side === 'light' ? room.lightIsBot : room.darkIsBot) ? ' · Bot' : ''
    }`,
    avatarId: side === 'light' ? room.lightAvatarId : room.darkAvatarId,
  });

  const topMeta = getMeta(topSide);
  const bottomMeta = getMeta(bottomSide);

  const handleOpenReview = () => {
    const match: SavedMatch = {
      id: `spectate-${room.id}`,
      ownerKey: 'spectator',
      gameMode: 'ranked',
      playerSide: 'light',
      whiteName: room.lightName,
      blackName: room.darkName,
      whiteElo: room.lightElo,
      blackElo: room.darkElo,
      winner: room.winner === 'light' || room.winner === 'dark' ? room.winner : 'draw',
      reason: room.reason || 'kale_yendi',
      openingName: openingDetails?.opening.name ?? '',
      moves: room.moves,
      createdAt: new Date().toISOString(),
      source: 'local',
    };
    onReviewMatch(match);
  };

  return (
    <div className="w-full max-w-[560px] flex flex-col">
      {/* Spectator Status Header */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 mb-2 rounded-md bg-[#272522] border border-white/10">
        <div className="flex items-center gap-2 min-w-0">
          <Eye className="w-3.5 h-3.5 text-[#81b64c] shrink-0" />
          <span className="text-xs font-bold text-[#f1efe9] truncate">
            {room.status === 'active' ? 'Spectating Live' : 'Match Ended'}
          </span>
          <span className="text-[11px] font-mono text-[#9e9b93] tabular-nums shrink-0">
            · {room.moves.length} {room.moves.length === 1 ? 'ply' : 'plies'}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleFlip}
            title="Flip Board"
            className="p-1.5 rounded bg-[#312e2a] hover:bg-[#3d3934] text-[#e2dfd7] border border-white/10 cursor-pointer"
          >
            <Repeat className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#312e2a] hover:bg-[#3d3934] text-xs font-semibold text-[#e2dfd7] border border-white/10 cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>
        </div>
      </div>

      {/* Opening Banner */}
      {openingDetails && (
        <div className="text-xs font-bold text-[#81b64c] bg-[#81b64c]/10 border border-[#81b64c]/30 rounded-md px-3 py-1.5 mb-2 truncate flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 truncate min-w-0">
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              Opening: <span className="text-[#f1efe9]">{openingDetails.opening.name}</span>
            </span>
          </div>
          <span className="text-[11px] font-normal text-[#9e9b93] shrink-0 tabular-nums">
            {openingDetails.isBook
              ? `Book ${openingDetails.matchedPlies}/${openingDetails.totalPlies}`
              : `Off-book (move ${Math.ceil(openingDetails.matchedPlies / 2)})`}
          </span>
        </div>
      )}

      {/* Ended Banner */}
      {room.status === 'ended' && (
        <div className="mb-2 p-3 rounded-md bg-[#2f3328] border border-[#81b64c]/50 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#f1efe9]">
              {room.winner === 'draw'
                ? 'Match Drawn'
                : `${room.winner === 'light' ? room.lightName : room.darkName} wins`}
            </p>
            {room.message && (
              <p className="text-[11px] text-[#cfccc4] mt-0.5 truncate">{room.message}</p>
            )}
          </div>
          <button
            type="button"
            onClick={handleOpenReview}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#81b64c] hover:bg-[#8ec557] text-[#151811] text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileSearch className="w-3.5 h-3.5" />
            <span>Review Match</span>
          </button>
        </div>
      )}

      <PlayerBar
        name={topMeta.name}
        subtitle={topMeta.subtitle}
        avatarId={topMeta.avatarId}
        capturedPieces={topSide === 'light' ? capturedByLight : capturedByDark}
        materialAdvantage={topSide === 'light' ? lightMat - darkMat : darkMat - lightMat}
        isActiveTurn={room.status === 'active' && room.turn === topSide}
        isThinking={false}
        timeRemainingSec={topSide === 'light' ? lightTimeSec : darkTimeSec}
      />

      <GameBoard
        board={displayedBoard}
        theme={boardTheme}
        flipped={flipped}
        turn={room.turn}
        canInteract={false}
        selected={null}
        legalMovesForSelected={[]}
        lastMove={displayedLastMove}
        hintMove={null}
        onSelectSquare={() => {}}
        onExecuteMove={() => {}}
      />

      <PlayerBar
        name={bottomMeta.name}
        subtitle={bottomMeta.subtitle}
        avatarId={bottomMeta.avatarId}
        capturedPieces={bottomSide === 'light' ? capturedByLight : capturedByDark}
        materialAdvantage={bottomSide === 'light' ? lightMat - darkMat : darkMat - lightMat}
        isActiveTurn={room.status === 'active' && room.turn === bottomSide}
        isThinking={false}
        timeRemainingSec={bottomSide === 'light' ? lightTimeSec : darkTimeSec}
      />

      {/* Replay Stepper */}
      <div className="mt-2 p-2.5 rounded-md bg-[#272522] border border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={history.length === 0 || viewIndex === -1}
            onClick={() => setViewIndex(-1)}
            className="p-2 rounded bg-[#312e2a] hover:bg-[#3d3934] disabled:opacity-35 text-[#d8d5cd] cursor-pointer"
          >
            <ChevronFirst className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={history.length === 0 || viewIndex === -1}
            onClick={() => setViewIndex((i) => Math.max(-1, i - 1))}
            className="p-2 rounded bg-[#312e2a] hover:bg-[#3d3934] disabled:opacity-35 text-[#d8d5cd] cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={history.length === 0 || viewIndex >= history.length - 1}
            onClick={() => setViewIndex((i) => Math.min(history.length - 1, i + 1))}
            className="p-2 rounded bg-[#312e2a] hover:bg-[#3d3934] disabled:opacity-35 text-[#d8d5cd] cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={history.length === 0 || viewIndex >= history.length - 1}
            onClick={() => setViewIndex(history.length - 1)}
            className="p-2 rounded bg-[#312e2a] hover:bg-[#3d3934] disabled:opacity-35 text-[#d8d5cd] cursor-pointer"
          >
            <ChevronLast className="w-4 h-4" />
          </button>
        </div>

        <span className="text-xs font-mono text-[#cfccc4] tabular-nums">
          {viewIndex >= 0 ? `Ply ${viewIndex + 1} / ${history.length}` : 'Start Position'}
        </span>

        {!isViewingLive && history.length > 0 && (
          <button
            type="button"
            onClick={() => setViewIndex(history.length - 1)}
            className="text-xs font-bold text-[#81b64c] hover:underline cursor-pointer whitespace-nowrap"
          >
            Jump to live
          </button>
        )}
      </div>
    </div>
  );
};
