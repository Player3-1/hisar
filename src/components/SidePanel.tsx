import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Flag,
  Plus,
  RefreshCw,
  Repeat,
  RotateCcw,
  Swords,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { BOT_PROFILES } from '../engine/bot';
import {
  PUZZLE_DIFFICULTY_META,
  TACTICAL_PUZZLES,
  getPuzzleDifficulty,
} from '../engine/puzzles';
import { BOARD_THEMES } from '../engine/rules';
import { fetchLeaderboard } from '../services/playerAuth';
import {
  BoardThemeId,
  BotId,
  GameMode,
  GameResult,
  MoveRecord,
  PlayerProfile,
  PlayerSession,
  PuzzleDifficulty,
  RankedOpponent,
  Side,
  TimeControlSeconds,
  WorkspaceView,
} from '../types/game';
import { BotAvatar } from './BotAvatar';
import { PieceGuide } from './PieceGuide';

export type PanelTab = 'moves' | 'setup' | 'puzzles' | 'pieces';

interface SidePanelProps {
  workspaceView: WorkspaceView;
  activeTab: PanelTab;
  onTabChange: (tab: PanelTab) => void;
  history: MoveRecord[];
  viewIndex: number;
  onJumpToMove: (index: number) => void;
  gameMode: GameMode;
  selectedBot: BotId;
  rankedOpponent: RankedOpponent | null;
  playerSidePreference: Side | 'random';
  timeControl: TimeControlSeconds;
  boardTheme: BoardThemeId;
  soundEnabled: boolean;
  gameResult: GameResult | null;
  canUndo: boolean;
  openingName?: string | null;
  playerSession: PlayerSession | null;
  activePuzzleIndex: number;
  localSolvedPuzzles: string[];
  onSelectPuzzle: (index: number) => void;
  onOpenRankedArena: () => void;
  onStartNewGame: (opts: {
    mode: GameMode;
    botId: BotId;
    sidePref: Side | 'random';
    timeSec: TimeControlSeconds;
  }) => void;
  onChangeTheme: (id: BoardThemeId) => void;
  onToggleSound: () => void;
  onFlipBoard: () => void;
  onUndo: () => void;
  onResign: () => void;
}

const TIME_OPTIONS: { label: string; value: TimeControlSeconds }[] = [
  { label: 'No Clock', value: 0 },
  { label: '3 min', value: 180 },
  { label: '5 min', value: 300 },
  { label: '10 min', value: 600 },
];

