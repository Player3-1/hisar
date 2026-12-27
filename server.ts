import crypto from 'node:crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import {
  chooseBotMoveForElo,
  computeRankedEloDelta,
  rollRankedOpponent,
} from './src/engine/bot';
import {
  PIECE_VALUES,
  applyMove,
  createInitialBoard,
  formatMoveNotation,
  getAllLegalMoves,
  getMoveCapturedPieces,
  getMovesForPiece,
} from './src/engine/rules';
import {
  BotId,
  Coord,
  GameEndReason,
  Move,
  MoveRecord,
  Piece,
  PromotionType,
  Side,
} from './src/types/game';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const MATCH_CLOCK_MS = 5 * 60 * 1000; // 5 minutes per player per match
const AFK_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes inactivity AFK ban
const BOT_FALLBACK_DELAY_MS = 6000; // Auto-match with Ranked Bot if no human joins within 6s
const DATA_DIR = path.resolve(process.cwd(), 'data');
const STATE_FILE = path.join(DATA_DIR, 'ranked-state.json');

interface BanEntry {
  usernameKey: string;
  username: string;
  reason: string;
  bannedAt: string;
}

interface PendingSettlement {
  outcome: 'win' | 'loss' | 'draw';
  eloDelta: number;
}

interface PersistedRankedState {
  bans: Record<string, BanEntry>;
  pendingSettlements: Record<string, PendingSettlement[]>;
}

function loadPersistedState(): PersistedRankedState {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const raw = fs.readFileSync(STATE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedRankedState>;
      return {
        bans: parsed.bans && typeof parsed.bans === 'object' ? parsed.bans : {},
        pendingSettlements:
          parsed.pendingSettlements && typeof parsed.pendingSettlements === 'object'
            ? parsed.pendingSettlements
            : {},
      };
    }
  } catch {
    // Fallback to clean state if file is unreadable
  }
  return { bans: {}, pendingSettlements: {} };
}

const persistedState: PersistedRankedState = loadPersistedState();

function savePersistedState() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(persistedState, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to save ranked state:', err);
  }
}

function isValidUsernameKey(val: unknown): val is string {
  return typeof val === 'string' && /^[a-z0-9_]{3,24}$/.test(val);
}

function isValidCoord(val: unknown): val is Coord {
  if (!val || typeof val !== 'object') return false;
  const c = val as Record<string, unknown>;
  return (
    typeof c.row === 'number' &&
    Number.isInteger(c.row) &&
    c.row >= 0 &&
    c.row <= 6 &&
    typeof c.col === 'number' &&
    Number.isInteger(c.col) &&
    c.col >= 0 &&
    c.col <= 6
  );
}

// Verify Firebase ID token against Google's official public certificates (no IAM needed)
let cachedCerts: Record<string, string> = {};
let certsExpireAt = 0;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (Date.now() < certsExpireAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Failed to fetch Firebase public certificates');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = (await resp.json()) as Record<string, string>;
  certsExpireAt = Date.now() + maxAgeSec * 1000;
  return cachedCerts;
}

async function verifyAdminBearer(authHeader: string | undefined): Promise<boolean> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return false;

  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      aud?: string;
      iss?: string;
      exp?: number;
      email?: string;
      email_verified?: boolean;
    };

    if (header.alg !== 'RS256' || !header.kid) return false;
    const certs = await getFirebasePublicCerts();
    const cert = certs[header.kid];
    if (!cert) return false;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    const validSig = verifier.verify(cert, Buffer.from(parts[2], 'base64url'));
    if (!validSig) return false;

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return false;
    if (payload.aud !== firebaseConfig.projectId) return false;
    if (payload.iss !== `https://securetoken.google.com/${firebaseConfig.projectId}`) {
      return false;
    }
    return payload.email === 'derinizlesin@gmail.com' && payload.email_verified === true;
  } catch {
    return false;
  }
}

interface QueueEntry {
  usernameKey: string;
  username: string;
  elo: number;
  ws: WebSocket;
  joinedAt: number;
  allowBots: boolean;
  botFallbackAt: number | null;
}

interface RoomPlayer {
  usernameKey: string;
  username: string;
  elo: number;
  ws: WebSocket | null;
  isBot?: boolean;
  avatarId?: BotId | 'human-1' | 'human-2';
}

