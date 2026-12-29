const lockChains = new Map<string, Promise<void>>();

/**
 * Serializes Firestore operations that write `playerProofs/{usernameKey}` so
 * concurrent queue, move, archival, or Elo updates for the same player do not
 * collide or abort one another.
 */
export async function withPlayerProofLock<T>(
  usernameKey: string,
  task: () => Promise<T>
): Promise<T> {
  const key = usernameKey || '__default__';
  const previous = lockChains.get(key) ?? Promise.resolve();

  let releaseCurrent!: () => void;
  const current = new Promise<void>((resolve) => {
    releaseCurrent = resolve;
  });

  const tail = previous.catch(() => {}).then(() => current);
  lockChains.set(key, tail);

  await previous.catch(() => {});
  try {
    return await task();
  } finally {
    releaseCurrent();
    if (lockChains.get(key) === tail) {
      lockChains.delete(key);
    }
  }
}
