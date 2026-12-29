import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../firebase';
import { FriendshipDoc, PlayerProfile, PlayerSession } from '../types/game';
import { withPlayerProofLock } from './proofQueue';

function normalizeUsernameKey(raw: string): string {
  return raw.trim().toLowerCase();
}

export function getFriendPairId(a: string, b: string): string {
  const ka = normalizeUsernameKey(a);
  const kb = normalizeUsernameKey(b);
  return ka < kb ? `${ka}__${kb}` : `${kb}__${ka}`;
}

function mapFriendshipDoc(id: string, data: Record<string, unknown>): FriendshipDoc {
  const userA = typeof data.userA === 'string' ? data.userA : '';
  const userB = typeof data.userB === 'string' ? data.userB : '';
  const toIso = (val: unknown): string => {
    if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
      return (val as { toDate: () => Date }).toDate().toISOString();
    }
    return typeof val === 'string' ? val : new Date().toISOString();
  };
  return {
    id,
    userA,
    userB,
    users: Array.isArray(data.users)
      ? (data.users.filter((x): x is string => typeof x === 'string').slice(0, 2) as [string, string])
      : [userA, userB],
    requesterKey: typeof data.requesterKey === 'string' ? data.requesterKey : userA,
    status: data.status === 'accepted' ? 'accepted' : 'pending',
    userAName: typeof data.userAName === 'string' ? data.userAName : userA,
    userBName: typeof data.userBName === 'string' ? data.userBName : userB,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

export function getOtherUserFromFriendship(
  f: FriendshipDoc,
  myKey: string
): { key: string; name: string } {
  if (f.userA === myKey) {
    return { key: f.userB, name: f.userBName };
  }
  return { key: f.userA, name: f.userAName };
}

export function subscribeFriendships(
  usernameKey: string,
  onUpdate: (friendships: FriendshipDoc[]) => void,
  onError?: (err: Error) => void
): () => void {
  const q = query(
    collection(db, 'friendships'),
    where('users', 'array-contains', usernameKey),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapFriendshipDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => {
          if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
          return b.updatedAt.localeCompare(a.updatedAt);
        });
      onUpdate(list);
    },
    (err) => {
      console.error('friendships listener error:', err);
      onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  );
}

export type SendFriendRequestResult =
  | { status: 'sent'; targetName: string }
  | { status: 'accepted'; targetName: string }
  | { status: 'already_friends'; targetName: string }
  | { status: 'already_sent'; targetName: string };

