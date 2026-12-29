import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { computeRankedEloDelta, rollRankedOpponent } from '../engine/bot';
import { reconstructMatchHistory } from '../engine/analysis';
import {
  applyMove,
  createInitialBoard,
  getAllLegalMoves,
  getMoveCapturedPieces,
  getMovesForPiece,
} from '../engine/rules';
import { OperationType, db, handleFirestoreError } from '../firebase';
import { withPlayerProofLock } from './proofQueue';
import {
  BotId,
  CompactMove,
  GameEndReason,
  Move,
  PlayerSession,
  RankedOpponent,
  Side,
} from '../types/game';

export type SubmitMoveResult =
  | { ok: true; status: 'applied' }
  | { ok: false; reason: 'stale' | 'illegal' | 'ended' | 'not_turn' | 'missing' };

export const MATCH_CLOCK_MS = 5 * 60 * 1000;
export const AFK_TIMEOUT_MS = 5 * 60 * 1000;
export const QUEUE_STALE_MS = 35 * 1000;
export const QUEUE_HEARTBEAT_MS = 10 * 1000;
export const BOT_FALLBACK_DELAY_MS = 6000;

export interface RankedQueueDoc {
  usernameKey: string;
  username: string;
  elo: number;
  allowBots: boolean;
  joinedAtMs: number;
  heartbeatAtMs: number;
  activeRoomId: string;
}

export interface RankedRoomDoc {
  id: string;
  status: 'active' | 'ended';
  lightKey: string;
  lightName: string;
  lightElo: number;
  lightIsBot: boolean;
  lightAvatarId: BotId | 'human-1' | 'human-2';
  darkKey: string;
  darkName: string;
  darkElo: number;
  darkIsBot: boolean;
  darkAvatarId: BotId | 'human-1' | 'human-2';
  turn: Side;
  moves: CompactMove[];
  lightTimeMs: number;
  darkTimeMs: number;
  turnStartedAtMs: number;
  afkDeadlineAtMs: number;
  winner: '' | Side | 'draw';
  reason: '' | GameEndReason;
  message: string;
  afkKey: string;
  lightDelta: number;
  darkDelta: number;
}

function generateRoomId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `rm_${Date.now().toString(36)}_${rand}`;
}

function clampInt(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.trunc(val)));
}

function sanitizeCompactMove(move: Move): CompactMove {
  const entry: CompactMove = {
    from: { row: clampInt(move.from.row, 0, 6), col: clampInt(move.from.col, 0, 6) },
    to: { row: clampInt(move.to.row, 0, 6), col: clampInt(move.to.col, 0, 6) },
  };
  if (
    move.promotion === 'topcu' ||
    move.promotion === 'kama' ||
    move.promotion === 'cekirge' ||
    move.promotion === 'sqoot' ||
    move.promotion === 'guardian' ||
    move.promotion === 'frog'
  ) {
    entry.promotion = move.promotion;
  }
  return entry;
}

function parseCompactMoves(raw: unknown): CompactMove[] {
  if (!Array.isArray(raw)) return [];
  const out: CompactMove[] = [];
  for (const item of raw.slice(0, 160)) {
    if (!item || typeof item !== 'object') continue;
    const m = item as Record<string, unknown>;
    const from = m.from as Record<string, unknown> | undefined;
    const to = m.to as Record<string, unknown> | undefined;
    if (
      !from ||
      !to ||
      typeof from.row !== 'number' ||
      typeof from.col !== 'number' ||
      typeof to.row !== 'number' ||
      typeof to.col !== 'number'
    ) {
      continue;
    }
    const entry: CompactMove = {
      from: { row: clampInt(from.row, 0, 6), col: clampInt(from.col, 0, 6) },
      to: { row: clampInt(to.row, 0, 6), col: clampInt(to.col, 0, 6) },
    };
    if (
      m.promotion === 'topcu' ||
      m.promotion === 'kama' ||
      m.promotion === 'cekirge' ||
      m.promotion === 'sqoot' ||
      m.promotion === 'guardian' ||
      m.promotion === 'frog'
    ) {
      entry.promotion = m.promotion;
    }
    out.push(entry);
  }
  return out;
}