export const SidePanel: React.FC<SidePanelProps> = ({
  workspaceView,
  activeTab,
  onTabChange,
  history,
  viewIndex,
  onJumpToMove,
  gameMode,
  selectedBot,
  rankedOpponent,
  playerSidePreference,
  timeControl,
  boardTheme,
  soundEnabled,
  gameResult,
  canUndo,
  openingName = null,
  playerSession,
  activePuzzleIndex,
  localSolvedPuzzles,
  onSelectPuzzle,
  onOpenRankedArena,
  onStartNewGame,
  onChangeTheme,
  onToggleSound,
  onFlipBoard,
  onUndo,
  onResign,
}) => {
  const [draftMode, setDraftMode] = useState<'bot' | 'local'>(
    gameMode === 'local' ? 'local' : 'bot'
  );
  const [draftBot, setDraftBot] = useState<BotId>(selectedBot);
  const [draftSide, setDraftSide] = useState<Side | 'random'>(playerSidePreference);
  const [draftTime, setDraftTime] = useState<TimeControlSeconds>(timeControl);

  const [leaderboard, setLeaderboard] = useState<PlayerProfile[]>([]);
  const [loadingLeaderboard, setLoadingLeaderboard] = useState<boolean>(false);
  const [puzzleFilter, setPuzzleFilter] = useState<'all' | PuzzleDifficulty>('all');

  const movesContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDraftMode(gameMode === 'local' ? 'local' : 'bot');
    setDraftBot(selectedBot);
    setDraftSide(playerSidePreference);
    setDraftTime(timeControl);
  }, [gameMode, selectedBot, playerSidePreference, timeControl]);

  useEffect(() => {
    if (movesContainerRef.current && viewIndex === history.length - 1) {
      movesContainerRef.current.scrollTop = movesContainerRef.current.scrollHeight;
    }
  }, [history.length, viewIndex]);

  const loadLeaderboard = async () => {
    setLoadingLeaderboard(true);
    try {
      const list = await fetchLeaderboard();
      setLeaderboard(list);
    } catch {
      // Handled silently in side panel if offline
    } finally {
      setLoadingLeaderboard(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'setup') {
      loadLeaderboard();
    }
  }, [activeTab, playerSession?.profile.elo]);

  const movePairs: {
    turnNumber: number;
    light?: MoveRecord;
    lightIdx: number;
    dark?: MoveRecord;
    darkIdx: number;
  }[] = [];
  for (let i = 0; i < history.length; i += 2) {
    movePairs.push({
      turnNumber: Math.floor(i / 2) + 1,
      light: history[i],
      lightIdx: i,
      dark: history[i + 1],
      darkIdx: i + 1,
    });
  }

  const isViewingLive = viewIndex === history.length - 1;
  const solvedSet = new Set([
    ...localSolvedPuzzles,
    ...(playerSession?.profile.solvedPuzzles ?? []),
  ]);

  return (
    <aside className="w-full lg:w-[390px] xl:w-[410px] shrink-0 bg-[#272522] border border-white/10 rounded-lg flex flex-col overflow-hidden lg:h-[min(680px,calc(100vh-110px))]">
      {/* Segmented Navigation Tabs */}
      <div className="grid grid-cols-4 bg-[#1f1e1b] border-b border-white/10 p-1 gap-1 shrink-0">
        <button
          type="button"
          onClick={() => onTabChange('moves')}
          className={`py-2 px-2 rounded-[5px] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'moves'
              ? 'bg-[#312e2a] text-[#f1efe9]'
              : 'text-[#9e9b93] hover:text-[#f1efe9]'
          }`}
        >
          Moves
        </button>
        <button
          type="button"
          onClick={() => onTabChange('setup')}
          className={`py-2 px-2 rounded-[5px] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'setup'
              ? 'bg-[#312e2a] text-[#f1efe9]'
              : 'text-[#9e9b93] hover:text-[#f1efe9]'
          }`}
        >
          Play
        </button>
        <button
          type="button"
          onClick={() => onTabChange('puzzles')}
          className={`py-2 px-2 rounded-[5px] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'puzzles'
              ? 'bg-[#312e2a] text-[#f1efe9]'
              : 'text-[#9e9b93] hover:text-[#f1efe9]'
          }`}
        >
          Puzzles
        </button>
        <button
          type="button"
          onClick={() => onTabChange('pieces')}
          className={`py-2 px-2 rounded-[5px] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'pieces'
              ? 'bg-[#312e2a] text-[#f1efe9]'
              : 'text-[#9e9b93] hover:text-[#f1efe9]'
          }`}
        >
          Pieces
        </button>
      </div>

      {/* Panel Body */}
      <div className="flex-1 overflow-y-auto custom-scroll p-4" ref={movesContainerRef}>
        {activeTab === 'moves' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-[#9e9b93] pb-2 border-b border-white/8">
              <span className="truncate">
                {gameMode === 'ranked' && rankedOpponent
                  ? `Ranked · ${rankedOpponent.name} (${rankedOpponent.elo})`
                  : gameMode === 'bot'
                  ? `${BOT_PROFILES[selectedBot].name} · ${BOT_PROFILES[selectedBot].elo}`
                  : 'Local 2-Player Match'}
              </span>
              <span className="tabular-nums shrink-0">{history.length} moves</span>
            </div>

            {openingName && (
              <div className="text-xs font-semibold text-[#81b64c] pb-2 border-b border-white/8">
                Opening · {openingName}
              </div>
            )}

            {movePairs.length === 0 ? (
              <div className="py-12 text-center">
                <p className="text-sm font-medium text-[#b8b5ad]">No moves played yet</p>
                <p className="text-xs text-[#7c7972] mt-1">
                  Click or drag a piece on the board to start.
                </p>
              </div>
            ) : (
              <div className="space-y-0.5 font-mono text-[13px] tabular-nums">
                {movePairs.map((pair) => (
                  <div
                    key={pair.turnNumber}
                    className="grid grid-cols-[36px_1fr_1fr] items-center rounded-[4px] odd:bg-[#22201d]"
                  >
                    <span className="px-2 py-1.5 text-[#7c7972] text-xs">
                      {pair.turnNumber}.
                    </span>
                    <button
                      type="button"
                      onClick={() => onJumpToMove(pair.lightIdx)}
                      className={`text-left px-2 py-1.5 rounded-[3px] transition-colors cursor-pointer ${
                        viewIndex === pair.lightIdx
                          ? 'bg-[#81b64c]/25 text-[#f1efe9] font-semibold'
                          : 'text-[#d8d5cd] hover:bg-white/6'
                      }`}
                    >
                      {pair.light?.notation}
                    </button>
                    {pair.dark ? (
                      <button
                        type="button"
                        onClick={() => onJumpToMove(pair.darkIdx)}
                        className={`text-left px-2 py-1.5 rounded-[3px] transition-colors cursor-pointer ${
                          viewIndex === pair.darkIdx
                            ? 'bg-[#81b64c]/25 text-[#f1efe9] font-semibold'
                            : 'text-[#d8d5cd] hover:bg-white/6'
                        }`}
                      >
                        {pair.dark.notation}
                      </button>
                    ) : (
                      <span />
                    )}
                  </div>
                ))}
              </div>
            )}

            {!isViewingLive && history.length > 0 && (
              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={() => onJumpToMove(history.length - 1)}
                  className="text-xs font-semibold text-[#81b64c] hover:underline cursor-pointer"
                >
                  Jump to live position
                </button>
              </div>
            )}
          </div>
        )}

        {activeTab === 'setup' && (
          <div className="space-y-5">
            {/* Dedicated Ranked Arena Entry Card */}
            <div className="p-3.5 rounded-md bg-[#1f1e1b] border border-[#81b64c]/35 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#f1efe9]">
                  <Swords className="w-4 h-4 text-[#81b64c]" />
                  <span>Ranked Arena</span>
                </div>
                <span className="text-xs font-mono font-bold text-[#81b64c] tabular-nums">
                  {playerSession ? `${playerSession.profile.elo} Elo` : 'Starts at 0 Elo'}
                </span>
              </div>
              <p className="text-[11px] text-[#9e9b93] leading-snug">
                Enter the dedicated Ranked lobby for username/password Elo play, matchmaking odds,
                and global standings.
              </p>
              <button
                type="button"
                onClick={onOpenRankedArena}
                className="w-full py-2 px-3 rounded-md bg-[#81b64c] hover:bg-[#8ec557] text-[#151811] font-bold text-xs transition-colors cursor-pointer"
              >
                Enter Ranked Arena
              </button>
            </div>

            {/* Casual Mode Switcher */}
            <div>
              <label className="block text-xs font-semibold text-[#b8b5ad] mb-2">
                Casual Practice Mode
              </label>
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#1f1e1b] rounded-md border border-white/8">
                <button
                  type="button"
                  onClick={() => setDraftMode('bot')}
                  className={`py-2 px-2 rounded-[4px] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    draftMode === 'bot'
                      ? 'bg-[#35322d] text-[#f1efe9]'
                      : 'text-[#9e9b93] hover:text-[#f1efe9]'
                  }`}
                >
                  Practice Bots
                </button>
                <button
                  type="button"
                  onClick={() => setDraftMode('local')}
                  className={`py-2 px-2 rounded-[4px] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    draftMode === 'local'
                      ? 'bg-[#35322d] text-[#f1efe9]'
                      : 'text-[#9e9b93] hover:text-[#f1efe9]'
                  }`}
                >
                  Local 2P
                </button>
              </div>
            </div>

            {/* Casual Bot Selection List */}
            {draftMode === 'bot' && (
              <div>
                <label className="block text-xs font-semibold text-[#b8b5ad] mb-2">
                  Choose Bot Opponent
                </label>
                <div className="space-y-2">
                  {(Object.keys(BOT_PROFILES) as BotId[]).map((id) => {
                    const bot = BOT_PROFILES[id];
                    const selected = draftBot === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setDraftBot(id)}
                        className={`w-full text-left p-2.5 rounded-md border transition-colors flex items-start gap-3 cursor-pointer ${
                          selected
                            ? 'bg-[#33362c] border-[#81b64c]'
                            : 'bg-[#1f1e1b] border-white/8 hover:border-white/20'
                        }`}
                      >
                        <BotAvatar id={id} className="w-9 h-9 mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-bold text-[#f1efe9] truncate">
                              {bot.name}
                            </span>
                            <span className="text-xs font-mono text-[#9e9b93] tabular-nums shrink-0">
                              {bot.elo}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#9e9b93] mt-0.5 leading-snug">
                            {bot.description}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Side & Time for Casual / Local */}
            {draftMode === 'bot' && (
              <div>
                <label className="block text-xs font-semibold text-[#b8b5ad] mb-2">
                  Your Side
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: 'light' as const, label: 'White' },
                    { id: 'random' as const, label: 'Random' },
                    { id: 'dark' as const, label: 'Black' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDraftSide(opt.id)}
                      className={`py-2 px-3 rounded-md text-xs font-semibold border transition-colors cursor-pointer ${
                        draftSide === opt.id
                          ? 'bg-[#33362c] border-[#81b64c] text-[#f1efe9]'
                          : 'bg-[#1f1e1b] border-white/8 text-[#9e9b93] hover:text-[#f1efe9]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#b8b5ad] mb-2">
                Time Control
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {TIME_OPTIONS.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() => setDraftTime(t.value)}
                    className={`py-2 px-2 rounded-md text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                      draftTime === t.value
                        ? 'bg-[#33362c] border-[#81b64c] text-[#f1efe9]'
                        : 'bg-[#1f1e1b] border-white/8 text-[#9e9b93] hover:text-[#f1efe9]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                onStartNewGame({
                  mode: draftMode,
                  botId: draftBot,
                  sidePref: draftSide,
                  timeSec: draftTime,
                });
                onTabChange('moves');
              }}
              className="w-full py-2.5 px-4 rounded-md bg-[#35322d] hover:bg-[#423e38] text-[#f1efe9] font-bold text-sm border border-white/10 transition-colors cursor-pointer"
            >
              Start Casual Match
            </button>

            {/* Quick Standings Preview */}
            <div className="pt-3 border-t border-white/10">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-[#cfccc4] flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5 text-[#f59e0b]" />
                  <span>Top Ranked Players</span>
                </span>
                <button
                  type="button"
                  onClick={loadLeaderboard}
                  disabled={loadingLeaderboard}
                  className="text-[11px] text-[#9e9b93] hover:text-[#f1efe9] flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingLeaderboard ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>
              {leaderboard.length === 0 ? (
                <p className="text-xs text-[#7c7972]">
                  {loadingLeaderboard ? 'Loading rankings...' : 'No ranked players yet.'}
                </p>
              ) : (
                <div className="space-y-1 max-h-[120px] overflow-y-auto custom-scroll pr-1">
                  {leaderboard.slice(0, 5).map((p, idx) => (
                    <div
                      key={p.usernameKey}
                      className="px-2.5 py-1.5 rounded bg-[#1f1e1b] border border-white/6 flex items-center justify-between text-xs tabular-nums"
                    >
                      <span className="text-[#f1efe9] truncate">
                        <span className="font-mono text-[#7c7972] mr-2">#{idx + 1}</span>
                        {p.username}
                      </span>
                      <span className="font-mono font-bold text-[#81b64c]">{p.elo}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Board Theme */}
            <div className="pt-3 border-t border-white/10">
              <label className="block text-xs font-semibold text-[#b8b5ad] mb-2">
                Board Theme
              </label>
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
        )}

        {activeTab === 'puzzles' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs pb-2 border-b border-white/8">
              <span className="font-semibold text-[#f1efe9]">Tactical Puzzles</span>
              <span className="font-mono text-[#81b64c] tabular-nums">
                {solvedSet.size} / {TACTICAL_PUZZLES.length} Solved
              </span>
            </div>

            <div className="grid grid-cols-5 gap-1">
              {(['all', 'easy', 'medium', 'hard', 'master'] as const).map((tier) => {
                const active = puzzleFilter === tier;
                const count =
                  tier === 'all'
                    ? TACTICAL_PUZZLES.length
                    : TACTICAL_PUZZLES.filter((p) => getPuzzleDifficulty(p) === tier).length;
                return (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => setPuzzleFilter(tier)}
                    className={`py-1.5 px-1 rounded-[4px] text-[10px] font-semibold border transition-colors cursor-pointer text-center leading-tight ${
                      active
                        ? 'bg-[#33362c] border-[#81b64c] text-[#f1efe9]'
                        : 'bg-[#1f1e1b] border-white/8 text-[#9e9b93] hover:text-[#f1efe9]'
                    }`}
                  >
                    <span className="block capitalize">{tier}</span>
                    <span className="font-mono text-[9px] text-[#7c7972]">{count}</span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-2">
              {TACTICAL_PUZZLES.map((pz, idx) => ({ pz, idx }))
                .filter(({ pz }) => puzzleFilter === 'all' || getPuzzleDifficulty(pz) === puzzleFilter)
                .map(({ pz, idx }) => {
                  const isSelected = workspaceView === 'puzzles' && activePuzzleIndex === idx;
                  const isSolved = solvedSet.has(pz.id);
                  const diff = getPuzzleDifficulty(pz);
                  const diffMeta = PUZZLE_DIFFICULTY_META[diff];
                  return (
                    <button
                      key={pz.id}
                      type="button"
                      onClick={() => onSelectPuzzle(idx)}
                      className={`w-full text-left p-3 rounded-md border transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#33362c] border-[#81b64c]'
                          : 'bg-[#1f1e1b] border-white/8 hover:border-white/20'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-mono text-[#7c7972] shrink-0">
                            #{idx + 1}
                          </span>
                          <span className="text-sm font-bold text-[#f1efe9] truncate">
                            {pz.title}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {isSolved && <CheckCircle2 className="w-4 h-4 text-[#81b64c]" />}
                          <span className="text-xs font-mono font-semibold text-[#9e9b93] tabular-nums">
                            {pz.rating}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-1">
                        <p className="text-[11px] text-[#9e9b93] truncate">{pz.theme}</p>
                        <span
                          className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border shrink-0 ${diffMeta.bgClass} ${diffMeta.colorClass}`}
                        >
                          {diffMeta.label}
                        </span>
                      </div>
                    </button>
                  );
                })}
            </div>
          </div>
        )}

        {activeTab === 'pieces' && <PieceGuide />}
      </div>

      {/* Bottom Replay & Match Controls Footer */}
      <div className="bg-[#1f1e1b] border-t border-white/10 p-3 space-y-2.5 shrink-0">
        {workspaceView === 'play' && (
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              disabled={history.length === 0 || viewIndex === -1}
              onClick={() => onJumpToMove(-1)}
              title="First move"
              className="flex items-center justify-center py-2 rounded-[5px] bg-[#2a2824] hover:bg-[#36332e] disabled:opacity-35 disabled:pointer-events-none text-[#d8d5cd] transition-colors cursor-pointer"
            >
              <ChevronFirst className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={history.length === 0 || viewIndex === -1}
              onClick={() => onJumpToMove(viewIndex - 1)}
              title="Previous move"
              className="flex items-center justify-center py-2 rounded-[5px] bg-[#2a2824] hover:bg-[#36332e] disabled:opacity-35 disabled:pointer-events-none text-[#d8d5cd] transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={history.length === 0 || viewIndex >= history.length - 1}
              onClick={() => onJumpToMove(viewIndex + 1)}
              title="Next move"
              className="flex items-center justify-center py-2 rounded-[5px] bg-[#2a2824] hover:bg-[#36332e] disabled:opacity-35 disabled:pointer-events-none text-[#d8d5cd] transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={history.length === 0 || viewIndex >= history.length - 1}
              onClick={() => onJumpToMove(history.length - 1)}
              title="Latest move"
              className="flex items-center justify-center py-2 rounded-[5px] bg-[#2a2824] hover:bg-[#36332e] disabled:opacity-35 disabled:pointer-events-none text-[#d8d5cd] transition-colors cursor-pointer"
            >
              <ChevronLast className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Action Buttons */}
        <div className="grid grid-cols-5 gap-1.5">
          <button
            type="button"
            disabled={gameMode === 'ranked' && gameResult === null}
            onClick={() => {
              if (gameMode === 'ranked') {
                onOpenRankedArena();
              } else {
                onStartNewGame({
                  mode: gameMode,
                  botId: selectedBot,
                  sidePref: playerSidePreference,
                  timeSec: timeControl,
                });
              }
            }}
            title={
              gameMode === 'ranked' && gameResult === null
                ? 'Finish or resign your live Ranked match first'
                : 'Quick New Game'
            }
            className="flex items-center justify-center gap-1 py-2 px-2 rounded-[5px] bg-[#2a2824] hover:bg-[#36332e] disabled:opacity-35 disabled:pointer-events-none text-xs font-semibold text-[#e2dfd7] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New</span>
          </button>

          <button
            type="button"
            disabled={workspaceView !== 'play' || !canUndo}
            onClick={onUndo}
            title={gameMode === 'ranked' ? 'Undo disabled in Ranked' : 'Undo Move'}
            className="flex items-center justify-center gap-1 py-2 px-2 rounded-[5px] bg-[#2a2824] hover:bg-[#36332e] disabled:opacity-35 disabled:pointer-events-none text-xs font-semibold text-[#e2dfd7] transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Undo</span>
          </button>

          <button
            type="button"
            onClick={onFlipBoard}
            title="Flip Board"
            className="flex items-center justify-center py-2 px-2 rounded-[5px] bg-[#2a2824] hover:bg-[#36332e] text-[#e2dfd7] transition-colors cursor-pointer"
          >
            <Repeat className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleSound}
            title={soundEnabled ? 'Mute Sound' : 'Enable Sound'}
            className="flex items-center justify-center py-2 px-2 rounded-[5px] bg-[#2a2824] hover:bg-[#36332e] text-[#e2dfd7] transition-colors cursor-pointer"
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            disabled={workspaceView !== 'play' || gameResult !== null}
            onClick={onResign}
            title="Resign"
            className="flex items-center justify-center py-2 px-2 rounded-[5px] bg-[#2a2824] hover:bg-[#492826] disabled:opacity-35 disabled:pointer-events-none text-[#e2dfd7] hover:text-[#ffb4ae] transition-colors cursor-pointer"
          >
            <Flag className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
};
