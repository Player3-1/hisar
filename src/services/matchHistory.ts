import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../firebase';
import { withPlayerProofLock } from './proofQueue';
import {
  CompactMove,
  GameEndReason,
  GameMode,
  MoveRecord,
  PlayerSession,
  SavedMatch,
  Side,
} from '../types/game';

const LOCAL_MATCHES_KEY = 'hisar77_saved_matches_v1';
const MAX_LOCAL_MATCHES = 40;

export function toCompactMoves(history: MoveRecord[]): CompactMove[] {
  return history.slice(0, 160).map((rec) => {
    const entry: CompactMove = {
      from: {
        row: Math.max(0, Math.min(6, Math.trunc(rec.move.from.row))),
        col: Math.max(0, Math.min(6, Math.trunc(rec.move.from.col))),
      },
      to: {
        row: Math.max(0, Math.min(6, Math.trunc(rec.move.to.row))),
        col: Math.max(0, Math.min(6, Math.trunc(rec.move.to.col))),
      },
    };
    if (
      rec.move.promotion === 'topcu' ||
      rec.move.promotion === 'kama' ||
      rec.move.promotion === 'cekirge' ||
      rec.move.promotion === 'sqoot' ||
      rec.move.promotion === 'guardian' ||
      rec.move.promotion === 'frog'
    ) {
      entry.promotion = rec.move.promotion;
    }
    return entry;
  });
}

function readLocalMatches(): SavedMatch[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_MATCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((m): m is SavedMatch => Boolean(m && typeof m.id === 'string'));
  } catch {
    return [];
  }
}

function writeLocalMatches(matches: SavedMatch[]) {
  try {
    window.localStorage.setItem(
      LOCAL_MATCHES_KEY,
      JSON.stringify(matches.slice(0, MAX_LOCAL_MATCHES))
    );
  } catch {
    // Ignore storage quota issues
  }
}

export async function savePlayedMatch(params: {
  session: PlayerSession | null;
  gameMode: GameMode;
  playerSide: Side;
  whiteName: string;
  blackName: string;
  whiteElo: number;
  blackElo: number;
  winner: Side | 'draw';
  reason: GameEndReason;
  openingName: string | null;
  history: MoveRecord[];
}): Promise<SavedMatch> {
  const compactMoves = toCompactMoves(params.history);
  const matchId = `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const ownerKey = params.session?.profile.usernameKey ?? 'guest';
  const cleanWhiteName = params.whiteName.trim().slice(0, 40) || 'White';
  const cleanBlackName = params.blackName.trim().slice(0, 40) || 'Black';
  const cleanOpening = (params.openingName ?? '').trim().slice(0, 80);
  const cleanWhiteElo = Math.max(0, Math.min(4000, Math.trunc(params.whiteElo)));
  const cleanBlackElo = Math.max(0, Math.min(4000, Math.trunc(params.blackElo)));
  const createdAt = new Date().toISOString();

  const localRecord: SavedMatch = {
    id: matchId,
    ownerKey,
    gameMode: params.gameMode,
    playerSide: params.playerSide,
    whiteName: cleanWhiteName,
    blackName: cleanBlackName,
    whiteElo: cleanWhiteElo,
    blackElo: cleanBlackElo,
    winner: params.winner,
    reason: params.reason,
    openingName: cleanOpening,
    moves: compactMoves,
    createdAt,
    source: params.session ? 'cloud' : 'local',
  };

  const existingLocal = readLocalMatches().filter((m) => m.id !== matchId);
  writeLocalMatches([localRecord, ...existingLocal]);

  if (params.session) {
    const activeSession = params.session;
    try {
      await withPlayerProofLock(activeSession.profile.usernameKey, () => {
        const batch = writeBatch(db);
        batch.set(doc(db, 'playerProofs', activeSession.profile.usernameKey), {
          passHash: activeSession.passHash,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'matches', matchId), {
          ownerKey: activeSession.profile.usernameKey,
          gameMode: params.gameMode,
          playerSide: params.playerSide,
          whiteName: cleanWhiteName,
          blackName: cleanBlackName,
          whiteElo: cleanWhiteElo,
          blackElo: cleanBlackElo,
          winner: params.winner,
          reason: params.reason,
          openingName: cleanOpening,
          moves: compactMoves,
          createdAt: serverTimestamp(),
        });
        return batch.commit();
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `matches/${matchId}`);
      } catch {
        // Local copy already saved so match review still works offline
        localRecord.source = 'local';
      }
    }
  }

  return localRecord;
}

export async function loadSavedMatches(session: PlayerSession | null): Promise<SavedMatch[]> {
  const localMatches = readLocalMatches();
  const byId = new Map<string, SavedMatch>();

  for (const m of localMatches) {
    if (!session || m.ownerKey === session.profile.usernameKey || m.ownerKey === 'guest') {
      byId.set(m.id, m);
    }
  }

  if (session) {
    try {
      const snap = await getDocs(
        query(
          collection(db, 'matches'),
          where('ownerKey', '==', session.profile.usernameKey),
          limit(30)
        )
      );
      for (const docSnap of snap.docs) {
        const d = docSnap.data() as Record<string, unknown>;
        const createdAt =
          typeof (d.createdAt as { toDate?: () => Date })?.toDate === 'function'
            ? (d.createdAt as { toDate: () => Date }).toDate().toISOString()
            : new Date().toISOString();

        const rawMoves = Array.isArray(d.moves) ? d.moves : [];
        const moves: CompactMove[] = rawMoves
          .filter(
            (mv): mv is CompactMove =>
              Boolean(
                mv &&
                  typeof mv === 'object' &&
                  typeof (mv as CompactMove).from?.row === 'number' &&
                  typeof (mv as CompactMove).from?.col === 'number' &&
                  typeof (mv as CompactMove).to?.row === 'number' &&
                  typeof (mv as CompactMove).to?.col === 'number'
              )
          )
          .map((mv) => ({
            from: mv.from,
            to: mv.to,
            ...(mv.promotion ? { promotion: mv.promotion } : {}),
          }));

        byId.set(docSnap.id, {
          id: docSnap.id,
          ownerKey: typeof d.ownerKey === 'string' ? d.ownerKey : session.profile.usernameKey,
          gameMode: (d.gameMode as GameMode) || 'bot',
          playerSide: (d.playerSide as Side) || 'light',
          whiteName: typeof d.whiteName === 'string' ? d.whiteName : 'White',
          blackName: typeof d.blackName === 'string' ? d.blackName : 'Black',
          whiteElo: typeof d.whiteElo === 'number' ? d.whiteElo : 0,
          blackElo: typeof d.blackElo === 'number' ? d.blackElo : 0,
          winner: (d.winner as Side | 'draw') || 'draw',
          reason: (d.reason as GameEndReason) || 'pes_etti',
          openingName: typeof d.openingName === 'string' ? d.openingName : '',
          moves,
          createdAt,
          source: 'cloud',
        });
      }
    } catch {
      // Fall back gracefully to local matches if Firestore fails
    }
  }

  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}