function mapQueueDoc(id: string, data: Record<string, unknown>): RankedQueueDoc {
  return {
    usernameKey: typeof data.usernameKey === 'string' ? data.usernameKey : id,
    username: typeof data.username === 'string' ? data.username : id,
    elo: typeof data.elo === 'number' ? data.elo : 0,
    allowBots: data.allowBots !== false,
    joinedAtMs: typeof data.joinedAtMs === 'number' ? data.joinedAtMs : 0,
    heartbeatAtMs: typeof data.heartbeatAtMs === 'number' ? data.heartbeatAtMs : 0,
    activeRoomId: typeof data.activeRoomId === 'string' ? data.activeRoomId : '',
  };
}

function mapRoomDoc(id: string, data: Record<string, unknown>): RankedRoomDoc {
  return {
    id,
    status: data.status === 'ended' ? 'ended' : 'active',
    lightKey: typeof data.lightKey === 'string' ? data.lightKey : '',
    lightName: typeof data.lightName === 'string' ? data.lightName : 'White',
    lightElo: typeof data.lightElo === 'number' ? data.lightElo : 0,
    lightIsBot: data.lightIsBot === true,
    lightAvatarId:
      typeof data.lightAvatarId === 'string'
        ? (data.lightAvatarId as BotId | 'human-1' | 'human-2')
        : 'human-1',
    darkKey: typeof data.darkKey === 'string' ? data.darkKey : '',
    darkName: typeof data.darkName === 'string' ? data.darkName : 'Black',
    darkElo: typeof data.darkElo === 'number' ? data.darkElo : 0,
    darkIsBot: data.darkIsBot === true,
    darkAvatarId:
      typeof data.darkAvatarId === 'string'
        ? (data.darkAvatarId as BotId | 'human-1' | 'human-2')
        : 'human-2',
    turn: data.turn === 'dark' ? 'dark' : 'light',
    moves: parseCompactMoves(data.moves),
    lightTimeMs: typeof data.lightTimeMs === 'number' ? data.lightTimeMs : MATCH_CLOCK_MS,
    darkTimeMs: typeof data.darkTimeMs === 'number' ? data.darkTimeMs : MATCH_CLOCK_MS,
    turnStartedAtMs: typeof data.turnStartedAtMs === 'number' ? data.turnStartedAtMs : Date.now(),
    afkDeadlineAtMs:
      typeof data.afkDeadlineAtMs === 'number' ? data.afkDeadlineAtMs : Date.now() + AFK_TIMEOUT_MS,
    winner:
      data.winner === 'light' || data.winner === 'dark' || data.winner === 'draw' ? data.winner : '',
    reason: typeof data.reason === 'string' ? (data.reason as '' | GameEndReason) : '',
    message: typeof data.message === 'string' ? data.message : '',
    afkKey: typeof data.afkKey === 'string' ? data.afkKey : '',
    lightDelta: typeof data.lightDelta === 'number' ? data.lightDelta : 0,
    darkDelta: typeof data.darkDelta === 'number' ? data.darkDelta : 0,
  };
}

export function getPlayerSideInRoom(room: RankedRoomDoc, usernameKey: string): Side | null {
  if (room.lightKey === usernameKey) return 'light';
  if (room.darkKey === usernameKey) return 'dark';
  return null;
}

export function getOpponentFromRoom(room: RankedRoomDoc, yourSide: Side): RankedOpponent {
  const selfElo = yourSide === 'light' ? room.lightElo : room.darkElo;
  if (yourSide === 'light') {
    return {
      usernameKey: room.darkKey,
      name: room.darkName,
      elo: room.darkElo,
      avatarId: room.darkAvatarId,
      deltaFromPlayer: room.darkElo - selfElo,
      isBot: room.darkIsBot,
    };
  }
  return {
    usernameKey: room.lightKey,
    name: room.lightName,
    elo: room.lightElo,
    avatarId: room.lightAvatarId,
    deltaFromPlayer: room.lightElo - selfElo,
    isBot: room.lightIsBot,
  };
}