interface RankedRoom {
  matchId: string;
  light: RoomPlayer;
  dark: RoomPlayer;
  board: (Piece | null)[][];
  history: MoveRecord[];
  capturedByLight: Piece[];
  capturedByDark: Piece[];
  turn: Side;
  lightTimeMs: number;
  darkTimeMs: number;
  turnStartedAt: number;
  afkDeadlineAt: number;
  isBotMatch: boolean;
  botSide?: Side;
  botElo?: number;
  botTimer?: ReturnType<typeof setTimeout>;
  status: 'active' | 'ended';
}

const allSockets = new Set<WebSocket>();
const socketUserMap = new Map<WebSocket, string>();
let queue: QueueEntry[] = [];
const activeRooms = new Map<string, RankedRoom>();
const userRoomMap = new Map<string, string>();

function sendJson(ws: WebSocket | null | undefined, payload: unknown) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify(payload));
}

function broadcastQueueStatus() {
  const payload = {
    type: 'ranked:queue_status',
    queueCount: queue.length,
    activeMatchesCount: activeRooms.size,
  };
  for (const client of allSockets) {
    sendJson(client, payload);
  }
}

function buildSyncPayload(room: RankedRoom, side: Side) {
  const opp = side === 'light' ? room.dark : room.light;
  const self = side === 'light' ? room.light : room.dark;
  return {
    type: 'ranked:match_sync',
    matchId: room.matchId,
    yourSide: side,
    opponent: {
      usernameKey: opp.usernameKey,
      name: opp.username,
      elo: opp.elo,
      avatarId: opp.avatarId ?? (side === 'light' ? 'human-2' : 'human-1'),
      deltaFromPlayer: opp.elo - self.elo,
      isBot: Boolean(opp.isBot),
    },
    board: room.board,
    history: room.history,
    turn: room.turn,
    lightTimeMs: room.lightTimeMs,
    darkTimeMs: room.darkTimeMs,
    turnStartedAt: room.turnStartedAt,
    afkDeadlineAt: room.afkDeadlineAt,
  };
}

function finishRoom(
  room: RankedRoom,
  winner: Side | 'draw',
  reason: GameEndReason,
  message: string,
  afkUsernameKey?: string
) {
  if (room.status === 'ended') return;
  room.status = 'ended';
  if (room.botTimer) {
    clearTimeout(room.botTimer);
    room.botTimer = undefined;
  }

  const lightOutcome: 'win' | 'loss' | 'draw' =
    winner === 'draw' ? 'draw' : winner === 'light' ? 'win' : 'loss';
  const darkOutcome: 'win' | 'loss' | 'draw' =
    winner === 'draw' ? 'draw' : winner === 'dark' ? 'win' : 'loss';

  const lightDelta = computeRankedEloDelta(room.light.elo, room.dark.elo, lightOutcome);
  const darkDelta = computeRankedEloDelta(room.dark.elo, room.light.elo, darkOutcome);

  if (afkUsernameKey) {
    const afkPlayer = room.light.usernameKey === afkUsernameKey ? room.light : room.dark;
    if (!afkPlayer.isBot) {
      persistedState.bans[afkUsernameKey] = {
        usernameKey: afkUsernameKey,
        username: afkPlayer.username,
        reason: 'Banned for 5 minutes of AFK inactivity in a Ranked match.',
        bannedAt: new Date().toISOString(),
      };
    }
  }

  // Record pending settlements for human players so disconnected players still receive Elo & bans
  if (!room.light.isBot) {
    persistedState.pendingSettlements[room.light.usernameKey] = [
      ...(persistedState.pendingSettlements[room.light.usernameKey] ?? []),
      { outcome: lightOutcome, eloDelta: lightDelta },
    ];
  }
  if (!room.dark.isBot) {
    persistedState.pendingSettlements[room.dark.usernameKey] = [
      ...(persistedState.pendingSettlements[room.dark.usernameKey] ?? []),
      { outcome: darkOutcome, eloDelta: darkDelta },
    ];
  }
  savePersistedState();

  const sendEnd = (player: RoomPlayer, outcome: 'win' | 'loss' | 'draw', eloDelta: number) => {
    if (player.isBot) return;
    sendJson(player.ws, {
      type: 'ranked:match_ended',
      matchId: room.matchId,
      winner,
      reason,
      message,
      outcome,
      eloDelta,
      newElo: Math.max(0, player.elo + eloDelta),
      banned: afkUsernameKey === player.usernameKey,
      banReason:
        afkUsernameKey === player.usernameKey
          ? persistedState.bans[afkUsernameKey]?.reason ?? ''
          : '',
      history: room.history,
      board: room.board,
    });
  };

  sendEnd(room.light, lightOutcome, lightDelta);
  sendEnd(room.dark, darkOutcome, darkDelta);

  if (!room.light.isBot) userRoomMap.delete(room.light.usernameKey);
  if (!room.dark.isBot) userRoomMap.delete(room.dark.usernameKey);
  activeRooms.delete(room.matchId);
  broadcastQueueStatus();
}

