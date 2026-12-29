import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User, onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import { ArrowRight, BookOpen, Lightbulb, RotateCcw } from 'lucide-react';
import { AdminOpeningModal } from './components/AdminOpeningModal';
import { AuthModal } from './components/AuthModal';
import { CoachBar } from './components/CoachBar';
import { FriendsAndLive } from './components/FriendsAndLive';
import { GameBoard } from './components/GameBoard';
import { GameOverModal } from './components/GameOverModal';
import { MatchReview } from './components/MatchReview';
import { OpeningAcademy } from './components/OpeningAcademy';
import { PlayerBar } from './components/PlayerBar';
import { PromotionModal } from './components/PromotionModal';
import { RankedArena } from './components/RankedArena';
import { RulesModal } from './components/RulesModal';
import { SettingsModal } from './components/SettingsModal';
import { PanelTab, SidePanel } from './components/SidePanel';
import { SpectatorView } from './components/SpectatorView';
import { BOT_PROFILES, chooseBotMove, chooseBotMoveForElo } from './engine/bot';
import { reconstructMatchHistory } from './engine/analysis';
import {
  PUZZLE_DIFFICULTY_META,
  TACTICAL_PUZZLES,
  getPuzzleDifficulty,
} from './engine/puzzles';
import {
  BOARD_THEMES,
  PIECE_VALUES,
  applyMove,
  cloneBoard,
  createInitialBoard,
  findMatchingOpening,
  formatMoveNotation,
  getAllLegalMoves,
  getMaterialScore,
  getMoveCapturedPieces,
  getMovesForPiece,
  getOpeningMatchDetails,
  isKaleThreatened,
} from './engine/rules';
import { CURATED_STARTER_OPENINGS } from './engine/openings';
import {
  ADMIN_EMAIL,
  OperationType,
  auth,
  db,
  handleFirestoreError,
} from './firebase';
import { loadSavedMatches, savePlayedMatch, toCompactMoves } from './services/matchHistory';
import {
  recordRankedResult,
  recordSolvedPuzzle,
} from './services/playerAuth';
import {
  QUEUE_HEARTBEAT_MS,
  RankedRoomDoc,
  expireRankedRoomIfNeeded,
  findActiveRoomForPlayer,
  getOpponentFromRoom,
  getPlayerSideInRoom,
  heartbeatRankedQueue,
  joinRankedQueueAndTryMatch,
  leaveRankedQueue,
  resignRankedRoom,
  startRankedBotMatch,
  subscribeActiveRankedRooms,
  subscribeLobbyStats,
  subscribeOwnQueueDoc,
  subscribeRankedRoom,
  submitRankedMove,
} from './services/rankedMultiplayer';
import {
  getOtherUserFromFriendship,
  sendFriendRequest,
  subscribeFriendships,
} from './services/friends';
import {
  BoardThemeId,
  BotId,
  Coord,
  FriendshipDoc,
  GameEndReason,
  GameMode,
  GameResult,
  Move,
  MoveRecord,
  OpeningDefinition,
  Piece,
  PlayerSession,
  PromotionType,
  RankedOpponent,
  RankedQueueState,
  SavedMatch,
  Side,
  TimeControlSeconds,
  WorkspaceView,
} from './types/game';
import { soundFX } from './utils/sound';

