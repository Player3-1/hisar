import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../firebase';
import { withPlayerProofLock } from './proofQueue';
import { PlayerProfile, PlayerSession } from '../types/game';

export function normalizeUsernameKey(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validateCredentials(
  rawUsername: string,
  password: string
): { username: string; usernameKey: string } {
  const username = rawUsername.trim();
  const usernameKey = normalizeUsernameKey(username);

  if (!/^[a-z0-9_]{3,24}$/.test(usernameKey)) {
    throw new Error(
      'Username must be 3–24 characters using only letters, numbers, or underscores.'
    );
  }
  if (password.length < 6 || password.length > 128) {
    throw new Error('Password must be between 6 and 128 characters.');
  }

  return { username, usernameKey };
}

async function derivePassHash(usernameKey: string, password: string): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: enc.encode(`hisar77:${usernameKey}`),
      iterations: 100_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return Array.from(new Uint8Array(bits))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function mapPlayerDoc(id: string, data: Record<string, unknown>): PlayerProfile {
  const createdAt =
    typeof (data.createdAt as { toDate?: () => Date })?.toDate === 'function'
      ? (data.createdAt as { toDate: () => Date }).toDate().toISOString()
      : new Date().toISOString();
  const updatedAt =
    typeof (data.updatedAt as { toDate?: () => Date })?.toDate === 'function'
      ? (data.updatedAt as { toDate: () => Date }).toDate().toISOString()
      : new Date().toISOString();

  return {
    usernameKey: id,
    username: typeof data.username === 'string' ? data.username : id,
    elo: typeof data.elo === 'number' ? data.elo : 0,
    wins: typeof data.wins === 'number' ? data.wins : 0,
    losses: typeof data.losses === 'number' ? data.losses : 0,
    draws: typeof data.draws === 'number' ? data.draws : 0,
    solvedPuzzles: Array.isArray(data.solvedPuzzles)
      ? data.solvedPuzzles.filter((p): p is string => typeof p === 'string')
      : [],
    banned: data.banned === true,
    banReason: typeof data.banReason === 'string' ? data.banReason : '',
    createdAt,
    updatedAt,
  };
}

export async function registerPlayerAccount(
  rawUsername: string,
  password: string
): Promise<PlayerSession> {
  const { username, usernameKey } = validateCredentials(rawUsername, password);
  const playerPath = `players/${usernameKey}`;

  let existingSnap;
  try {
    existingSnap = await getDoc(doc(db, 'players', usernameKey));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, playerPath);
  }

  if (existingSnap.exists()) {
    throw new Error('This username is already taken.');
  }

  const passHash = await derivePassHash(usernameKey, password);
  const batch = writeBatch(db);
  batch.set(doc(db, 'playerSecrets', usernameKey), { passHash });
  batch.set(doc(db, 'players', usernameKey), {
    username,
    elo: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    solvedPuzzles: [],
    banned: false,
    banReason: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, playerPath);
  }

  const nowIso = new Date().toISOString();
  return {
    passHash,
    profile: {
      usernameKey,
      username,
      elo: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      solvedPuzzles: [],
      banned: false,
      banReason: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  };
}

export async function loginPlayerAccount(
  rawUsername: string,
  password: string
): Promise<PlayerSession> {
  const { usernameKey } = validateCredentials(rawUsername, password);
  const playerPath = `players/${usernameKey}`;

  let playerSnap;
  try {
    playerSnap = await getDoc(doc(db, 'players', usernameKey));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, playerPath);
  }

  if (!playerSnap.exists()) {
    throw new Error('No account found with that username.');
  }

  const passHash = await derivePassHash(usernameKey, password);
  try {
    await getDoc(doc(db, 'playerVerify', `${usernameKey}--${passHash}`));
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
    if (msg.includes('permission') || msg.includes('insufficient')) {
      throw new Error('Incorrect password.');
    }
    handleFirestoreError(err, OperationType.GET, `playerVerify/${usernameKey}`);
  }

  let session: PlayerSession = {
    passHash,
    profile: mapPlayerDoc(playerSnap.id, playerSnap.data() as Record<string, unknown>),
  };

  // Sync any pending offline ranked match settlements
  try {
    const res = await fetch(
      `/api/ranked/player-state?usernameKey=${encodeURIComponent(usernameKey)}`
    );
    if (res.ok) {
      const serverInfo = (await res.json()) as {
        pendingSettlements?: { outcome: 'win' | 'loss' | 'draw'; eloDelta: number }[];
      };
      if (serverInfo.pendingSettlements && serverInfo.pendingSettlements.length > 0) {
        for (const item of serverInfo.pendingSettlements) {
          session = await recordRankedResult(session, item.outcome, item.eloDelta);
        }
        await fetch('/api/ranked/ack-pending', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ usernameKey }),
        });
      }
    }
  } catch {
    // Non-fatal if API is temporarily unreachable
  }

  return session;
}