function commitServerMove(room: RankedRoom, senderSide: Side, legalMove: Move) {
  if (room.status !== 'active') return;
  const now = Date.now();
  const elapsed = Math.max(0, now - room.turnStartedAt);
  if (senderSide === 'light') {
    room.lightTimeMs = Math.max(0, room.lightTimeMs - elapsed);
  } else {
    room.darkTimeMs = Math.max(0, room.darkTimeMs - elapsed);
  }

  const nextBoard = applyMove(room.board, legalMove);
  const capturedPieces = getMoveCapturedPieces(legalMove);
  if (capturedPieces.length > 0) {
    if (senderSide === 'light') {
      room.capturedByLight = [...room.capturedByLight, ...capturedPieces].sort(
        (a, b) => PIECE_VALUES[b.type] - PIECE_VALUES[a.type]
      );
    } else {
      room.capturedByDark = [...room.capturedByDark, ...capturedPieces].sort(
        (a, b) => PIECE_VALUES[b.type] - PIECE_VALUES[a.type]
      );
    }
  }

  const record: MoveRecord = {
    move: legalMove,
    notation: formatMoveNotation(legalMove),
    boardAfter: nextBoard,
    capturedByLight: room.capturedByLight,
    capturedByDark: room.capturedByDark,
  };

  room.board = nextBoard;
  room.history = [...room.history, record];
  room.turnStartedAt = now;
  room.afkDeadlineAt = now + AFK_TIMEOUT_MS;

  if (capturedPieces.some((p) => p.type === 'kale')) {
    const winnerName = senderSide === 'light' ? room.light.username : room.dark.username;
    finishRoom(
      room,
      senderSide,
      'kale_yendi',
      `${winnerName} captured the opponent's Castle!`
    );
    return;
  }

  const nextTurn: Side = senderSide === 'light' ? 'dark' : 'light';
  const nextLegal = getAllLegalMoves(nextBoard, nextTurn, false, room.history);
  if (nextLegal.length === 0) {
    finishRoom(room, 'draw', 'berabere', 'No legal moves remain. Match drawn.');
    return;
  }

  room.turn = nextTurn;
  const updatePayload = {
    type: 'ranked:move_applied',
    matchId: room.matchId,
    moveCount: room.history.length,
    record,
    board: room.board,
    turn: room.turn,
    lightTimeMs: room.lightTimeMs,
    darkTimeMs: room.darkTimeMs,
    turnStartedAt: room.turnStartedAt,
    afkDeadlineAt: room.afkDeadlineAt,
  };
  sendJson(room.light.ws, updatePayload);
  sendJson(room.dark.ws, updatePayload);

  if (room.isBotMatch && room.turn === room.botSide) {
    scheduleBotTurn(room);
  }
}

function scheduleBotTurn(room: RankedRoom) {
  if (room.status !== 'active' || !room.isBotMatch || !room.botSide) return;
  if (room.turn !== room.botSide) return;
  if (room.botTimer) {
    clearTimeout(room.botTimer);
  }

  const targetElo = room.botElo ?? 900;
  const delayMs = targetElo < 650 ? 450 : targetElo < 1150 ? 600 : targetElo < 1600 ? 750 : 900;

  room.botTimer = setTimeout(() => {
    room.botTimer = undefined;
    if (room.status !== 'active' || !room.botSide || room.turn !== room.botSide) return;
    const botMove = chooseBotMoveForElo(room.board, room.botSide, targetElo);
    if (!botMove) {
      finishRoom(room, 'draw', 'berabere', 'No legal moves remain. Match drawn.');
      return;
    }
    commitServerMove(room, room.botSide, botMove);
  }, delayMs);
}