export function subscribeLobbyStats(
  onUpdate: (stats: { queueCount: number; activeMatchesCount: number }) => void,
  onReady?: (ready: boolean) => void
): () => void {
  let queueCount = 0;
  let activeMatchesCount = 0;
  let queueOk = false;
  let roomsOk = false;

  const emit = () => {
    onUpdate({ queueCount, activeMatchesCount });
    if (onReady) onReady(queueOk || roomsOk);
  };

  const qQuery = query(collection(db, 'rankedQueue'), limit(50));
  const rQuery = query(collection(db, 'rankedRooms'), where('status', '==', 'active'), limit(30));

  const unsubQueue = onSnapshot(
    qQuery,
    (snap) => {
      const now = Date.now();
      queueCount = snap.docs.filter((d) => {
        const entry = mapQueueDoc(d.id, d.data() as Record<string, unknown>);
        return entry.activeRoomId === '' && now - entry.heartbeatAtMs < QUEUE_STALE_MS;
      }).length;
      queueOk = true;
      emit();
    },
    (err) => {
      console.error('rankedQueue listener error:', err);
      queueOk = false;
      emit();
    }
  );

  const unsubRooms = onSnapshot(
    rQuery,
    (snap) => {
      activeMatchesCount = snap.docs.length;
      roomsOk = true;
      emit();
    },
    (err) => {
      console.error('rankedRooms listener error:', err);
      roomsOk = false;
      emit();
    }
  );

  return () => {
    unsubQueue();
    unsubRooms();
  };
}