export async function sendFriendRequest(
  session: PlayerSession,
  targetUsername: string
): Promise<SendFriendRequestResult> {
  const cleanInput = targetUsername.trim();
  const targetKey = normalizeUsernameKey(cleanInput);
  const selfKey = session.profile.usernameKey;

  if (!/^[a-z0-9_]{3,24}$/.test(targetKey)) {
    throw new Error('Username must be 3–24 characters (letters, numbers, or _).');
  }
  if (targetKey === selfKey) {
    throw new Error('You cannot add yourself as a friend.');
  }

  const targetRef = doc(db, 'players', targetKey);
  const targetSnap = await getDoc(targetRef);
  if (!targetSnap.exists()) {
    throw new Error(`Player "${cleanInput}" was not found.`);
  }
  const targetData = targetSnap.data() as Record<string, unknown>;
  const targetName =
    typeof targetData.username === 'string' && targetData.username.length >= 3
      ? targetData.username
      : targetKey;

  const [userA, userB] = selfKey < targetKey ? [selfKey, targetKey] : [targetKey, selfKey];
  const [userAName, userBName] =
    selfKey < targetKey
      ? [session.profile.username.slice(0, 24), targetName.slice(0, 24)]
      : [targetName.slice(0, 24), session.profile.username.slice(0, 24)];
  const pairId = `${userA}__${userB}`;
  const pairRef = doc(db, 'friendships', pairId);
  const proofRef = doc(db, 'playerProofs', selfKey);

  try {
    return await withPlayerProofLock(selfKey, () =>
      runTransaction(db, async (tx) => {
        const existingSnap = await tx.get(pairRef);
        if (existingSnap.exists()) {
          const data = existingSnap.data() as Record<string, unknown>;
          if (data.status === 'accepted') {
            return { status: 'already_friends' as const, targetName };
          }
          if (data.requesterKey === selfKey) {
            return { status: 'already_sent' as const, targetName };
          }
          // Reverse pending request exists — accept it automatically
          tx.set(proofRef, {
            passHash: session.passHash,
            updatedAt: serverTimestamp(),
          });
          tx.update(pairRef, {
            status: 'accepted',
            updatedAt: serverTimestamp(),
          });
          return { status: 'accepted' as const, targetName };
        }

        tx.set(proofRef, {
          passHash: session.passHash,
          updatedAt: serverTimestamp(),
        });
        tx.set(pairRef, {
          userA,
          userB,
          users: [userA, userB],
          requesterKey: selfKey,
          status: 'pending',
          userAName,
          userBName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return { status: 'sent' as const, targetName };
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `friendships/${pairId}`);
  }
}

export async function acceptFriendRequest(
  session: PlayerSession,
  friendship: FriendshipDoc
): Promise<void> {
  const selfKey = session.profile.usernameKey;
  if (friendship.status !== 'pending' || friendship.requesterKey === selfKey) return;
  const pairRef = doc(db, 'friendships', friendship.id);
  const proofRef = doc(db, 'playerProofs', selfKey);
  try {
    await withPlayerProofLock(selfKey, () => {
      const batch = writeBatch(db);
      batch.set(proofRef, {
        passHash: session.passHash,
        updatedAt: serverTimestamp(),
      });
      batch.update(pairRef, {
        status: 'accepted',
        updatedAt: serverTimestamp(),
      });
      return batch.commit();
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `friendships/${friendship.id}`);
  }
}

export async function removeFriendship(
  session: PlayerSession,
  pairId: string
): Promise<void> {
  const selfKey = session.profile.usernameKey;
  const pairRef = doc(db, 'friendships', pairId);
  const proofRef = doc(db, 'playerProofs', selfKey);
  try {
    await withPlayerProofLock(selfKey, () => {
      const batch = writeBatch(db);
      batch.set(proofRef, {
        passHash: session.passHash,
        updatedAt: serverTimestamp(),
      });
      batch.delete(pairRef);
      return batch.commit();
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `friendships/${pairId}`);
  }
}

export async function fetchProfilesByKeys(
  keys: string[]
): Promise<Record<string, PlayerProfile>> {
  const unique = Array.from(new Set(keys)).slice(0, 40);
  const result: Record<string, PlayerProfile> = {};
  await Promise.all(
    unique.map(async (key) => {
      try {
        const snap = await getDoc(doc(db, 'players', key));
        if (!snap.exists()) return;
        const d = snap.data() as Record<string, unknown>;
        const toIso = (val: unknown): string => {
          if (
            val &&
            typeof val === 'object' &&
            'toDate' in val &&
            typeof (val as { toDate: () => Date }).toDate === 'function'
          ) {
            return (val as { toDate: () => Date }).toDate().toISOString();
          }
          return typeof val === 'string' ? val : new Date().toISOString();
        };
        result[key] = {
          username: typeof d.username === 'string' ? d.username : key,
          usernameKey: key,
          elo: typeof d.elo === 'number' ? d.elo : 0,
          wins: typeof d.wins === 'number' ? d.wins : 0,
          losses: typeof d.losses === 'number' ? d.losses : 0,
          draws: typeof d.draws === 'number' ? d.draws : 0,
          solvedPuzzles: Array.isArray(d.solvedPuzzles)
            ? d.solvedPuzzles.filter((x): x is string => typeof x === 'string')
            : [],
          banned: d.banned === true,
          banReason: typeof d.banReason === 'string' ? d.banReason : '',
          createdAt: toIso(d.createdAt),
          updatedAt: toIso(d.updatedAt),
        };
      } catch {
        // Ignore single lookup failure
      }
    })
  );
  return result;
}