export async function recordRankedResult(
  session: PlayerSession,
  outcome: 'win' | 'loss' | 'draw',
  eloDelta: number,
  banOverride?: { banned: boolean; banReason: string }
): Promise<PlayerSession> {
  const { profile, passHash } = session;
  const clampedDelta = Math.max(-60, Math.min(60, Math.trunc(eloDelta)));
  const nextElo = Math.max(0, Math.min(4000, profile.elo + clampedDelta));
  const nextWins = profile.wins + (outcome === 'win' ? 1 : 0);
  const nextLosses = profile.losses + (outcome === 'loss' ? 1 : 0);
  const nextDraws = profile.draws + (outcome === 'draw' ? 1 : 0);
  const nextBanned = banOverride ? banOverride.banned : profile.banned;
  const nextBanReason = (banOverride ? banOverride.banReason : profile.banReason).slice(0, 160);
  const playerPath = `players/${profile.usernameKey}`;

  try {
    await withPlayerProofLock(profile.usernameKey, () => {
      const batch = writeBatch(db);
      batch.set(doc(db, 'playerProofs', profile.usernameKey), {
        passHash,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'players', profile.usernameKey), {
        elo: nextElo,
        wins: nextWins,
        losses: nextLosses,
        draws: nextDraws,
        solvedPuzzles: profile.solvedPuzzles.slice(0, 100),
        banned: nextBanned,
        banReason: nextBanReason,
        updatedAt: serverTimestamp(),
      });
      return batch.commit();
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, playerPath);
  }

  return {
    passHash,
    profile: {
      ...profile,
      elo: nextElo,
      wins: nextWins,
      losses: nextLosses,
      draws: nextDraws,
      banned: nextBanned,
      banReason: nextBanReason,
      updatedAt: new Date().toISOString(),
    },
  };
}

export async function recordAfkBan(
  session: PlayerSession,
  reason: string
): Promise<PlayerSession> {
  const { profile, passHash } = session;
  const cleanReason = reason.trim().slice(0, 160) || 'Banned for 5 minutes of AFK inactivity.';
  const playerPath = `players/${profile.usernameKey}`;

  try {
    await withPlayerProofLock(profile.usernameKey, () => {
      const batch = writeBatch(db);
      batch.set(doc(db, 'playerProofs', profile.usernameKey), {
        passHash,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'players', profile.usernameKey), {
        elo: profile.elo,
        wins: profile.wins,
        losses: profile.losses,
        draws: profile.draws,
        solvedPuzzles: profile.solvedPuzzles.slice(0, 100),
        banned: true,
        banReason: cleanReason,
        updatedAt: serverTimestamp(),
      });
      return batch.commit();
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, playerPath);
  }

  return {
    passHash,
    profile: {
      ...profile,
      banned: true,
      banReason: cleanReason,
      updatedAt: new Date().toISOString(),
    },
  };
}

export async function recordSolvedPuzzle(
  session: PlayerSession,
  puzzleId: string
): Promise<PlayerSession> {
  const { profile, passHash } = session;
  if (profile.solvedPuzzles.includes(puzzleId)) {
    return session;
  }

  const nextSolved = [...profile.solvedPuzzles, puzzleId].slice(0, 100);
  const playerPath = `players/${profile.usernameKey}`;

  try {
    await withPlayerProofLock(profile.usernameKey, () => {
      const batch = writeBatch(db);
      batch.set(doc(db, 'playerProofs', profile.usernameKey), {
        passHash,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'players', profile.usernameKey), {
        elo: profile.elo,
        wins: profile.wins,
        losses: profile.losses,
        draws: profile.draws,
        solvedPuzzles: nextSolved,
        banned: profile.banned,
        banReason: profile.banReason.slice(0, 160),
        updatedAt: serverTimestamp(),
      });
      return batch.commit();
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, playerPath);
  }

  return {
    passHash,
    profile: {
      ...profile,
      solvedPuzzles: nextSolved,
      updatedAt: new Date().toISOString(),
    },
  };
}

export async function resetOwnPlayerElo(session: PlayerSession): Promise<PlayerSession> {
  const { profile, passHash } = session;
  const playerPath = `players/${profile.usernameKey}`;

  try {
    await withPlayerProofLock(profile.usernameKey, () => {
      const batch = writeBatch(db);
      batch.set(doc(db, 'playerProofs', profile.usernameKey), {
        passHash,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'players', profile.usernameKey), {
        elo: 0,
        wins: 0,
        losses: 0,
        draws: 0,
        solvedPuzzles: profile.solvedPuzzles.slice(0, 100),
        banned: profile.banned,
        banReason: profile.banReason.slice(0, 160),
        updatedAt: serverTimestamp(),
      });
      return batch.commit();
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, playerPath);
  }

  return {
    passHash,
    profile: {
      ...profile,
      elo: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      updatedAt: new Date().toISOString(),
    },
  };
}

export async function fetchLeaderboard(): Promise<PlayerProfile[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'players'), orderBy('elo', 'desc'), limit(50))
    );
    return snap.docs.map((d) => mapPlayerDoc(d.id, d.data() as Record<string, unknown>));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'players');
  }
}

export async function adminResetPlayerElo(player: PlayerProfile): Promise<void> {
  const playerPath = `players/${player.usernameKey}`;
  try {
    await updateDoc(doc(db, 'players', player.usernameKey), {
      elo: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      banned: player.banned,
      banReason: player.banReason.slice(0, 160),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, playerPath);
  }
}

export async function adminSetPlayerBan(
  player: PlayerProfile,
  banned: boolean,
  banReason: string
): Promise<void> {
  const playerPath = `players/${player.usernameKey}`;
  try {
    await updateDoc(doc(db, 'players', player.usernameKey), {
      elo: player.elo,
      wins: player.wins,
      losses: player.losses,
      draws: player.draws,
      banned,
      banReason: banned ? banReason.trim().slice(0, 160) : '',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, playerPath);
  }
}