export function subscribeActiveRankedRooms(
  onRooms: (rooms: RankedRoomDoc[]) => void,
  onError?: (err: Error) => void
): () => void {
  const rQuery = query(collection(db, 'rankedRooms'), where('status', '==', 'active'), limit(30));
  return onSnapshot(
    rQuery,
    (snap) => {
      const rooms = snap.docs
        .map((d) => mapRoomDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.moves.length - a.moves.length || b.turnStartedAtMs - a.turnStartedAtMs);
      onRooms(rooms);
    },
    (err) => {
      console.error('active rankedRooms listener error:', err);
      onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  );
}

export async function findActiveRoomForPlayer(usernameKey: string): Promise<string | null> {
  try {
    const snap = await getDocs(
      query(collection(db, 'rankedRooms'), where('status', '==', 'active'), limit(30))
    );
    for (const d of snap.docs) {
      const data = d.data() as Record<string, unknown>;
      if (data.lightKey === usernameKey || data.darkKey === usernameKey) {
        return d.id;
      }
    }
    return null;
  } catch {
    return null;
  }
}

function buildInitialRoomPayload(params: {
  lightKey: string;
  lightName: string;
  lightElo: number;
  lightIsBot: boolean;
  lightAvatarId: BotId | 'human-1' | 'human-2';
  darkKey: string;
  darkName: string;
  darkElo: number;
  darkIsBot: boolean;
  darkAvatarId: BotId | 'human-1' | 'human-2';
  now: number;
}) {
  return {
    status: 'active',
    lightKey: params.lightKey,
    lightName: params.lightName.slice(0, 40),
    lightElo: clampInt(params.lightElo, 0, 4000),
    lightIsBot: params.lightIsBot,
    lightAvatarId: params.lightAvatarId,
    darkKey: params.darkKey,
    darkName: params.darkName.slice(0, 40),
    darkElo: clampInt(params.darkElo, 0, 4000),
    darkIsBot: params.darkIsBot,
    darkAvatarId: params.darkAvatarId,
    turn: 'light',
    moves: [] as CompactMove[],
    lightTimeMs: MATCH_CLOCK_MS,
    darkTimeMs: MATCH_CLOCK_MS,
    turnStartedAtMs: params.now,
    afkDeadlineAtMs: params.now + AFK_TIMEOUT_MS,
    winner: '',
    reason: '',
    message: '',
    afkKey: '',
    lightDelta: 0,
    darkDelta: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export async function startRankedBotMatch(session: PlayerSession): Promise<string> {
  const selfKey = session.profile.usernameKey;
  const selfName = session.profile.username.slice(0, 24);
  const selfElo = clampInt(session.profile.elo, 0, 4000);
  const botOpp = rollRankedOpponent(selfElo);
  const roomId = generateRoomId();
  const botKey = `bot_${botOpp.avatarId}_${roomId.slice(-6)}`.slice(0, 24);
  const humanSide: Side = Math.random() < 0.5 ? 'light' : 'dark';
  const now = Date.now();

  const proofRef = doc(db, 'playerProofs', selfKey);
  const selfQueueRef = doc(db, 'rankedQueue', selfKey);
  const roomRef = doc(db, 'rankedRooms', roomId);

  try {
    return await withPlayerProofLock(selfKey, () =>
      runTransaction(db, async (tx) => {
        const ownQueueSnap = await tx.get(selfQueueRef);
        if (ownQueueSnap.exists()) {
          const existingRoomId = String(
            (ownQueueSnap.data() as Record<string, unknown>).activeRoomId || ''
          );
          if (existingRoomId) {
            const existingRoomSnap = await tx.get(doc(db, 'rankedRooms', existingRoomId));
            if (
              existingRoomSnap.exists() &&
              (existingRoomSnap.data() as Record<string, unknown>).status === 'active'
            ) {
              return existingRoomId;
            }
          }
        }

        tx.set(proofRef, {
          passHash: session.passHash,
          updatedAt: serverTimestamp(),
        });
        tx.set(
          roomRef,
          buildInitialRoomPayload(
            humanSide === 'light'
              ? {
                  lightKey: selfKey,
                  lightName: selfName,
                  lightElo: selfElo,
                  lightIsBot: false,
                  lightAvatarId: 'human-1',
                  darkKey: botKey,
                  darkName: botOpp.name,
                  darkElo: botOpp.elo,
                  darkIsBot: true,
                  darkAvatarId: botOpp.avatarId,
                  now,
                }
              : {
                  lightKey: botKey,
                  lightName: botOpp.name,
                  lightElo: botOpp.elo,
                  lightIsBot: true,
                  lightAvatarId: botOpp.avatarId,
                  darkKey: selfKey,
                  darkName: selfName,
                  darkElo: selfElo,
                  darkIsBot: false,
                  darkAvatarId: 'human-2',
                  now,
                }
          )
        );
        if (ownQueueSnap.exists()) {
          tx.delete(selfQueueRef);
        }
        return roomId;
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `rankedRooms/${roomId}`);
  }
}

export async function joinRankedQueueAndTryMatch(
  session: PlayerSession,
  opts: { allowBots: boolean; immediateBot: boolean }
): Promise<
  | { type: 'matched'; roomId: string }
  | { type: 'queued'; botFallbackAt: number | null }
> {
  const selfKey = session.profile.usernameKey;
  const selfName = session.profile.username.slice(0, 24);
  const selfElo = clampInt(session.profile.elo, 0, 4000);

  // Reconnect if player already has an active room
  const existingActive = await findActiveRoomForPlayer(selfKey);
  if (existingActive) {
    return { type: 'matched', roomId: existingActive };
  }

  if (opts.immediateBot) {
    const roomId = await startRankedBotMatch(session);
    return { type: 'matched', roomId };
  }

  const now = Date.now();
  let candidates: RankedQueueDoc[] = [];
  try {
    const snap = await getDocs(query(collection(db, 'rankedQueue'), limit(50)));
    candidates = snap.docs
      .map((d) => mapQueueDoc(d.id, d.data() as Record<string, unknown>))
      .filter(
        (q) =>
          q.usernameKey !== selfKey &&
          q.activeRoomId === '' &&
          now - q.heartbeatAtMs < QUEUE_STALE_MS
      )
      .sort((a, b) => a.joinedAtMs - b.joinedAtMs);
  } catch {
    candidates = [];
  }

  // Try atomically pairing with the longest-waiting fresh human opponent
  for (const opp of candidates) {
    const roomId = generateRoomId();
    const proofRef = doc(db, 'playerProofs', selfKey);
    const selfQueueRef = doc(db, 'rankedQueue', selfKey);
    const oppQueueRef = doc(db, 'rankedQueue', opp.usernameKey);
    const roomRef = doc(db, 'rankedRooms', roomId);

    try {
      const matched = await withPlayerProofLock(selfKey, () =>
        runTransaction(db, async (tx) => {
          const oppSnap = await tx.get(oppQueueRef);
          if (!oppSnap.exists()) return null;
          const freshOpp = mapQueueDoc(oppSnap.id, oppSnap.data() as Record<string, unknown>);
          if (
            freshOpp.activeRoomId !== '' ||
            Date.now() - freshOpp.heartbeatAtMs >= QUEUE_STALE_MS
          ) {
            return null;
          }

          const selfIsLight = Math.random() < 0.5;
          const pairNow = Date.now();

          tx.set(proofRef, {
            passHash: session.passHash,
            updatedAt: serverTimestamp(),
          });
          tx.set(
            roomRef,
            buildInitialRoomPayload(
              selfIsLight
                ? {
                    lightKey: selfKey,
                    lightName: selfName,
                    lightElo: selfElo,
                    lightIsBot: false,
                    lightAvatarId: 'human-1',
                    darkKey: freshOpp.usernameKey,
                    darkName: freshOpp.username,
                    darkElo: freshOpp.elo,
                    darkIsBot: false,
                    darkAvatarId: 'human-2',
                    now: pairNow,
                  }
                : {
                    lightKey: freshOpp.usernameKey,
                    lightName: freshOpp.username,
                    lightElo: freshOpp.elo,
                    lightIsBot: false,
                    lightAvatarId: 'human-1',
                    darkKey: selfKey,
                    darkName: selfName,
                    darkElo: selfElo,
                    darkIsBot: false,
                    darkAvatarId: 'human-2',
                    now: pairNow,
                  }
            )
          );
          tx.update(oppQueueRef, {
            activeRoomId: roomId,
            updatedAt: serverTimestamp(),
          });
          tx.set(selfQueueRef, {
            usernameKey: selfKey,
            username: selfName,
            elo: selfElo,
            allowBots: opts.allowBots,
            joinedAtMs: pairNow,
            heartbeatAtMs: pairNow,
            activeRoomId: roomId,
            updatedAt: serverTimestamp(),
          });
          return roomId;
        })
      );

      if (matched) {
        return { type: 'matched', roomId: matched };
      }
    } catch {
      // Contention with another pairing transaction — try next candidate or queue self
    }
  }

  // No opponent ready yet — insert/reset self into the shared Firestore queue
  const queueNow = Date.now();
  try {
    await withPlayerProofLock(selfKey, () => {
      const batch = writeBatch(db);
      batch.set(doc(db, 'playerProofs', selfKey), {
        passHash: session.passHash,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'rankedQueue', selfKey), {
        usernameKey: selfKey,
        username: selfName,
        elo: selfElo,
        allowBots: opts.allowBots,
        joinedAtMs: queueNow,
        heartbeatAtMs: queueNow,
        activeRoomId: '',
        updatedAt: serverTimestamp(),
      });
      return batch.commit();
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `rankedQueue/${selfKey}`);
  }

  return {
    type: 'queued',
    botFallbackAt: opts.allowBots ? queueNow + BOT_FALLBACK_DELAY_MS : null,
  };
}

export async function heartbeatRankedQueue(session: PlayerSession): Promise<void> {
  const selfKey = session.profile.usernameKey;
  const proofRef = doc(db, 'playerProofs', selfKey);
  const queueRef = doc(db, 'rankedQueue', selfKey);
  try {
    await withPlayerProofLock(selfKey, () =>
      runTransaction(db, async (tx) => {
        const snap = await tx.get(queueRef);
        if (!snap.exists()) return;
        const data = snap.data() as Record<string, unknown>;
        if (typeof data.activeRoomId === 'string' && data.activeRoomId !== '') return;
        tx.set(proofRef, {
          passHash: session.passHash,
          updatedAt: serverTimestamp(),
        });
        tx.update(queueRef, {
          heartbeatAtMs: Date.now(),
          updatedAt: serverTimestamp(),
        });
      })
    );
  } catch {
    // Non-fatal heartbeat failure
  }
}

export async function leaveRankedQueue(session: PlayerSession): Promise<void> {
  const selfKey = session.profile.usernameKey;
  try {
    await withPlayerProofLock(selfKey, () => {
      const batch = writeBatch(db);
      batch.set(doc(db, 'playerProofs', selfKey), {
        passHash: session.passHash,
        updatedAt: serverTimestamp(),
      });
      batch.delete(doc(db, 'rankedQueue', selfKey));
      return batch.commit();
    });
  } catch {
    // Non-fatal if doc already deleted
  }
}

export function subscribeOwnQueueDoc(
  usernameKey: string,
  onPaired: (roomId: string) => void
): () => void {
  return onSnapshot(
    doc(db, 'rankedQueue', usernameKey),
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as Record<string, unknown>;
      if (typeof data.activeRoomId === 'string' && data.activeRoomId.length > 0) {
        onPaired(data.activeRoomId);
      }
    },
    (err) => {
      console.error('own queue listener error:', err);
    }
  );
}

export function subscribeRankedRoom(
  roomId: string,
  onRoom: (room: RankedRoomDoc) => void,
  onError?: (err: Error) => void
): () => void {
  return onSnapshot(
    doc(db, 'rankedRooms', roomId),
    (snap) => {
      if (!snap.exists()) return;
      onRoom(mapRoomDoc(snap.id, snap.data() as Record<string, unknown>));
    },
    (err) => {
      console.error('rankedRoom listener error:', err);
      onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  );
}

export async function submitRankedMove(
  session: PlayerSession,
  roomId: string,
  move: Move,
  expectedMoveCount: number,
  isBotTurn = false,
  observedElapsedMs?: number
): Promise<SubmitMoveResult> {
  const selfKey = session.profile.usernameKey;
  const proofRef = doc(db, 'playerProofs', selfKey);
  const roomRef = doc(db, 'rankedRooms', roomId);

  try {
    return await withPlayerProofLock(selfKey, () =>
      runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return { ok: false, reason: 'missing' as const };
        const room = mapRoomDoc(snap.id, snap.data() as Record<string, unknown>);
        if (room.status !== 'active') return { ok: false, reason: 'ended' as const };
        if (room.moves.length !== expectedMoveCount) return { ok: false, reason: 'stale' as const };

        const mySide = getPlayerSideInRoom(room, selfKey);
        if (!mySide) return { ok: false, reason: 'not_turn' as const };

        const moverSide = room.turn;
        if (isBotTurn) {
          const moverIsBot = moverSide === 'light' ? room.lightIsBot : room.darkIsBot;
          if (!moverIsBot) return { ok: false, reason: 'not_turn' as const };
        } else if (moverSide !== mySide) {
          return { ok: false, reason: 'not_turn' as const };
        }

        const history = reconstructMatchHistory(room.moves);
        const board = history.length > 0 ? history[history.length - 1].boardAfter : createInitialBoard();
        const legalMoves = getMovesForPiece(board, move.from, true, history);
        const legalMove = legalMoves.find(
          (m) =>
            m.to.row === move.to.row &&
            m.to.col === move.to.col &&
            (!m.promotion || m.promotion === move.promotion)
        );
        if (!legalMove) return { ok: false, reason: 'illegal' as const };

        const now = Date.now();
        const rawElapsed =
          typeof observedElapsedMs === 'number' && Number.isFinite(observedElapsedMs)
            ? observedElapsedMs
            : now - room.turnStartedAtMs;
        const elapsed = clampInt(rawElapsed, 0, MATCH_CLOCK_MS);
        const nextLightTimeMs =
          moverSide === 'light' ? Math.max(0, room.lightTimeMs - elapsed) : room.lightTimeMs;
        const nextDarkTimeMs =
          moverSide === 'dark' ? Math.max(0, room.darkTimeMs - elapsed) : room.darkTimeMs;

        const nextBoard = applyMove(board, legalMove);
        const capturedPieces = getMoveCapturedPieces(legalMove);
        const nextMoves = [...room.moves, sanitizeCompactMove(legalMove)].slice(0, 160);
        const nextTurn: Side = moverSide === 'light' ? 'dark' : 'light';
        const moverName = moverSide === 'light' ? room.lightName : room.darkName;

        const nextHistory = [
          ...history,
          {
            move: legalMove,
            notation: '',
            boardAfter: nextBoard,
            capturedByLight: [],
            capturedByDark: [],
          },
        ];

        let status: 'active' | 'ended' = 'active';
        let winner: '' | Side | 'draw' = '';
        let reason: '' | GameEndReason = '';
        let message = '';
        let lightDelta = 0;
        let darkDelta = 0;

        if (capturedPieces.some((p) => p.type === 'kale')) {
          status = 'ended';
          winner = moverSide;
          reason = 'kale_yendi';
          message = `${moverName} captured the opponent's Castle!`.slice(0, 160);
          const lightOutcome = moverSide === 'light' ? 'win' : 'loss';
          const darkOutcome = moverSide === 'dark' ? 'win' : 'loss';
          lightDelta = computeRankedEloDelta(room.lightElo, room.darkElo, lightOutcome);
          darkDelta = computeRankedEloDelta(room.darkElo, room.lightElo, darkOutcome);
        } else if (getAllLegalMoves(nextBoard, nextTurn, false, nextHistory).length === 0) {
          status = 'ended';
          winner = 'draw';
          reason = 'berabere';
          message = 'No legal moves remain. Match drawn.';
          lightDelta = computeRankedEloDelta(room.lightElo, room.darkElo, 'draw');
          darkDelta = computeRankedEloDelta(room.darkElo, room.lightElo, 'draw');
        } else if (nextMoves.length >= 160) {
          status = 'ended';
          winner = 'draw';
          reason = 'berabere';
          message = '160-move limit reached. Match drawn.';
          lightDelta = computeRankedEloDelta(room.lightElo, room.darkElo, 'draw');
          darkDelta = computeRankedEloDelta(room.darkElo, room.lightElo, 'draw');
        }

        tx.set(proofRef, {
          passHash: session.passHash,
          updatedAt: serverTimestamp(),
        });
        tx.update(roomRef, {
          status,
          turn: status === 'ended' ? moverSide : nextTurn,
          moves: nextMoves,
          lightTimeMs: clampInt(nextLightTimeMs, 0, MATCH_CLOCK_MS),
          darkTimeMs: clampInt(nextDarkTimeMs, 0, MATCH_CLOCK_MS),
          turnStartedAtMs: now,
          afkDeadlineAtMs: now + AFK_TIMEOUT_MS,
          winner,
          reason,
          message,
          afkKey: '',
          lightDelta,
          darkDelta,
          updatedAt: serverTimestamp(),
        });
        return { ok: true, status: 'applied' as const };
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rankedRooms/${roomId}`);
  }
}

export async function resignRankedRoom(session: PlayerSession, roomId: string): Promise<void> {
  const selfKey = session.profile.usernameKey;
  const proofRef = doc(db, 'playerProofs', selfKey);
  const roomRef = doc(db, 'rankedRooms', roomId);

  try {
    await withPlayerProofLock(selfKey, () =>
      runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return;
        const room = mapRoomDoc(snap.id, snap.data() as Record<string, unknown>);
        if (room.status !== 'active') return;
        const loserSide = getPlayerSideInRoom(room, selfKey);
        if (!loserSide) return;

        const winnerSide: Side = loserSide === 'light' ? 'dark' : 'light';
        const loserName = loserSide === 'light' ? room.lightName : room.darkName;
        const winnerName = winnerSide === 'light' ? room.lightName : room.darkName;
        const lightDelta = computeRankedEloDelta(
          room.lightElo,
          room.darkElo,
          winnerSide === 'light' ? 'win' : 'loss'
        );
        const darkDelta = computeRankedEloDelta(
          room.darkElo,
          room.lightElo,
          winnerSide === 'dark' ? 'win' : 'loss'
        );

        tx.set(proofRef, {
          passHash: session.passHash,
          updatedAt: serverTimestamp(),
        });
        tx.update(roomRef, {
          status: 'ended',
          winner: winnerSide,
          reason: 'pes_etti',
          message: `${loserName} resigned. ${winnerName} wins!`.slice(0, 160),
          afkKey: '',
          lightDelta,
          darkDelta,
          updatedAt: serverTimestamp(),
        });
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rankedRooms/${roomId}`);
  }
}

export async function expireRankedRoomIfNeeded(
  session: PlayerSession,
  roomId: string,
  observedElapsedMs?: number,
  expectedMoveCount?: number
): Promise<void> {
  const selfKey = session.profile.usernameKey;
  const proofRef = doc(db, 'playerProofs', selfKey);
  const roomRef = doc(db, 'rankedRooms', roomId);

  try {
    await withPlayerProofLock(selfKey, () =>
      runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return;
        const room = mapRoomDoc(snap.id, snap.data() as Record<string, unknown>);
        if (room.status !== 'active') return;
        if (!getPlayerSideInRoom(room, selfKey)) return;
        if (typeof expectedMoveCount === 'number' && room.moves.length !== expectedMoveCount) {
          return;
        }

        const now = Date.now();
        const activeSide = room.turn;
        const activeName = activeSide === 'light' ? room.lightName : room.darkName;
        const winnerSide: Side = activeSide === 'light' ? 'dark' : 'light';
        const winnerName = winnerSide === 'light' ? room.lightName : room.darkName;

        const baseMs = activeSide === 'light' ? room.lightTimeMs : room.darkTimeMs;
        const elapsed =
          typeof observedElapsedMs === 'number' && Number.isFinite(observedElapsedMs)
            ? Math.max(0, observedElapsedMs)
            : Math.max(0, now - room.turnStartedAtMs);
        const remainingMs = baseMs - elapsed;

        if (remainingMs > 0) {
          return;
        }

        const reason: GameEndReason = 'sure_doldu';
        const message = `${activeName}'s 5-minute clock ran out. ${winnerName} wins!`.slice(0, 160);
        const afkKey = '';

        const lightDelta = computeRankedEloDelta(
          room.lightElo,
          room.darkElo,
          winnerSide === 'light' ? 'win' : 'loss'
        );
        const darkDelta = computeRankedEloDelta(
          room.darkElo,
          room.lightElo,
          winnerSide === 'dark' ? 'win' : 'loss'
        );

        tx.set(proofRef, {
          passHash: session.passHash,
          updatedAt: serverTimestamp(),
        });
        tx.update(roomRef, {
          status: 'ended',
          lightTimeMs: activeSide === 'light' ? 0 : room.lightTimeMs,
          darkTimeMs: activeSide === 'dark' ? 0 : room.darkTimeMs,
          winner: winnerSide,
          reason,
          message,
          afkKey,
          lightDelta,
          darkDelta,
          updatedAt: serverTimestamp(),
        });
      })
    );
  } catch {
    // Contention or already ended
  }
}