function startBotRankedMatch(entry: QueueEntry) {
  const botOpp = rollRankedOpponent(entry.elo);
  const humanSide: Side = Math.random() < 0.5 ? 'light' : 'dark';
  const botSide: Side = humanSide === 'light' ? 'dark' : 'light';
  const matchId = `rm-${crypto.randomUUID()}`;
  const now = Date.now();

  const humanPlayer: RoomPlayer = {
    usernameKey: entry.usernameKey,
    username: entry.username,
    elo: entry.elo,
    ws: entry.ws,
    isBot: false,
    avatarId: 'human-1',
  };

  const botPlayer: RoomPlayer = {
    usernameKey: `bot_${botOpp.avatarId}_${matchId.slice(-6)}`,
    username: botOpp.name,
    elo: botOpp.elo,
    ws: null,
    isBot: true,
    avatarId: botOpp.avatarId,
  };

  const room: RankedRoom = {
    matchId,
    light: humanSide === 'light' ? humanPlayer : botPlayer,
    dark: humanSide === 'dark' ? humanPlayer : botPlayer,
    board: createInitialBoard(),
    history: [],
    capturedByLight: [],
    capturedByDark: [],
    turn: 'light',
    lightTimeMs: MATCH_CLOCK_MS,
    darkTimeMs: MATCH_CLOCK_MS,
    turnStartedAt: now,
    afkDeadlineAt: now + AFK_TIMEOUT_MS,
    isBotMatch: true,
    botSide,
    botElo: botOpp.elo,
    status: 'active',
  };

  activeRooms.set(matchId, room);
  userRoomMap.set(entry.usernameKey, matchId);

  sendJson(entry.ws, buildSyncPayload(room, humanSide));
  if (room.turn === botSide) {
    scheduleBotTurn(room);
  }
  broadcastQueueStatus();
}

function tryPairQueue() {
  while (queue.length >= 2) {
    const p1 = queue.shift()!;
    const p2Idx = queue.findIndex((q) => q.usernameKey !== p1.usernameKey);
    if (p2Idx === -1) {
      queue.unshift(p1);
      break;
    }
    const [p2] = queue.splice(p2Idx, 1);

    // Random side assignment (always random!)
    const lightIsP1 = Math.random() < 0.5;
    const lightEntry = lightIsP1 ? p1 : p2;
    const darkEntry = lightIsP1 ? p2 : p1;
    const now = Date.now();

    const matchId = `rm-${crypto.randomUUID()}`;
    const room: RankedRoom = {
      matchId,
      light: {
        usernameKey: lightEntry.usernameKey,
        username: lightEntry.username,
        elo: lightEntry.elo,
        ws: lightEntry.ws,
        isBot: false,
        avatarId: 'human-1',
      },
      dark: {
        usernameKey: darkEntry.usernameKey,
        username: darkEntry.username,
        elo: darkEntry.elo,
        ws: darkEntry.ws,
        isBot: false,
        avatarId: 'human-2',
      },
      board: createInitialBoard(),
      history: [],
      capturedByLight: [],
      capturedByDark: [],
      turn: 'light',
      lightTimeMs: MATCH_CLOCK_MS,
      darkTimeMs: MATCH_CLOCK_MS,
      turnStartedAt: now,
      afkDeadlineAt: now + AFK_TIMEOUT_MS,
      isBotMatch: false,
      status: 'active',
    };

    activeRooms.set(matchId, room);
    userRoomMap.set(room.light.usernameKey, matchId);
    userRoomMap.set(room.dark.usernameKey, matchId);

    sendJson(room.light.ws, buildSyncPayload(room, 'light'));
    sendJson(room.dark.ws, buildSyncPayload(room, 'dark'));
  }
  broadcastQueueStatus();
}