export default function App() {
  // Workspace & Navigation
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>('play');
  const [activeTab, setActiveTab] = useState<PanelTab>('moves');

  // Match Configuration
  const [gameMode, setGameMode] = useState<GameMode>('bot');
  const [selectedBot, setSelectedBot] = useState<BotId>('kalfa');
  const [rankedOpponent, setRankedOpponent] = useState<RankedOpponent | null>(null);
  const [playerSidePref, setPlayerSidePref] = useState<Side | 'random'>('light');
  const [playerSide, setPlayerSide] = useState<Side>('light');
  const [timeControl, setTimeControl] = useState<TimeControlSeconds>(300);
  const [boardThemeId, setBoardThemeId] = useState<BoardThemeId>('classic');
  const [flipped, setFlipped] = useState<boolean>(false);

  // Live Game State
  const [initialBoard] = useState<(Piece | null)[][]>(() => createInitialBoard());
  const [history, setHistory] = useState<MoveRecord[]>([]);
  const [viewIndex, setViewIndex] = useState<number>(-1);
  const [turn, setTurn] = useState<Side>('light');
  const [selected, setSelected] = useState<Coord | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{
    from: Coord;
    to: Coord;
    piece: Piece;
    captured?: Piece;
  } | null>(null);
  const [gameResult, setGameResult] = useState<GameResult | null>(null);
  const [showEndModal, setShowEndModal] = useState<boolean>(false);
  const [isBotThinking, setIsBotThinking] = useState<boolean>(false);

  // Clocks (seconds)
  const [lightTime, setLightTime] = useState<number>(300);
  const [darkTime, setDarkTime] = useState<number>(300);

  // Modals & Toggles
  const [showRulesModal, setShowRulesModal] = useState<boolean>(false);
  const [showAdminModal, setShowAdminModal] = useState<boolean>(false);
  const [showAuthModal, setShowAuthModal] = useState<boolean>(false);
  const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [tutorialEnabled, setTutorialEnabled] = useState<boolean>(true);
  const [hintMove, setHintMove] = useState<Move | null>(null);

  // Player Account Session & Live Ranked WebSocket State
  const [playerSession, setPlayerSession] = useState<PlayerSession | null>(null);
  const playerSessionRef = useRef<PlayerSession | null>(null);
  playerSessionRef.current = playerSession;

  const [rankedMatchId, setRankedMatchId] = useState<string | null>(null);
  const rankedMatchIdRef = useRef<string | null>(null);
  rankedMatchIdRef.current = rankedMatchId;

  const [rankedClockState, setRankedClockState] = useState<{
    lightTimeMs: number;
    darkTimeMs: number;
    turnStartedAt: number;
    activeTurn: Side;
  } | null>(null);
  const [afkDeadlineAt, setAfkDeadlineAt] = useState<number | null>(null);
  const [optimisticMove, setOptimisticMove] = useState<{
    move: Move;
    baseMoveCount: number;
  } | null>(null);
  const [isSubmittingRankedMove, setIsSubmittingRankedMove] = useState<boolean>(false);
  const [socketConnected, setSocketConnected] = useState<boolean>(true);
  const [rankedQueueState, setRankedQueueState] = useState<RankedQueueState>({
    inQueue: false,
    queueCount: 0,
    activeMatchesCount: 0,
    botFallbackAt: null,
  });
  const [rankedNotice, setRankedNotice] = useState<string | null>(null);
  const settledRoomIdsRef = useRef<Set<string>>(new Set());
  const enteredRoomIdRef = useRef<string | null>(null);
  const pairedRoomIdRef = useRef<string | null>(null);
  const botMoveKeyRef = useRef<string | null>(null);
  const expirySentKeyRef = useRef<string | null>(null);
  const rankedMoveBusyRef = useRef<boolean>(false);
  const lastPlayedMoveCountRef = useRef<number>(-1);
  const turnAnchorRef = useRef<{
    roomId: string;
    moveCount: number;
    turn: Side;
    localMs: number;
    baseLightMs: number;
    baseDarkMs: number;
  } | null>(null);
  const optimisticMoveRef = useRef<{ move: Move; baseMoveCount: number } | null>(null);
  optimisticMoveRef.current = optimisticMove;

  // Puzzle Mode State
  const [activePuzzleIndex, setActivePuzzleIndex] = useState<number>(0);
  const [puzzleBoard, setPuzzleBoard] = useState<(Piece | null)[][]>(() =>
    cloneBoard(TACTICAL_PUZZLES[0].board)
  );
  const [puzzleStepIdx, setPuzzleStepIdx] = useState<number>(0);
  const [puzzleSelected, setPuzzleSelected] = useState<Coord | null>(null);
  const [puzzleLastMove, setPuzzleLastMove] = useState<Move | null>(null);
  const [puzzleHintMove, setPuzzleHintMove] = useState<Move | null>(null);
  const [puzzleStatus, setPuzzleStatus] = useState<'playing' | 'wrong' | 'solved'>('playing');
  const [puzzleBusy, setPuzzleBusy] = useState<boolean>(false);
  const [localSolvedPuzzles, setLocalSolvedPuzzles] = useState<string[]>([]);

  // Firebase Admin Auth & Firestore Openings
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [isFirebaseAdmin, setIsFirebaseAdmin] = useState<boolean>(false);
  const [openings, setOpenings] = useState<OpeningDefinition[]>([]);
  const [firestoreFatalError, setFirestoreFatalError] = useState<Error | null>(null);

  // Combine Admin openings (highest precedence) with curated starter openings as fallbacks
  const allRecognitionOpenings = useMemo(() => {
    const adminIds = new Set(openings.map((o) => o.id));
    const fallbackStarters = CURATED_STARTER_OPENINGS.filter((o) => !adminIds.has(o.id));
    return [...openings, ...fallbackStarters];
  }, [openings]);

  // Match Review & Saved Match History
  const [savedMatches, setSavedMatches] = useState<SavedMatch[]>([]);
  const [loadingMatches, setLoadingMatches] = useState<boolean>(false);
  const [activeReviewMatch, setActiveReviewMatch] = useState<SavedMatch | null>(null);

  // Friends & Live Spectating
  const [friendships, setFriendships] = useState<FriendshipDoc[]>([]);
  const [activeRooms, setActiveRooms] = useState<RankedRoomDoc[]>([]);
  const [spectateRoomId, setSpectateRoomId] = useState<string | null>(null);
  const [spectateRoom, setSpectateRoom] = useState<RankedRoomDoc | null>(null);

  const historyRef = useRef<MoveRecord[]>(history);
  historyRef.current = history;
  const viewIndexRef = useRef<number>(viewIndex);
  viewIndexRef.current = viewIndex;
  const gameModeRef = useRef<GameMode>(gameMode);
  gameModeRef.current = gameMode;
  const playerSideRef = useRef<Side>(playerSide);
  playerSideRef.current = playerSide;
  const selectedBotRef = useRef<BotId>(selectedBot);
  selectedBotRef.current = selectedBot;
  const rankedOpponentRef = useRef<RankedOpponent | null>(rankedOpponent);
  rankedOpponentRef.current = rankedOpponent;
  const openingsRef = useRef<OpeningDefinition[]>(allRecognitionOpenings);
  openingsRef.current = allRecognitionOpenings;

  const refreshSavedMatches = useCallback(async () => {
    setLoadingMatches(true);
    try {
      const list = await loadSavedMatches(playerSessionRef.current);
      setSavedMatches(list);
    } finally {
      setLoadingMatches(false);
    }
  }, []);

  useEffect(() => {
    refreshSavedMatches();
  }, [playerSession?.profile.usernameKey, refreshSavedMatches]);

  // Subscribe to signed-in player's friendships
  useEffect(() => {
    const myKey = playerSession?.profile.usernameKey;
    if (!myKey) {
      setFriendships([]);
      return;
    }
    return subscribeFriendships(myKey, (list) => setFriendships(list));
  }, [playerSession?.profile.usernameKey]);

  // Subscribe to live ranked matches when viewing Friends & Live or Ranked Arena
  useEffect(() => {
    if (workspaceView !== 'social' && workspaceView !== 'ranked') return;
    return subscribeActiveRankedRooms((rooms) => setActiveRooms(rooms));
  }, [workspaceView]);

  // Subscribe to the spectated room when in read-only spectator view
  useEffect(() => {
    if (workspaceView !== 'spectate' || !spectateRoomId) {
      setSpectateRoom(null);
      return;
    }
    return subscribeRankedRoom(spectateRoomId, (room) => setSpectateRoom(room));
  }, [workspaceView, spectateRoomId]);

  const friendKeys = useMemo(() => {
    const myKey = playerSession?.profile.usernameKey ?? '';
    const keys = new Set<string>();
    if (!myKey) return keys;
    for (const f of friendships) {
      keys.add(getOtherUserFromFriendship(f, myKey).key);
    }
    return keys;
  }, [friendships, playerSession?.profile.usernameKey]);

  const handleQuickAddFriend = useCallback(
    async (targetUsername: string) => {
      if (!playerSession) return;
      try {
        const res = await sendFriendRequest(playerSession, targetUsername);
        if (res.status === 'sent') {
          setRankedNotice(`Friend request sent to ${res.targetName}.`);
        } else if (res.status === 'accepted') {
          setRankedNotice(`You and ${res.targetName} are now friends!`);
        } else if (res.status === 'already_friends') {
          setRankedNotice(`${res.targetName} is already your friend.`);
        } else {
          setRankedNotice(`Friend request already sent to ${res.targetName}.`);
        }
      } catch (err) {
        setRankedNotice(err instanceof Error ? err.message : 'Could not send friend request.');
      }
    },
    [playerSession]
  );

  const handleWatchRoom = useCallback((roomId: string) => {
    setSpectateRoom(null);
    setSpectateRoomId(roomId);
    setWorkspaceView('spectate');
  }, []);

  const archiveCompletedMatch = useCallback(
    (params: {
      winner: Side | 'draw';
      reason: GameEndReason;
      finalHistory: MoveRecord[];
      modeOverride?: GameMode;
      sideOverride?: Side;
      opponentOverride?: RankedOpponent | null;
    }) => {
      if (params.finalHistory.length === 0) return;

      const mode = params.modeOverride ?? gameModeRef.current;
      const side = params.sideOverride ?? playerSideRef.current;
      const opp = params.opponentOverride ?? rankedOpponentRef.current;
      const sess = playerSessionRef.current;
      const bot = BOT_PROFILES[selectedBotRef.current];

      let whiteName = 'Player 1 (White)';
      let blackName = 'Player 2 (Black)';
      let whiteElo = 0;
      let blackElo = 0;

      if (mode === 'local') {
        whiteName = 'Player 1 (White)';
        blackName = 'Player 2 (Black)';
      } else if (mode === 'ranked') {
        const selfName = sess ? sess.profile.username : 'You';
        const selfElo = sess ? sess.profile.elo : 0;
        const oppName = opp?.name ?? 'Ranked Opponent';
        const oppElo = opp?.elo ?? 0;
        if (side === 'light') {
          whiteName = selfName;
          whiteElo = selfElo;
          blackName = oppName;
          blackElo = oppElo;
        } else {
          whiteName = oppName;
          whiteElo = oppElo;
          blackName = selfName;
          blackElo = selfElo;
        }
      } else {
        const selfName = sess ? sess.profile.username : 'You';
        const selfElo = sess ? sess.profile.elo : 0;
        if (side === 'light') {
          whiteName = selfName;
          whiteElo = selfElo;
          blackName = bot.name;
          blackElo = bot.elo;
        } else {
          whiteName = bot.name;
          whiteElo = bot.elo;
          blackName = selfName;
          blackElo = selfElo;
        }
      }

      const matchedOp = findMatchingOpening(params.finalHistory, openingsRef.current);

      savePlayedMatch({
        session: sess,
        gameMode: mode,
        playerSide: side,
        whiteName,
        blackName,
        whiteElo,
        blackElo,
        winner: params.winner,
        reason: params.reason,
        openingName: matchedOp?.name ?? null,
        history: params.finalHistory,
      })
        .then((saved) => {
          setSavedMatches((prev) => [saved, ...prev.filter((m) => m.id !== saved.id)]);
          setActiveReviewMatch(saved);
        })
        .catch(() => {});
    },
    []
  );

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setIsFirebaseAdmin(false);
        setAuthReady(true);
        return;
      }

      if (user.email === ADMIN_EMAIL && user.emailVerified) {
        setIsFirebaseAdmin(true);
        setAuthReady(true);
        return;
      }

      if (user.emailVerified) {
        const adminPath = `admins/${user.uid}`;
        try {
          const adminSnap = await getDoc(doc(db, 'admins', user.uid));
          setIsFirebaseAdmin(adminSnap.exists());
        } catch (err) {
          try {
            handleFirestoreError(err, OperationType.GET, adminPath);
          } catch (formatted) {
            setFirestoreFatalError(
              formatted instanceof Error ? formatted : new Error(String(formatted))
            );
          }
          setIsFirebaseAdmin(false);
        }
      } else {
        setIsFirebaseAdmin(false);
      }

      setAuthReady(true);
    });

    return () => unsubAuth();
  }, []);

  useEffect(() => {
    const openingsQuery = query(
      collection(db, 'openings'),
      orderBy('createdAt', 'asc'),
      limit(100)
    );

    const unsubOpenings = onSnapshot(
      openingsQuery,
      (snapshot) => {
        const loaded: OpeningDefinition[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          const createdAtStr =
            typeof data.createdAt?.toDate === 'function'
              ? data.createdAt.toDate().toISOString()
              : typeof data.createdAt === 'string'
              ? data.createdAt
              : new Date().toISOString();

          return {
            id: docSnap.id,
            name: typeof data.name === 'string' ? data.name : '',
            steps: Array.isArray(data.steps) ? data.steps : [],
            variants: Array.isArray(data.variants) ? data.variants : undefined,
            createdAt: createdAtStr,
          };
        });
        setOpenings(loaded);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, 'openings');
        } catch (formatted) {
          setFirestoreFatalError(
            formatted instanceof Error ? formatted : new Error(String(formatted))
          );
        }
      }
    );

    return () => unsubOpenings();
  }, []);

  // Real-time Ranked Lobby Counts (shared across all devices & instances via Firestore)
  useEffect(() => {
    if (workspaceView !== 'ranked' && !rankedQueueState.inQueue) return;
    setSocketConnected(true);
    const unsub = subscribeLobbyStats(
      (stats) => {
        setRankedQueueState((prev) => ({
          ...prev,
          queueCount: stats.queueCount,
          activeMatchesCount: stats.activeMatchesCount,
        }));
      },
      (ready) => {
        setSocketConnected(ready);
      }
    );
    return () => unsub();
  }, [workspaceView, rankedQueueState.inQueue]);

  // Auto-reconnect if signed-in player already has an active Ranked match
  useEffect(() => {
    const usernameKey = playerSession?.profile.usernameKey;
    if (!usernameKey || rankedMatchId) return;
    let cancelled = false;
    findActiveRoomForPlayer(usernameKey).then((roomId) => {
      if (cancelled || !roomId || settledRoomIdsRef.current.has(roomId)) return;
      setRankedMatchId(roomId);
      rankedMatchIdRef.current = roomId;
    });
    return () => {
      cancelled = true;
    };
  }, [playerSession?.profile.usernameKey, rankedMatchId]);

  // Ranked Queue Pairing Listener, Heartbeat & 6s Ranked Bot Fallback
  useEffect(() => {
    if (!rankedQueueState.inQueue || !playerSession) return;
    const curSession = playerSession;
    let cancelled = false;

    const handlePaired = (roomId: string) => {
      if (cancelled || settledRoomIdsRef.current.has(roomId)) return;
      if (pairedRoomIdRef.current === roomId) return;
      pairedRoomIdRef.current = roomId;
      setRankedQueueState((prev) => ({ ...prev, inQueue: false, botFallbackAt: null }));
      setRankedNotice(null);
      setRankedMatchId(roomId);
      rankedMatchIdRef.current = roomId;
      leaveRankedQueue(curSession).catch(() => {});
    };

    const unsubQueue = subscribeOwnQueueDoc(curSession.profile.usernameKey, handlePaired);

    const heartbeatTimer = window.setInterval(() => {
      heartbeatRankedQueue(curSession).catch(() => {});
    }, QUEUE_HEARTBEAT_MS);

    let fallbackTimer: number | null = null;
    if (rankedQueueState.botFallbackAt !== null && rankedQueueState.botFallbackAt !== undefined) {
      const waitMs = Math.max(0, rankedQueueState.botFallbackAt - Date.now());
      fallbackTimer = window.setTimeout(async () => {
        if (cancelled) return;
        try {
          const roomId = await startRankedBotMatch(curSession);
          handlePaired(roomId);
        } catch (err) {
          if (!cancelled) {
            setRankedQueueState((prev) => ({ ...prev, inQueue: false, botFallbackAt: null }));
            setRankedNotice(
              err instanceof Error ? err.message : 'Failed to start Ranked Bot match.'
            );
          }
        }
      }, waitMs);
    }

    return () => {
      cancelled = true;
      unsubQueue();
      window.clearInterval(heartbeatTimer);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
    };
  }, [
    rankedQueueState.inQueue,
    rankedQueueState.botFallbackAt,
    playerSession?.profile.usernameKey,
    playerSession?.passHash,
  ]);

  // Real-time Active Ranked Room Synchronization (PvP & Ranked Bots)
  useEffect(() => {
    if (!rankedMatchId || !playerSession) return;
    const curSession = playerSession;
    const activeRoomId = rankedMatchId;
    let botTimer: number | null = null;
    let botRetryTimer: number | null = null;
    let cancelled = false;

    const unsubRoom = subscribeRankedRoom(
      activeRoomId,
      (room) => {
        if (cancelled) return;
        const yourSide = getPlayerSideInRoom(room, curSession.profile.usernameKey);
        if (!yourSide) return;

        const syncedHistory = reconstructMatchHistory(room.moves);
        const opp = getOpponentFromRoom(room, yourSide);
        const isFirstEntry = enteredRoomIdRef.current !== room.id;
        const prevLen = historyRef.current.length;
        const wasViewingLive = viewIndexRef.current === prevLen - 1;
        const now = Date.now();

        // Anchor timers to the local device clock to prevent cross-device clock skew
        const prevAnchor = turnAnchorRef.current;
        const isNewTurn =
          isFirstEntry ||
          !prevAnchor ||
          prevAnchor.roomId !== room.id ||
          prevAnchor.moveCount !== room.moves.length ||
          prevAnchor.turn !== room.turn;

        if (isNewTurn) {
          const activeBaseMs = room.turn === 'light' ? room.lightTimeMs : room.darkTimeMs;
          let initialElapsed = 0;
          if (isFirstEntry) {
            const rawElapsed = Math.max(0, now - room.turnStartedAtMs);
            // Guard against skewed clocks draining a brand-new game immediately
            initialElapsed =
              room.moves.length === 0
                ? Math.min(rawElapsed, 15_000)
                : Math.min(rawElapsed, activeBaseMs);
          }
          turnAnchorRef.current = {
            roomId: room.id,
            moveCount: room.moves.length,
            turn: room.turn,
            localMs: now - initialElapsed,
            baseLightMs: room.lightTimeMs,
            baseDarkMs: room.darkTimeMs,
          };
        }

        const anchor = turnAnchorRef.current!;
        const elapsed = Math.max(0, now - anchor.localMs);
        const curLightMs =
          room.turn === 'light' ? Math.max(0, room.lightTimeMs - elapsed) : room.lightTimeMs;
        const curDarkMs =
          room.turn === 'dark' ? Math.max(0, room.darkTimeMs - elapsed) : room.darkTimeMs;

        if (isFirstEntry) {
          enteredRoomIdRef.current = room.id;
          botMoveKeyRef.current = null;
          expirySentKeyRef.current = null;
          rankedMoveBusyRef.current = false;
          lastPlayedMoveCountRef.current = syncedHistory.length;
          setOptimisticMove(null);
          setIsSubmittingRankedMove(false);
          setGameMode('ranked');
          setWorkspaceView('play');
          setActiveTab('moves');
          setRankedOpponent(opp);
          setPlayerSide(yourSide);
          setFlipped(yourSide === 'dark');
          setTimeControl(300);
          setSelected(null);
          setPendingPromotion(null);
          setHintMove(null);
          setGameResult(null);
          setShowEndModal(false);
          setIsBotThinking(false);
          setRankedNotice(null);
          setRankedQueueState((prev) => ({ ...prev, inQueue: false, botFallbackAt: null }));
        } else {
          // Clear confirmed optimistic move once server history advances past it
          const opt = optimisticMoveRef.current;
          if (opt && syncedHistory.length > opt.baseMoveCount) {
            setOptimisticMove(null);
            setIsSubmittingRankedMove(false);
            rankedMoveBusyRef.current = false;
          }
          if (syncedHistory.length > lastPlayedMoveCountRef.current) {
            const lastRec = syncedHistory[syncedHistory.length - 1];
            if (lastRec.move.promotion) soundFX.playPromote();
            else if (lastRec.move.captured || (lastRec.move.capturedList?.length ?? 0) > 0)
              soundFX.playCapture();
            else soundFX.playMove();
            lastPlayedMoveCountRef.current = syncedHistory.length;
          }
          if (syncedHistory.length > prevLen) {
            setSelected(null);
            setPendingPromotion(null);
            setRankedNotice(null);
          }
        }

        setHistory(syncedHistory);
        if (isFirstEntry || room.status === 'ended' || wasViewingLive) {
          setViewIndex(syncedHistory.length - 1);
        }
        setTurn(room.turn);
        setLightTime(Math.ceil(curLightMs / 1000));
        setDarkTime(Math.ceil(curDarkMs / 1000));
        setRankedClockState({
          lightTimeMs: room.lightTimeMs,
          darkTimeMs: room.darkTimeMs,
          turnStartedAt: anchor.localMs,
          activeTurn: room.turn,
        });
        setAfkDeadlineAt(room.afkDeadlineAtMs);

        if (room.status === 'ended') {
          if (settledRoomIdsRef.current.has(room.id)) return;
          settledRoomIdsRef.current.add(room.id);

          const winner = (room.winner || 'draw') as Side | 'draw';
          const reason = (room.reason || 'berabere') as GameEndReason;
          const message = room.message || 'Match ended.';
          const outcome: 'win' | 'loss' | 'draw' =
            winner === 'draw' ? 'draw' : winner === yourSide ? 'win' : 'loss';
          const eloDelta = yourSide === 'light' ? room.lightDelta : room.darkDelta;
          const selfStartElo = yourSide === 'light' ? room.lightElo : room.darkElo;
          const newElo = Math.max(0, selfStartElo + eloDelta);

          setRankedClockState(null);
          setAfkDeadlineAt(null);
          setOptimisticMove(null);
          setIsSubmittingRankedMove(false);
          rankedMoveBusyRef.current = false;
          setRankedMatchId(null);
          rankedMatchIdRef.current = null;
          enteredRoomIdRef.current = null;
          pairedRoomIdRef.current = null;
          turnAnchorRef.current = null;
          lastPlayedMoveCountRef.current = -1;
          botMoveKeyRef.current = null;
          setSelected(null);
          setPendingPromotion(null);
          setIsBotThinking(false);

          if (outcome === 'win') soundFX.playVictory();
          else soundFX.playDefeat();

          setGameResult({
            winner,
            reason,
            message,
            eloDelta,
            newElo,
          });
          setShowEndModal(true);

          archiveCompletedMatch({
            winner,
            reason,
            finalHistory: syncedHistory,
            modeOverride: 'ranked',
            sideOverride: yourSide,
            opponentOverride: opp,
          });

          if (playerSessionRef.current) {
            recordRankedResult(playerSessionRef.current, outcome, eloDelta)
              .then((updated) => {
                setPlayerSession(updated);
              })
              .catch(() => {});
          }
          return;
        }

        // If this is a Ranked Bot match and it is the bot's turn, commit the bot's move safely with retry
        const turnIsBot = room.turn === 'light' ? room.lightIsBot : room.darkIsBot;
        if (turnIsBot) {
          const moveKey = `${room.id}:${room.moves.length}`;
          if (botMoveKeyRef.current !== moveKey) {
            botMoveKeyRef.current = moveKey;
            setIsBotThinking(true);
            const targetElo = room.turn === 'light' ? room.lightElo : room.darkElo;
            const delayMs =
              targetElo < 650 ? 450 : targetElo < 1150 ? 600 : targetElo < 1600 ? 750 : 900;
            const currentBoard =
              syncedHistory.length > 0
                ? syncedHistory[syncedHistory.length - 1].boardAfter
                : initialBoard;
            const botTurnStartLocalMs = anchor.localMs;

            const attemptBotMove = (attempt: number) => {
              if (cancelled || botMoveKeyRef.current !== moveKey) return;
              const botMove = chooseBotMoveForElo(currentBoard, room.turn, targetElo);
              if (!botMove) {
                setIsBotThinking(false);
                return;
              }
              const botElapsedMs = Math.max(0, Date.now() - botTurnStartLocalMs);
              submitRankedMove(
                curSession,
                room.id,
                botMove,
                room.moves.length,
                true,
                botElapsedMs
              )
                .then((res) => {
                  if (cancelled) return;
                  if (res.ok || res.reason === 'stale' || res.reason === 'ended' || res.reason === 'not_turn') {
                    setIsBotThinking(false);
                    return;
                  }
                  if (attempt < 2) {
                    botRetryTimer = window.setTimeout(() => attemptBotMove(attempt + 1), 500 * (attempt + 1));
                  } else {
                    setIsBotThinking(false);
                    botMoveKeyRef.current = null;
                    setRankedNotice('Opponent move sync delayed. Retrying...');
                  }
                })
                .catch(() => {
                  if (cancelled) return;
                  if (attempt < 2) {
                    botRetryTimer = window.setTimeout(() => attemptBotMove(attempt + 1), 500 * (attempt + 1));
                  } else {
                    setIsBotThinking(false);
                    botMoveKeyRef.current = null;
                    setRankedNotice('Connection issue syncing opponent move. Please check your internet.');
                  }
                });
            };

            botTimer = window.setTimeout(() => attemptBotMove(0), delayMs);
          }
        } else {
          setIsBotThinking(false);
        }
      },
      () => {
        setRankedNotice('Connection issue syncing Ranked match. Retrying...');
      }
    );

    return () => {
      cancelled = true;
      unsubRoom();
      if (botTimer !== null) window.clearTimeout(botTimer);
      if (botRetryTimer !== null) window.clearTimeout(botRetryTimer);
    };
  }, [
    rankedMatchId,
    playerSession?.profile.usernameKey,
    playerSession?.passHash,
    archiveCompletedMatch,
    initialBoard,
  ]);

  if (firestoreFatalError) {
    throw firestoreFatalError;
  }

  const effectiveHistory = useMemo(() => {
    if (
      gameMode !== 'ranked' ||
      !optimisticMove ||
      optimisticMove.baseMoveCount !== history.length
    ) {
      return history;
    }
    const prevRec = history.length > 0 ? history[history.length - 1] : null;
    const baseBoard = prevRec ? prevRec.boardAfter : initialBoard;
    const prevCapturedByLight = prevRec ? prevRec.capturedByLight : [];
    const prevCapturedByDark = prevRec ? prevRec.capturedByDark : [];
    const nextBoard = applyMove(baseBoard, optimisticMove.move);
    const capturedPieces = getMoveCapturedPieces(optimisticMove.move);
    const nextCapturedByLight =
      optimisticMove.move.piece.side === 'light' && capturedPieces.length > 0
        ? [...prevCapturedByLight, ...capturedPieces].sort(
            (a, b) => PIECE_VALUES[b.type] - PIECE_VALUES[a.type]
          )
        : prevCapturedByLight;
    const nextCapturedByDark =
      optimisticMove.move.piece.side === 'dark' && capturedPieces.length > 0
        ? [...prevCapturedByDark, ...capturedPieces].sort(
            (a, b) => PIECE_VALUES[b.type] - PIECE_VALUES[a.type]
          )
        : prevCapturedByDark;

    return [
      ...history,
      {
        move: optimisticMove.move,
        notation: formatMoveNotation(optimisticMove.move),
        boardAfter: nextBoard,
        capturedByLight: nextCapturedByLight,
        capturedByDark: nextCapturedByDark,
      },
    ];
  }, [gameMode, history, initialBoard, optimisticMove]);

  const hasActiveOptimisticMove = effectiveHistory.length > history.length;
  const effectiveViewIndex = hasActiveOptimisticMove ? effectiveHistory.length - 1 : viewIndex;

  const liveRecord =
    effectiveHistory.length > 0 ? effectiveHistory[effectiveHistory.length - 1] : null;
  const liveBoard = liveRecord ? liveRecord.boardAfter : initialBoard;

  const displayedRecord =
    effectiveViewIndex >= 0 && effectiveViewIndex < effectiveHistory.length
      ? effectiveHistory[effectiveViewIndex]
      : null;
  const displayedBoard = displayedRecord ? displayedRecord.boardAfter : initialBoard;
  const displayedLastMove = displayedRecord ? displayedRecord.move : null;

  const isViewingLive = hasActiveOptimisticMove || viewIndex === history.length - 1;
  const isHumanTurn = gameMode === 'local' || turn === playerSide;
  const canInteract =
    workspaceView === 'play' &&
    gameResult === null &&
    isViewingLive &&
    isHumanTurn &&
    !isBotThinking &&
    !isSubmittingRankedMove &&
    !pendingPromotion;

  const legalMovesForSelected = useMemo(() => {
    if (!selected || !canInteract) return [];
    const p = liveBoard[selected.row]?.[selected.col];
    if (!p || p.side !== turn) return [];
    return getMovesForPiece(liveBoard, selected, true, history);
  }, [selected, canInteract, liveBoard, turn, history]);

  const finishMatch = useCallback(
    (
      winner: Side | 'draw',
      reason: GameEndReason,
      message: string,
      finalHistoryOverride?: MoveRecord[]
    ) => {
      setGameResult({ winner, reason, message });
      setShowEndModal(true);
      archiveCompletedMatch({
        winner,
        reason,
        finalHistory: finalHistoryOverride ?? historyRef.current,
      });
    },
    [archiveCompletedMatch]
  );

  const commitMove = useCallback(
    (move: Move) => {
      const prevCapturedByLight = liveRecord ? liveRecord.capturedByLight : [];
      const prevCapturedByDark = liveRecord ? liveRecord.capturedByDark : [];

      const nextBoard = applyMove(liveBoard, move);
      const capturedPieces = getMoveCapturedPieces(move);
      const nextCapturedByLight =
        move.piece.side === 'light' && capturedPieces.length > 0
          ? [...prevCapturedByLight, ...capturedPieces].sort(
              (a, b) => PIECE_VALUES[b.type] - PIECE_VALUES[a.type]
            )
          : prevCapturedByLight;
      const nextCapturedByDark =
        move.piece.side === 'dark' && capturedPieces.length > 0
          ? [...prevCapturedByDark, ...capturedPieces].sort(
              (a, b) => PIECE_VALUES[b.type] - PIECE_VALUES[a.type]
            )
          : prevCapturedByDark;

      const record: MoveRecord = {
        move,
        notation: formatMoveNotation(move),
        boardAfter: nextBoard,
        capturedByLight: nextCapturedByLight,
        capturedByDark: nextCapturedByDark,
      };

      const nextHistory = [...history, record];
      const nextTurn: Side = turn === 'light' ? 'dark' : 'light';

      setHistory(nextHistory);
      setViewIndex(nextHistory.length - 1);
      setSelected(null);
      setPendingPromotion(null);
      setHintMove(null);

      // Immediate Castle capture win
      if (capturedPieces.some((p) => p.type === 'kale')) {
        const winner = move.piece.side;
        const winnerLabel = winner === 'light' ? 'White' : 'Black';
        const isHumanWinner = gameMode === 'local' || winner === playerSide;

        const message =
          gameMode === 'local'
            ? `${winnerLabel} captured the opponent's Castle!`
            : isHumanWinner
            ? "You captured the opponent's Castle!"
            : 'Your Castle was left exposed and captured.';

        if (isHumanWinner) soundFX.playVictory();
        else soundFX.playDefeat();

        finishMatch(winner, 'kale_yendi', message, nextHistory);
        return;
      }

      // Stalemate check
      const nextLegal = getAllLegalMoves(nextBoard, nextTurn, false, nextHistory);
      if (nextLegal.length === 0) {
        finishMatch(
          'draw',
          'berabere',
          'No legal moves remain for the next player. Match drawn.',
          nextHistory
        );
        return;
      }

      if (move.promotion) {
        soundFX.playPromote();
      } else if (capturedPieces.length > 0) {
        soundFX.playCapture();
      } else {
        soundFX.playMove();
      }

      setTurn(nextTurn);
    },
    [finishMatch, gameMode, history, liveBoard, liveRecord, playerSide, turn]
  );

  const sendRankedMove = useCallback(
    (move: Move) => {
      const curSession = playerSessionRef.current;
      if (!curSession || !rankedMatchId || rankedMoveBusyRef.current) {
        return;
      }
      const baseMoveCount = historyRef.current.length;
      const anchor = turnAnchorRef.current;
      const observedElapsedMs =
        anchor && anchor.roomId === rankedMatchId && anchor.moveCount === baseMoveCount
          ? Math.max(0, Date.now() - anchor.localMs)
          : undefined;

      rankedMoveBusyRef.current = true;
      setIsSubmittingRankedMove(true);
      setOptimisticMove({ move, baseMoveCount });
      setSelected(null);
      setPendingPromotion(null);
      setRankedNotice(null);

      // Play feedback immediately so Ranked moves feel snappy and never double-play on confirm
      const capturedPieces = getMoveCapturedPieces(move);
      if (move.promotion) soundFX.playPromote();
      else if (capturedPieces.length > 0) soundFX.playCapture();
      else soundFX.playMove();
      lastPlayedMoveCountRef.current = baseMoveCount + 1;

      submitRankedMove(
        curSession,
        rankedMatchId,
        move,
        baseMoveCount,
        false,
        observedElapsedMs
      )
        .then((res) => {
          if (res.ok) {
            // Keep optimistic piece visible until confirming onSnapshot updates history
            return;
          }
          setOptimisticMove(null);
          setIsSubmittingRankedMove(false);
          rankedMoveBusyRef.current = false;
          if (res.reason === 'illegal') {
            lastPlayedMoveCountRef.current = baseMoveCount;
            setRankedNotice('That move is not legal right now. Board refreshed.');
          }
        })
        .catch(() => {
          setOptimisticMove(null);
          setIsSubmittingRankedMove(false);
          rankedMoveBusyRef.current = false;
          lastPlayedMoveCountRef.current = baseMoveCount;
          setRankedNotice('Could not submit move. Please try again.');
        });
    },
    [rankedMatchId]
  );

  const handleExecuteMove = useCallback(
    (move: Move) => {
      if (!canInteract) return;

      const freshPieceMoves = getMovesForPiece(liveBoard, move.from, true, history);
      const matchingPromos = freshPieceMoves.filter(
        (m) =>
          m.to.row === move.to.row &&
          m.to.col === move.to.col &&
          m.promotion
      );

      if (matchingPromos.length === 1) {
        if (gameMode === 'ranked') {
          sendRankedMove(matchingPromos[0]);
        } else {
          commitMove(matchingPromos[0]);
        }
        return;
      }

      if (matchingPromos.length > 1) {
        setPendingPromotion({
          from: move.from,
          to: move.to,
          piece: move.piece,
          captured: move.captured,
        });
        return;
      }

      if (gameMode === 'ranked') {
        sendRankedMove(move);
      } else {
        commitMove(move);
      }
    },
    [canInteract, commitMove, gameMode, history, liveBoard, sendRankedMove]
  );

  const handlePromotionSelect = (promoType: PromotionType) => {
    if (!pendingPromotion) return;
    const promoMove: Move = {
      from: pendingPromotion.from,
      to: pendingPromotion.to,
      piece: pendingPromotion.piece,
      captured: pendingPromotion.captured,
      promotion: promoType,
    };
    if (gameMode === 'ranked') {
      sendRankedMove(promoMove);
    } else {
      commitMove(promoMove);
    }
  };

  const handleSelectSquare = useCallback(
    (coord: Coord) => {
      if (!canInteract) {
        setSelected(null);
        return;
      }
      const p = liveBoard[coord.row]?.[coord.col];
      if (p && p.side === turn) {
        if (selected && selected.row === coord.row && selected.col === coord.col) {
          setSelected(null);
        } else {
          setSelected(coord);
        }
      } else {
        setSelected(null);
      }
    },
    [canInteract, liveBoard, selected, turn]
  );

  // Casual Bot Turn Effect (Ranked is 100% live human PvP on server)
  useEffect(() => {
    if (workspaceView !== 'play') return;
    if (gameMode !== 'bot') return;
    if (gameResult !== null) return;
    if (turn === playerSide) return;
    if (pendingPromotion !== null) return;

    setIsBotThinking(true);
    const delay = BOT_PROFILES[selectedBot].thinkDelayMs;

    const timer = window.setTimeout(() => {
      const botMove = chooseBotMove(liveBoard, turn, selectedBot, history);
      setIsBotThinking(false);
      if (botMove) {
        commitMove(botMove);
      }
    }, delay);

    return () => {
      window.clearTimeout(timer);
      setIsBotThinking(false);
    };
  }, [
    commitMove,
    gameMode,
    gameResult,
    liveBoard,
    pendingPromotion,
    playerSide,
    selectedBot,
    turn,
    workspaceView,
  ]);

  // Live Ranked 5-Minute Clock Display & Timeout Enforcement (anchored locally to avoid clock skew)
  useEffect(() => {
    if (gameMode !== 'ranked' || rankedClockState === null || gameResult !== null) return;
    const syncClock = () => {
      const now = Date.now();
      const anchor = turnAnchorRef.current;
      const startLocalMs = anchor ? anchor.localMs : rankedClockState.turnStartedAt;
      const elapsed = Math.max(0, now - startLocalMs);
      const curLightMs =
        rankedClockState.activeTurn === 'light'
          ? Math.max(0, rankedClockState.lightTimeMs - elapsed)
          : rankedClockState.lightTimeMs;
      const curDarkMs =
        rankedClockState.activeTurn === 'dark'
          ? Math.max(0, rankedClockState.darkTimeMs - elapsed)
          : rankedClockState.darkTimeMs;
      setLightTime(Math.ceil(curLightMs / 1000));
      setDarkTime(Math.ceil(curDarkMs / 1000));

      const activeMs = rankedClockState.activeTurn === 'light' ? curLightMs : curDarkMs;
      if (activeMs <= 0 && rankedMatchIdRef.current && playerSessionRef.current) {
        const expectedMoveCount = anchor ? anchor.moveCount : historyRef.current.length;
        const expKey = `${rankedMatchIdRef.current}:${expectedMoveCount}:${rankedClockState.activeTurn}`;
        if (expirySentKeyRef.current !== expKey) {
          expirySentKeyRef.current = expKey;
          expireRankedRoomIfNeeded(
            playerSessionRef.current,
            rankedMatchIdRef.current,
            elapsed,
            expectedMoveCount
          ).catch(() => {});
        }
      }
    };
    syncClock();
    const interval = window.setInterval(syncClock, 250);
    return () => window.clearInterval(interval);
  }, [gameMode, gameResult, rankedClockState]);

  // Casual & Local Clock Interval Effect
  useEffect(() => {
    if (workspaceView !== 'play') return;
    if (gameMode === 'ranked') return;
    if (timeControl === 0) return;
    if (gameResult !== null) return;
    if (history.length === 0) return;

    const interval = window.setInterval(() => {
      if (turn === 'light') {
        setLightTime((prev) => {
          if (prev <= 1) {
            if (gameMode !== 'local' && playerSide === 'light') soundFX.playDefeat();
            else soundFX.playVictory();
            finishMatch('dark', 'sure_doldu', "White's clock ran out. Black wins!");
            return 0;
          }
          return prev - 1;
        });
      } else {
        setDarkTime((prev) => {
          if (prev <= 1) {
            if (gameMode !== 'local' && playerSide === 'dark') soundFX.playDefeat();
            else soundFX.playVictory();
            finishMatch('light', 'sure_doldu', "Black's clock ran out. White wins!");
            return 0;
          }
          return prev - 1;
        });
      }
    }, 1000);

    return () => window.clearInterval(interval);
  }, [
    finishMatch,
    gameMode,
    gameResult,
    history.length,
    playerSide,
    timeControl,
    turn,
    workspaceView,
  ]);

  const startNewGame = useCallback(
    (opts: {
      mode: GameMode;
      botId: BotId;
      sidePref: Side | 'random';
      timeSec: TimeControlSeconds;
    }) => {
      const resolvedSide: Side =
        opts.mode === 'local'
          ? 'light'
          : opts.sidePref === 'random'
          ? Math.random() < 0.5
            ? 'light'
            : 'dark'
          : opts.sidePref;

      setWorkspaceView('play');
      setGameMode(opts.mode);
      setSelectedBot(opts.botId);
      setRankedOpponent(null);
      setRankedMatchId(null);
      rankedMatchIdRef.current = null;
      enteredRoomIdRef.current = null;
      pairedRoomIdRef.current = null;
      turnAnchorRef.current = null;
      lastPlayedMoveCountRef.current = -1;
      botMoveKeyRef.current = null;
      expirySentKeyRef.current = null;
      rankedMoveBusyRef.current = false;
      setOptimisticMove(null);
      setIsSubmittingRankedMove(false);
      setRankedClockState(null);
      setAfkDeadlineAt(null);
      setPlayerSidePref(opts.sidePref);
      setPlayerSide(resolvedSide);
      setTimeControl(opts.timeSec);
      setLightTime(opts.timeSec);
      setDarkTime(opts.timeSec);
      setFlipped(opts.mode !== 'local' && resolvedSide === 'dark');
      setHistory([]);
      setViewIndex(-1);
      setTurn('light');
      setSelected(null);
      setPendingPromotion(null);
      setHintMove(null);
      setGameResult(null);
      setShowEndModal(false);
      setIsBotThinking(false);
    },
    []
  );

  const handleJoinRankedQueue = useCallback(
    async (opts?: { allowBots?: boolean; immediateBot?: boolean }) => {
      if (!playerSession) {
        setWorkspaceView('ranked');
        return;
      }
      if (playerSession.profile.banned) {
        setRankedNotice(
          playerSession.profile.banReason || 'Your account is banned from Ranked play.'
        );
        return;
      }
      setRankedNotice(null);
      const allowBots = opts?.allowBots ?? true;
      const immediateBot = opts?.immediateBot ?? false;

      try {
        const res = await joinRankedQueueAndTryMatch(playerSession, {
          allowBots,
          immediateBot,
        });
        if (res.type === 'matched') {
          setRankedQueueState((prev) => ({ ...prev, inQueue: false, botFallbackAt: null }));
          setRankedMatchId(res.roomId);
          rankedMatchIdRef.current = res.roomId;
          if (pairedRoomIdRef.current !== res.roomId) {
            pairedRoomIdRef.current = res.roomId;
            leaveRankedQueue(playerSession).catch(() => {});
          }
        } else {
          setRankedQueueState((prev) => ({
            ...prev,
            inQueue: true,
            botFallbackAt: res.botFallbackAt,
          }));
        }
      } catch (err) {
        setRankedQueueState((prev) => ({ ...prev, inQueue: false, botFallbackAt: null }));
        setRankedNotice(
          err instanceof Error ? err.message : 'Failed to enter Ranked queue. Please try again.'
        );
      }
    },
    [playerSession]
  );

  const handleLeaveRankedQueue = useCallback(() => {
    setRankedQueueState((prev) => ({ ...prev, inQueue: false, botFallbackAt: null }));
    if (playerSessionRef.current) {
      leaveRankedQueue(playerSessionRef.current).catch(() => {});
    }
  }, []);

  const handleRequestHint = useCallback(() => {
    if (!canInteract || gameMode === 'ranked') return;
    const suggested = chooseBotMove(liveBoard, turn, 'usta', history);
    setHintMove(suggested);
    if (suggested) {
      setSelected(suggested.from);
    }
  }, [canInteract, gameMode, history, liveBoard, turn]);

  const selectedPiece = useMemo(() => {
    if (!selected) return null;
    return liveBoard[selected.row]?.[selected.col] ?? null;
  }, [liveBoard, selected]);

  const isKaleInDanger = useMemo(() => {
    if (!tutorialEnabled || gameResult !== null || !isViewingLive) return false;
    const checkSide = gameMode === 'local' ? turn : playerSide;
    return isKaleThreatened(liveBoard, checkSide);
  }, [gameMode, gameResult, isViewingLive, liveBoard, playerSide, tutorialEnabled, turn]);

  const displayedHistory = useMemo(() => {
    if (viewIndex < 0) return [];
    return history.slice(0, viewIndex + 1);
  }, [history, viewIndex]);

  const matchedOpening = useMemo(
    () => findMatchingOpening(displayedHistory, allRecognitionOpenings),
    [displayedHistory, allRecognitionOpenings]
  );

  const matchedOpeningDetails = useMemo(
    () => getOpeningMatchDetails(displayedHistory, allRecognitionOpenings),
    [displayedHistory, allRecognitionOpenings]
  );

  const handleUndo = () => {
    if (gameMode === 'ranked' || gameResult !== null || history.length === 0) return;
    if (gameMode === 'bot') {
      const stepsBack = turn === playerSide && history.length >= 2 ? 2 : 1;
      const targetLen = Math.max(0, history.length - stepsBack);
      const sliced = history.slice(0, targetLen);
      setHistory(sliced);
      setViewIndex(sliced.length - 1);
      setTurn(targetLen % 2 === 0 ? 'light' : 'dark');
    } else {
      const sliced = history.slice(0, -1);
      setHistory(sliced);
      setViewIndex(sliced.length - 1);
      setTurn(sliced.length % 2 === 0 ? 'light' : 'dark');
    }
    setSelected(null);
    setPendingPromotion(null);
  };

  const handleResign = () => {
    if (gameResult !== null) return;
    if (gameMode === 'ranked' && rankedMatchId) {
      if (playerSessionRef.current) {
        resignRankedRoom(playerSessionRef.current, rankedMatchId).catch(() => {
          setRankedNotice('Failed to resign match. Please try again.');
        });
      }
      return;
    }
    const loser: Side = gameMode === 'local' ? turn : playerSide;
    const winner: Side = loser === 'light' ? 'dark' : 'light';
    soundFX.playDefeat();
    finishMatch(
      winner,
      'pes_etti',
      gameMode === 'local'
        ? `${loser === 'light' ? 'White' : 'Black'} resigned. ${
            winner === 'light' ? 'White' : 'Black'
          } wins!`
        : 'You resigned. Your opponent takes the win.'
    );
  };

  const handleToggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      soundFX.enabled = next;
      return next;
    });
  };

  // --- Puzzle Mode Logic ---
  const activePuzzle = TACTICAL_PUZZLES[activePuzzleIndex];

  const loadPuzzle = useCallback((idx: number) => {
    const safeIdx = ((idx % TACTICAL_PUZZLES.length) + TACTICAL_PUZZLES.length) % TACTICAL_PUZZLES.length;
    const pz = TACTICAL_PUZZLES[safeIdx];
    setActivePuzzleIndex(safeIdx);
    setPuzzleBoard(cloneBoard(pz.board));
    setPuzzleStepIdx(0);
    setPuzzleSelected(null);
    setPuzzleLastMove(null);
    setPuzzleHintMove(null);
    setPuzzleStatus('playing');
    setPuzzleBusy(false);
    setFlipped(pz.playerSide === 'dark');
    setWorkspaceView('puzzles');
    setActiveTab('puzzles');
  }, []);

  const puzzleLegalMovesForSelected = useMemo(() => {
    if (workspaceView !== 'puzzles' || !puzzleSelected || puzzleStatus !== 'playing' || puzzleBusy) {
      return [];
    }
    const p = puzzleBoard[puzzleSelected.row]?.[puzzleSelected.col];
    if (!p || p.side !== activePuzzle.playerSide) return [];
    return getMovesForPiece(puzzleBoard, puzzleSelected, true);
  }, [activePuzzle.playerSide, puzzleBoard, puzzleBusy, puzzleSelected, puzzleStatus, workspaceView]);

  const handlePuzzleSelectSquare = useCallback(
    (coord: Coord) => {
      if (puzzleStatus !== 'playing' || puzzleBusy) {
        setPuzzleSelected(null);
        return;
      }
      const p = puzzleBoard[coord.row]?.[coord.col];
      if (p && p.side === activePuzzle.playerSide) {
        if (puzzleSelected && puzzleSelected.row === coord.row && puzzleSelected.col === coord.col) {
          setPuzzleSelected(null);
        } else {
          setPuzzleSelected(coord);
        }
      } else {
        setPuzzleSelected(null);
      }
    },
    [activePuzzle.playerSide, puzzleBoard, puzzleBusy, puzzleSelected, puzzleStatus]
  );

  const handlePuzzleExecuteMove = useCallback(
    (playedMove: Move) => {
      if (puzzleStatus !== 'playing' || puzzleBusy) return;
      const expected = activePuzzle.solution[puzzleStepIdx];
      if (!expected) return;

      // For promotion puzzles, auto-match expected promotion when the target square matches
      let moveToPlay = playedMove;
      if (
        expected.promotion &&
        playedMove.from.row === expected.from.row &&
        playedMove.from.col === expected.from.col &&
        playedMove.to.row === expected.to.row &&
        playedMove.to.col === expected.to.col
      ) {
        moveToPlay = { ...playedMove, promotion: expected.promotion };
      }

      const isMatch =
        moveToPlay.from.row === expected.from.row &&
        moveToPlay.from.col === expected.from.col &&
        moveToPlay.to.row === expected.to.row &&
        moveToPlay.to.col === expected.to.col &&
        (!expected.promotion || moveToPlay.promotion === expected.promotion);

      if (!isMatch) {
        soundFX.playDefeat();
        setPuzzleStatus('wrong');
        setPuzzleSelected(null);
        return;
      }

      const afterPlayerBoard = applyMove(puzzleBoard, moveToPlay);
      setPuzzleBoard(afterPlayerBoard);
      setPuzzleLastMove(moveToPlay);
      setPuzzleSelected(null);
      setPuzzleHintMove(null);

      const isFinalStep = puzzleStepIdx >= activePuzzle.solution.length - 1;
      if (isFinalStep || !expected.reply) {
        soundFX.playVictory();
        setPuzzleStatus('solved');
        setLocalSolvedPuzzles((prev) =>
          prev.includes(activePuzzle.id) ? prev : [...prev, activePuzzle.id]
        );
        if (playerSession) {
          recordSolvedPuzzle(playerSession, activePuzzle.id)
            .then((updated) => setPlayerSession(updated))
            .catch(() => {});
        }
        return;
      }

      if (moveToPlay.promotion) soundFX.playPromote();
      else if (moveToPlay.captured) soundFX.playCapture();
      else soundFX.playMove();

      // Play opponent forced reply after brief delay
      const replySpec = expected.reply;
      setPuzzleBusy(true);
      window.setTimeout(() => {
        const replyMoves = getMovesForPiece(afterPlayerBoard, replySpec.from, true);
        const matchedReply = replyMoves.find(
          (m) =>
            m.to.row === replySpec.to.row &&
            m.to.col === replySpec.to.col &&
            (!replySpec.promotion || m.promotion === replySpec.promotion)
        );
        if (matchedReply) {
          const afterReply = applyMove(afterPlayerBoard, matchedReply);
          setPuzzleBoard(afterReply);
          setPuzzleLastMove(matchedReply);
          if (matchedReply.captured) soundFX.playCapture();
          else soundFX.playMove();
        }
        setPuzzleStepIdx((s) => s + 1);
        setPuzzleBusy(false);
      }, 360);
    },
    [activePuzzle, playerSession, puzzleBoard, puzzleBusy, puzzleStatus, puzzleStepIdx]
  );

  const handlePuzzleHint = () => {
    if (puzzleStatus !== 'playing' || puzzleBusy) return;
    const expected = activePuzzle.solution[puzzleStepIdx];
    if (!expected) return;
    const legal = getMovesForPiece(puzzleBoard, expected.from, true);
    const match = legal.find(
      (m) =>
        m.to.row === expected.to.row &&
        m.to.col === expected.to.col &&
        (!expected.promotion || m.promotion === expected.promotion)
    );
    if (match) {
      setPuzzleHintMove(match);
      setPuzzleSelected(match.from);
    }
  };

  // Compute displayed captured pieces & material balance
  const lightMaterial = getMaterialScore(displayedBoard, 'light');
  const darkMaterial = getMaterialScore(displayedBoard, 'dark');
  const lightAdv = lightMaterial - darkMaterial;
  const darkAdv = darkMaterial - lightMaterial;

  const capturedByLight = displayedRecord ? displayedRecord.capturedByLight : [];
  const capturedByDark = displayedRecord ? displayedRecord.capturedByDark : [];

  const getPlayerProps = (side: Side) => {
    if (gameMode === 'local') {
      return {
        name: side === 'light' ? 'Player 1 (White)' : 'Player 2 (Black)',
        subtitle: side === 'light' ? 'Light Pieces' : 'Dark Pieces',
        avatarId: (side === 'light' ? 'human-1' : 'human-2') as 'human-1' | 'human-2',
        isThinking: false,
      };
    }
    if (side === playerSide) {
      return {
        name: playerSession ? playerSession.profile.username : 'You',
        subtitle: playerSession
          ? `${playerSession.profile.elo} Elo`
          : side === 'light'
          ? 'White'
          : 'Black',
        avatarId: 'human-1' as const,
        isThinking: false,
      };
    }
    if (gameMode === 'ranked' && rankedOpponent) {
      const diffLabel =
        rankedOpponent.deltaFromPlayer >= 0
          ? `+${rankedOpponent.deltaFromPlayer}`
          : `${rankedOpponent.deltaFromPlayer}`;
      return {
        name: rankedOpponent.name,
        subtitle: `${rankedOpponent.elo} Elo (${diffLabel})`,
        avatarId: rankedOpponent.avatarId,
        isThinking: isBotThinking && turn === side,
      };
    }
    const bot = BOT_PROFILES[selectedBot];
    return {
      name: bot.name,
      subtitle: `${bot.elo} Elo`,
      avatarId: bot.id,
      isThinking: isBotThinking && turn === side,
    };
  };

  const topSide: Side = flipped ? 'light' : 'dark';
  const bottomSide: Side = flipped ? 'dark' : 'light';

  const topMeta = getPlayerProps(topSide);
  const bottomMeta = getPlayerProps(bottomSide);

  const canUndo =
    gameMode !== 'ranked' &&
    gameResult === null &&
    !isBotThinking &&
    (gameMode === 'local' ? history.length >= 1 : history.length >= (turn === playerSide ? 2 : 1));

  return (
    <div className="min-h-screen bg-[#1b1a17] text-[#f1efe9] flex flex-col">
      {/* Top Bar (3-Zone Contract) */}
      <header className="border-b border-white/10 bg-[#21201c]">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setWorkspaceView('play');
              setActiveTab('moves');
            }}
            className="text-lg font-extrabold tracking-tight text-[#f1efe9] whitespace-nowrap shrink-0"
          >
            Hisar 7×7
          </a>

          {/* Zone 2: Concise single-line navigation */}
          <nav className="flex items-center gap-3.5 sm:gap-5 text-xs sm:text-sm font-medium text-[#b8b5ad] overflow-x-auto">
            <button
              type="button"
              onClick={() => {
                setWorkspaceView('play');
                setActiveTab('moves');
              }}
              className={`hidden sm:inline-block hover:text-[#f1efe9] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                workspaceView === 'play'
                  ? 'text-[#f1efe9] underline underline-offset-4 decoration-[#81b64c]'
                  : ''
              }`}
            >
              Play
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceView('ranked')}
              className={`hover:text-[#f1efe9] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                workspaceView === 'ranked'
                  ? 'text-[#f1efe9] underline underline-offset-4 decoration-[#81b64c]'
                  : ''
              }`}
            >
              Ranked
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceView('social')}
              className={`hover:text-[#f1efe9] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                workspaceView === 'social' || workspaceView === 'spectate'
                  ? 'text-[#f1efe9] underline underline-offset-4 decoration-[#81b64c]'
                  : ''
              }`}
            >
              Friends
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceView('openings')}
              className={`hover:text-[#f1efe9] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                workspaceView === 'openings'
                  ? 'text-[#f1efe9] underline underline-offset-4 decoration-[#81b64c]'
                  : ''
              }`}
            >
              Openings
            </button>
            <button
              type="button"
              onClick={() => loadPuzzle(activePuzzleIndex)}
              className={`hover:text-[#f1efe9] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                workspaceView === 'puzzles'
                  ? 'text-[#f1efe9] underline underline-offset-4 decoration-[#81b64c]'
                  : ''
              }`}
            >
              Puzzles
            </button>
            <button
              type="button"
              onClick={() => {
                if (history.length > 0 && gameResult === null) {
                  const bot = BOT_PROFILES[selectedBot];
                  const selfName = playerSession ? playerSession.profile.username : 'You';
                  const selfElo = playerSession ? playerSession.profile.elo : 0;
                  const oppName =
                    gameMode === 'ranked' && rankedOpponent
                      ? rankedOpponent.name
                      : gameMode === 'local'
                      ? 'Player 2 (Black)'
                      : bot.name;
                  const oppElo =
                    gameMode === 'ranked' && rankedOpponent
                      ? rankedOpponent.elo
                      : gameMode === 'bot'
                      ? bot.elo
                      : 0;
                  setActiveReviewMatch({
                    id: `live-preview-${history.length}`,
                    ownerKey: playerSession?.profile.usernameKey ?? 'guest',
                    gameMode,
                    playerSide,
                    whiteName:
                      gameMode === 'local'
                        ? 'Player 1 (White)'
                        : playerSide === 'light'
                        ? selfName
                        : oppName,
                    blackName:
                      gameMode === 'local'
                        ? 'Player 2 (Black)'
                        : playerSide === 'dark'
                        ? selfName
                        : oppName,
                    whiteElo: playerSide === 'light' ? selfElo : oppElo,
                    blackElo: playerSide === 'dark' ? selfElo : oppElo,
                    winner: 'draw',
                    reason: 'pes_etti',
                    openingName: matchedOpening?.name ?? '',
                    moves: toCompactMoves(history),
                    createdAt: new Date().toISOString(),
                    source: 'local',
                  });
                } else if (!activeReviewMatch && savedMatches.length > 0) {
                  setActiveReviewMatch(savedMatches[0]);
                }
                refreshSavedMatches();
                setWorkspaceView('review');
              }}
              className={`hover:text-[#f1efe9] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                workspaceView === 'review'
                  ? 'text-[#f1efe9] underline underline-offset-4 decoration-[#81b64c]'
                  : ''
              }`}
            >
              Review
            </button>
            <button
              type="button"
              onClick={() => setShowRulesModal(true)}
              className="hover:text-[#f1efe9] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Rules
            </button>
            <button
              type="button"
              onClick={() => setShowAdminModal(true)}
              className="hover:text-[#f1efe9] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Admin
            </button>
            <button
              type="button"
              onClick={() => setShowSettingsModal(true)}
              className="hover:text-[#f1efe9] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Settings
            </button>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setShowAuthModal(true)}
              className="px-4 py-2 rounded-md bg-[#81b64c] hover:bg-[#8ec557] text-xs font-bold text-[#151811] transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
            >
              {playerSession
                ? `${playerSession.profile.username} · ${playerSession.profile.elo}`
                : 'Sign In'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Arena */}
      <main className="flex-1 max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-4 sm:py-6 flex flex-col lg:flex-row items-center lg:items-start justify-center gap-6">
        {workspaceView === 'openings' ? (
          <OpeningAcademy
            openings={openings}
            boardTheme={BOARD_THEMES[boardThemeId]}
            flipped={flipped}
            onToggleFlip={() => setFlipped((f) => !f)}
            onBackToPlay={() => {
              setWorkspaceView('play');
              setActiveTab('moves');
            }}
          />
        ) : workspaceView === 'social' ? (
          <FriendsAndLive
            playerSession={playerSession}
            friendships={friendships}
            activeRooms={activeRooms}
            onWatchRoom={handleWatchRoom}
            onOpenSignIn={() => setShowAuthModal(true)}
            onBackToPlay={() => {
              setWorkspaceView('play');
              setActiveTab('moves');
            }}
          />
        ) : workspaceView === 'spectate' ? (
          <SpectatorView
            room={spectateRoom}
            boardTheme={BOARD_THEMES[boardThemeId]}
            openings={allRecognitionOpenings}
            flipped={flipped}
            onToggleFlip={() => setFlipped((f) => !f)}
            onReviewMatch={(match) => {
              setActiveReviewMatch(match);
              setWorkspaceView('review');
            }}
            onBack={() => {
              setSpectateRoomId(null);
              setSpectateRoom(null);
              setWorkspaceView('social');
            }}
          />
        ) : workspaceView === 'review' ? (
          <MatchReview
            savedMatches={savedMatches}
            loadingMatches={loadingMatches}
            selectedMatch={activeReviewMatch ?? savedMatches[0] ?? null}
            openings={allRecognitionOpenings}
            boardTheme={BOARD_THEMES[boardThemeId]}
            flipped={flipped}
            onToggleFlip={() => setFlipped((f) => !f)}
            onSelectMatch={(m) => setActiveReviewMatch(m)}
            onRefreshMatches={refreshSavedMatches}
            onBackToPlay={() => {
              setWorkspaceView('play');
              setActiveTab('moves');
            }}
          />
        ) : (
          <>
            {workspaceView === 'play' ? (
          <div className="w-full max-w-[560px] flex flex-col">
            {matchedOpeningDetails ? (
              <div className="text-xs font-bold text-[#81b64c] bg-[#81b64c]/10 border border-[#81b64c]/30 rounded-md px-3 py-1.5 mb-2 truncate flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 truncate min-w-0">
                  <BookOpen className="w-3.5 h-3.5 shrink-0 text-[#81b64c]" />
                  <span className="truncate">
                    Opening:{' '}
                    <span className="text-[#f1efe9]">
                      {matchedOpeningDetails.opening.name}
                    </span>
                  </span>
                  {!matchedOpeningDetails.opening.isBuiltIn && (
                    <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-[#81b64c]/20 text-[#81b64c] shrink-0">
                      Admin
                    </span>
                  )}
                </div>
                <span className="text-[11px] font-normal text-[#9e9b93] shrink-0 tabular-nums">
                  {matchedOpeningDetails.isBook
                    ? `Book ${matchedOpeningDetails.matchedPlies}/${matchedOpeningDetails.totalPlies}`
                    : `Off-book (move ${Math.ceil(matchedOpeningDetails.matchedPlies / 2)})`}
                </span>
              </div>
            ) : history.length > 0 ? (
              <div className="text-xs text-[#9e9b93] bg-[#1f1e1b]/60 border border-white/6 rounded-md px-3 py-1.5 mb-2 truncate flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-[#7c7972] shrink-0" />
                <span>Custom / Off-book position</span>
              </div>
            ) : gameMode === 'ranked' ? (
              <div className="text-xs text-[#81b64c] bg-[#81b64c]/10 border border-[#81b64c]/25 rounded-md px-3 py-1.5 mb-2 truncate flex items-center gap-2">
                <BookOpen className="w-3.5 h-3.5 shrink-0" />
                <span>Ranked Match · Play book moves to identify opening</span>
              </div>
            ) : null}

            <PlayerBar
              name={topMeta.name}
              subtitle={topMeta.subtitle}
              avatarId={topMeta.avatarId}
              capturedPieces={topSide === 'light' ? capturedByLight : capturedByDark}
              materialAdvantage={topSide === 'light' ? lightAdv : darkAdv}
              isActiveTurn={gameResult === null && turn === topSide}
              isThinking={topMeta.isThinking}
              timeRemainingSec={timeControl === 0 ? null : topSide === 'light' ? lightTime : darkTime}
            />

            <GameBoard
              board={displayedBoard}
              theme={BOARD_THEMES[boardThemeId]}
              flipped={flipped}
              turn={turn}
              canInteract={canInteract}
              selected={selected}
              legalMovesForSelected={legalMovesForSelected}
              lastMove={displayedLastMove}
              history={isViewingLive ? effectiveHistory : undefined}
              hintMove={isViewingLive ? hintMove : null}
              onSelectSquare={(coord) => {
                setHintMove(null);
                handleSelectSquare(coord);
              }}
              onExecuteMove={handleExecuteMove}
            />

            <PlayerBar
              name={bottomMeta.name}
              subtitle={bottomMeta.subtitle}
              avatarId={bottomMeta.avatarId}
              capturedPieces={bottomSide === 'light' ? capturedByLight : capturedByDark}
              materialAdvantage={bottomSide === 'light' ? lightAdv : darkAdv}
              isActiveTurn={gameResult === null && turn === bottomSide}
              isThinking={bottomMeta.isThinking}
              timeRemainingSec={
                timeControl === 0 ? null : bottomSide === 'light' ? lightTime : darkTime
              }
            />

            <CoachBar
              selectedPiece={selectedPiece}
              tutorialEnabled={tutorialEnabled}
              isKaleInDanger={isKaleInDanger}
              hintMove={hintMove}
              canHint={canInteract}
              isRanked={gameMode === 'ranked'}
              onToggleTutorial={() => setTutorialEnabled((v) => !v)}
              onRequestHint={handleRequestHint}
            />
          </div>
        ) : workspaceView === 'ranked' ? (
          <RankedArena
            playerSession={playerSession}
            queueState={rankedQueueState}
            socketConnected={socketConnected}
            rankedNotice={rankedNotice}
            onAuthenticated={(nextSession) => {
              setPlayerSession(nextSession);
              setRankedNotice(null);
            }}
            onSignOut={() => {
              handleLeaveRankedQueue();
              setRankedMatchId(null);
              rankedMatchIdRef.current = null;
              enteredRoomIdRef.current = null;
              pairedRoomIdRef.current = null;
              turnAnchorRef.current = null;
              lastPlayedMoveCountRef.current = -1;
              botMoveKeyRef.current = null;
              expirySentKeyRef.current = null;
              rankedMoveBusyRef.current = false;
              setOptimisticMove(null);
              setIsSubmittingRankedMove(false);
              setPlayerSession(null);
            }}
            onJoinQueue={handleJoinRankedQueue}
            onLeaveQueue={handleLeaveRankedQueue}
            onBackToBoard={() => setWorkspaceView('play')}
            friendKeys={friendKeys}
            onQuickAddFriend={handleQuickAddFriend}
          />
        ) : (
          /* Puzzle Board Workspace */
          <div className="w-full max-w-[560px] flex flex-col">
            <div className="flex items-center justify-between gap-3 py-2 px-1">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#9e9b93] tabular-nums">
                  <span>Puzzle #{activePuzzleIndex + 1}</span>
                  <span aria-hidden="true">·</span>
                  <span>Rating {activePuzzle.rating}</span>
                  <span
                    className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border ${
                      PUZZLE_DIFFICULTY_META[getPuzzleDifficulty(activePuzzle)].bgClass
                    } ${PUZZLE_DIFFICULTY_META[getPuzzleDifficulty(activePuzzle)].colorClass}`}
                  >
                    {PUZZLE_DIFFICULTY_META[getPuzzleDifficulty(activePuzzle)].label}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{activePuzzle.theme}</span>
                </div>
                <h1 className="text-base font-bold text-[#f1efe9] truncate mt-0.5">
                  {activePuzzle.title}
                </h1>
              </div>
              <button
                type="button"
                onClick={() => {
                  setWorkspaceView('play');
                  setActiveTab('moves');
                }}
                className="px-3 py-1.5 rounded-md bg-[#312e2a] hover:bg-[#3d3934] text-xs font-semibold text-[#e2dfd7] border border-white/10 cursor-pointer whitespace-nowrap shrink-0"
              >
                Back to Match
              </button>
            </div>

            <GameBoard
              board={puzzleBoard}
              theme={BOARD_THEMES[boardThemeId]}
              flipped={flipped}
              turn={activePuzzle.playerSide}
              canInteract={puzzleStatus === 'playing' && !puzzleBusy}
              selected={puzzleSelected}
              legalMovesForSelected={puzzleLegalMovesForSelected}
              lastMove={puzzleLastMove}
              hintMove={puzzleHintMove}
              onSelectSquare={(coord) => {
                setPuzzleHintMove(null);
                handlePuzzleSelectSquare(coord);
              }}
              onExecuteMove={handlePuzzleExecuteMove}
            />

            <div className="mt-3 p-3.5 rounded-md bg-[#272522] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                {puzzleStatus === 'solved' ? (
                  <>
                    <div className="text-xs font-bold text-[#81b64c]">
                      Puzzle Solved!
                    </div>
                    <p className="text-xs text-[#cfccc4] mt-0.5 leading-snug">
                      Clean tactic — move on to the next challenge.
                    </p>
                  </>
                ) : puzzleStatus === 'wrong' ? (
                  <>
                    <div className="text-xs font-bold text-[#f87171]">
                      Not the winning move
                    </div>
                    <p className="text-xs text-[#cfccc4] mt-0.5 leading-snug">
                      Reset this puzzle or request a hint to see the winning line.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="text-xs font-bold text-[#f1efe9]">
                      {activePuzzle.playerSide === 'light' ? 'White to move' : 'Black to move'}
                      {puzzleBusy ? ' · Opponent replying...' : ''}
                    </div>
                    <p className="text-xs text-[#cfccc4] mt-0.5 leading-snug">
                      {activePuzzle.description}
                    </p>
                  </>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {puzzleStatus === 'playing' && (
                  <button
                    type="button"
                    disabled={puzzleBusy}
                    onClick={handlePuzzleHint}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[5px] bg-[#312e2a] hover:bg-[#3d3934] text-xs font-semibold text-[#e2dfd7] border border-white/10 cursor-pointer whitespace-nowrap"
                  >
                    <Lightbulb className="w-3.5 h-3.5 text-[#81b64c]" />
                    <span>Hint</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => loadPuzzle(activePuzzleIndex)}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[5px] bg-[#312e2a] hover:bg-[#3d3934] text-xs font-semibold text-[#e2dfd7] border border-white/10 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>

                <button
                  type="button"
                  onClick={() => loadPuzzle(activePuzzleIndex + 1)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-[5px] bg-[#81b64c] hover:bg-[#8ec557] text-xs font-bold text-[#151811] cursor-pointer whitespace-nowrap"
                >
                  <span>Next</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Right Column */}
        <SidePanel
          workspaceView={workspaceView}
          activeTab={activeTab}
          onTabChange={(tab) => {
            setActiveTab(tab);
            if (tab === 'puzzles') {
              setWorkspaceView('puzzles');
            } else if (tab === 'moves' || tab === 'setup') {
              setWorkspaceView('play');
            }
          }}
          history={history}
          viewIndex={viewIndex}
          onJumpToMove={(idx) => {
            setSelected(null);
            setViewIndex(idx);
          }}
          gameMode={gameMode}
          selectedBot={selectedBot}
          rankedOpponent={rankedOpponent}
          playerSidePreference={playerSidePref}
          timeControl={timeControl}
          boardTheme={boardThemeId}
          soundEnabled={soundEnabled}
          gameResult={gameResult}
          canUndo={canUndo}
          openingName={matchedOpening?.name ?? null}
          playerSession={playerSession}
          activePuzzleIndex={activePuzzleIndex}
          localSolvedPuzzles={localSolvedPuzzles}
          onSelectPuzzle={loadPuzzle}
          onOpenRankedArena={() => setWorkspaceView('ranked')}
          onStartNewGame={startNewGame}
          onChangeTheme={setBoardThemeId}
          onToggleSound={handleToggleSound}
          onFlipBoard={() => setFlipped((f) => !f)}
          onUndo={handleUndo}
          onResign={handleResign}
        />
          </>
        )}
      </main>

      {/* Modals */}
      {pendingPromotion && (
        <PromotionModal
          side={pendingPromotion.piece.side}
          onSelect={handlePromotionSelect}
          onCancel={() => setPendingPromotion(null)}
        />
      )}

      {showRulesModal && <RulesModal onClose={() => setShowRulesModal(false)} />}

      {showAuthModal && (
        <AuthModal
          session={playerSession}
          onAuthenticated={(nextSession) => {
            setPlayerSession(nextSession);
            setRankedNotice(null);
          }}
          onSignOut={() => {
            handleLeaveRankedQueue();
            setPlayerSession(null);
          }}
          onClose={() => setShowAuthModal(false)}
        />
      )}

      {showAdminModal && (
        <AdminOpeningModal
          firebaseUser={firebaseUser}
          isAdmin={isFirebaseAdmin}
          authReady={authReady}
          openings={openings}
          onOpeningDeleted={(deletedId) =>
            setOpenings((prev) => prev.filter((op) => op.id !== deletedId))
          }
          onClose={() => setShowAdminModal(false)}
        />
      )}

      {showSettingsModal && (
        <SettingsModal
          playerSession={playerSession}
          boardTheme={boardThemeId}
          soundEnabled={soundEnabled}
          tutorialEnabled={tutorialEnabled}
          onChangeTheme={setBoardThemeId}
          onToggleSound={handleToggleSound}
          onToggleTutorial={() => setTutorialEnabled((v) => !v)}
          onOpenAuth={() => setShowAuthModal(true)}
          onSessionUpdated={(updatedSession) => {
            setPlayerSession(updatedSession);
            setRankedNotice(null);
          }}
          onClose={() => setShowSettingsModal(false)}
        />
      )}

      {showEndModal && gameResult && (
        <GameOverModal
          result={gameResult}
          gameMode={gameMode}
          playerSide={playerSide}
          moveCount={history.length}
          openingName={matchedOpening?.name ?? null}
          onPlayAgain={() => {
            if (gameMode === 'ranked') {
              setShowEndModal(false);
              setWorkspaceView('ranked');
              handleJoinRankedQueue();
            } else {
              startNewGame({
                mode: gameMode,
                botId: selectedBot,
                sidePref: playerSidePref,
                timeSec: timeControl,
              });
            }
          }}
          onInspectBoard={() => setShowEndModal(false)}
          onReviewMatch={() => {
            setShowEndModal(false);
            setWorkspaceView('review');
          }}
          onOpenRankedArena={() => {
            setShowEndModal(false);
            setWorkspaceView('ranked');
          }}
        />
      )}
    </div>
  );
}