// 1-second Watchdog: 5-Minute Match Clock, 5-Minute AFK Ban, & Ranked Bot Queue Fallback
setInterval(() => {
  const now = Date.now();

  // Bot fallback for players who enabled bots and waited past threshold
  if (queue.length > 0) {
    const readyForBot: QueueEntry[] = [];
    queue = queue.filter((entry) => {
      if (entry.allowBots && entry.botFallbackAt !== null && now >= entry.botFallbackAt) {
        readyForBot.push(entry);
        return false;
      }
      return true;
    });
    for (const entry of readyForBot) {
      startBotRankedMatch(entry);
    }
  }

  for (const room of activeRooms.values()) {
    if (room.status !== 'active') continue;
    const activeSide = room.turn;
    const activePlayer = activeSide === 'light' ? room.light : room.dark;
    const winnerSide: Side = activeSide === 'light' ? 'dark' : 'light';
    const winnerPlayer = winnerSide === 'light' ? room.light : room.dark;

    if (now >= room.afkDeadlineAt && !activePlayer.isBot) {
      finishRoom(
        room,
        winnerSide,
        'afk_ban',
        `${activePlayer.username} did not move for 5 minutes and was banned for AFK. ${winnerPlayer.username} wins!`,
        activePlayer.usernameKey
      );
      continue;
    }

    const baseTimeMs = activeSide === 'light' ? room.lightTimeMs : room.darkTimeMs;
    const remainingMs = baseTimeMs - (now - room.turnStartedAt);
    if (remainingMs <= 0) {
      finishRoom(
        room,
        winnerSide,
        'sure_doldu',
        `${activePlayer.username}'s 5-minute clock ran out. ${winnerPlayer.username} wins!`
      );
    }
  }
}, 1000);

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/ranked/player-state', (req, res) => {
    const usernameKey = req.query.usernameKey;
    if (!isValidUsernameKey(usernameKey)) {
      res.status(400).json({ error: 'Invalid usernameKey' });
      return;
    }
    const ban = persistedState.bans[usernameKey];
    const pendingSettlements = persistedState.pendingSettlements[usernameKey] ?? [];
    res.json({
      banned: Boolean(ban),
      banReason: ban?.reason ?? '',
      pendingSettlements,
    });
  });

  app.post('/api/ranked/ack-pending', (req, res) => {
    const { usernameKey } = req.body as { usernameKey?: unknown };
    if (!isValidUsernameKey(usernameKey)) {
      res.status(400).json({ error: 'Invalid usernameKey' });
      return;
    }
    delete persistedState.pendingSettlements[usernameKey];
    savePersistedState();
    res.json({ ok: true });
  });

  app.post('/api/ranked/unban', async (req, res) => {
    const ok = await verifyAdminBearer(req.headers.authorization);
    if (!ok) {
      res.status(403).json({ error: 'Admin authorization required' });
      return;
    }
    const { usernameKey } = req.body as { usernameKey?: unknown };
    if (!isValidUsernameKey(usernameKey)) {
      res.status(400).json({ error: 'Invalid usernameKey' });
      return;
    }
    delete persistedState.bans[usernameKey];
    savePersistedState();
    res.json({ ok: true });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    const reqUrl = req.url || '';
    if (reqUrl.startsWith('/ws/ranked')) {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } else {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    allSockets.add(ws);
    sendJson(ws, {
      type: 'ranked:queue_status',
      queueCount: queue.length,
      activeMatchesCount: activeRooms.size,
    });

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw)) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = msg.type;

      if (type === 'ranked:identify') {
        const usernameKey = msg.usernameKey;
        if (!isValidUsernameKey(usernameKey)) return;
        socketUserMap.set(ws, usernameKey);

        const existingMatchId = userRoomMap.get(usernameKey);
        if (existingMatchId) {
          const room = activeRooms.get(existingMatchId);
          if (room && room.status === 'active') {
            if (room.light.usernameKey === usernameKey) {
              room.light.ws = ws;
              sendJson(ws, buildSyncPayload(room, 'light'));
            } else if (room.dark.usernameKey === usernameKey) {
              room.dark.ws = ws;
              sendJson(ws, buildSyncPayload(room, 'dark'));
            }
          }
        }
        return;
      }

      if (type === 'ranked:join_queue') {
        const usernameKey = msg.usernameKey;
        const username = typeof msg.username === 'string' ? msg.username.trim().slice(0, 24) : '';
        const elo =
          typeof msg.elo === 'number' && Number.isFinite(msg.elo)
            ? Math.max(0, Math.min(4000, Math.trunc(msg.elo)))
            : 0;
        const allowBots = msg.allowBots !== false;
        const immediateBot = msg.immediateBot === true;

        if (!isValidUsernameKey(usernameKey) || username.length < 3) {
          sendJson(ws, { type: 'ranked:error', message: 'Sign in with a valid account first.' });
          return;
        }

        socketUserMap.set(ws, usernameKey);

        const ban = persistedState.bans[usernameKey];
        if (ban) {
          sendJson(ws, {
            type: 'ranked:banned',
            reason: ban.reason,
          });
          return;
        }

        // Reconnect to ongoing match if one exists
        const existingMatchId = userRoomMap.get(usernameKey);
        if (existingMatchId) {
          const room = activeRooms.get(existingMatchId);
          if (room && room.status === 'active') {
            if (room.light.usernameKey === usernameKey) {
              room.light.ws = ws;
              sendJson(ws, buildSyncPayload(room, 'light'));
            } else {
              room.dark.ws = ws;
              sendJson(ws, buildSyncPayload(room, 'dark'));
            }
            return;
          }
        }

        // Replace any existing queue entry for this user
        queue = queue.filter((q) => q.usernameKey !== usernameKey);
        const now = Date.now();
        const entry: QueueEntry = {
          usernameKey,
          username,
          elo,
          ws,
          joinedAt: now,
          allowBots,
          botFallbackAt: allowBots ? now + BOT_FALLBACK_DELAY_MS : null,
        };

        if (immediateBot) {
          startBotRankedMatch(entry);
          return;
        }

        queue.push(entry);
        sendJson(ws, {
          type: 'ranked:queued',
          queueCount: queue.length,
          botFallbackAt: entry.botFallbackAt,
        });
        tryPairQueue();
        return;
      }

      if (type === 'ranked:leave_queue') {
        const usernameKey = socketUserMap.get(ws);
        if (usernameKey) {
          queue = queue.filter((q) => q.usernameKey !== usernameKey && q.ws !== ws);
          broadcastQueueStatus();
        }
        return;
      }

      if (type === 'ranked:move') {
        const matchId = typeof msg.matchId === 'string' ? msg.matchId : '';
        const room = activeRooms.get(matchId);
        if (!room || room.status !== 'active') return;

        const usernameKey = socketUserMap.get(ws);
        if (!usernameKey) return;

        const senderSide: Side | null =
          room.light.usernameKey === usernameKey
            ? 'light'
            : room.dark.usernameKey === usernameKey
            ? 'dark'
            : null;
        if (!senderSide || senderSide !== room.turn) return;

        if (!isValidCoord(msg.from) || !isValidCoord(msg.to)) return;
        const fromCoord: Coord = msg.from;
        const toCoord: Coord = msg.to;
        const promo =
          msg.promotion === 'topcu' ||
          msg.promotion === 'kama' ||
          msg.promotion === 'cekirge' ||
          msg.promotion === 'sqoot' ||
          msg.promotion === 'guardian' ||
          msg.promotion === 'frog'
            ? (msg.promotion as PromotionType)
            : undefined;

        const legalMoves = getMovesForPiece(room.board, fromCoord, true, room.history);
        const candidates = legalMoves.filter(
          (m) => m.to.row === toCoord.row && m.to.col === toCoord.col
        );
        const legalMove =
          candidates.find((m) => !m.promotion || (promo ? m.promotion === promo : false)) ??
          (candidates.length === 1
            ? candidates[0]
            : candidates.find((m) => m.promotion === 'topcu'));
        if (!legalMove) {
          sendJson(ws, { type: 'ranked:error', message: 'Illegal move.' });
          return;
        }

        commitServerMove(room, senderSide, legalMove);
        return;
      }

      if (type === 'ranked:resign') {
        const matchId = typeof msg.matchId === 'string' ? msg.matchId : '';
        const room = activeRooms.get(matchId);
        if (!room || room.status !== 'active') return;
        const usernameKey = socketUserMap.get(ws);
        if (!usernameKey) return;

        const loserSide: Side | null =
          room.light.usernameKey === usernameKey
            ? 'light'
            : room.dark.usernameKey === usernameKey
            ? 'dark'
            : null;
        if (!loserSide) return;

        const winnerSide: Side = loserSide === 'light' ? 'dark' : 'light';
        const loserName = loserSide === 'light' ? room.light.username : room.dark.username;
        const winnerName = winnerSide === 'light' ? room.light.username : room.dark.username;
        finishRoom(
          room,
          winnerSide,
          'pes_etti',
          `${loserName} resigned. ${winnerName} wins!`
        );
      }
    });

    ws.on('close', () => {
      allSockets.delete(ws);
      const usernameKey = socketUserMap.get(ws);
      socketUserMap.delete(ws);
      if (usernameKey) {
        const prevLen = queue.length;
        queue = queue.filter((q) => q.ws !== ws);
        if (queue.length !== prevLen) {
          broadcastQueueStatus();
        }
        const matchId = userRoomMap.get(usernameKey);
        if (matchId) {
          const room = activeRooms.get(matchId);
          if (room && room.status === 'active') {
            if (room.light.usernameKey === usernameKey && room.light.ws === ws) {
              room.light.ws = null;
            }
            if (room.dark.usernameKey === usernameKey && room.dark.ws === ws) {
              room.dark.ws = null;
            }
          }
        }
      }
    });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Hisar 7x7 server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
