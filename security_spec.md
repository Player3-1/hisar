# Security Specification — Hisar 7×7 Firestore Rules

## Phase 0: Core Data Invariants
1. **Admin-Only Opening Book Mutations**: Only verified administrators (the bootstrapped admin email with `email_verified == true` or a trusted `/admins/{uid}` document) may create, update, or delete `/openings/{openingId}` documents.
2. **Non-PII Public Opening Reads**: `/openings/{openingId}` stores strictly non-PII tactical move definitions (`name`, `steps`, `createdBy` UID, `createdAt`). List queries are bounded (`request.query.limit <= 100`) and verified against document schema invariants (`resource.data.name is string`, `resource.data.steps is list`).
3. **Immutable Ownership & Temporal Integrity (Openings)**: On creation, `createdBy` must equal `request.auth.uid` and `createdAt` must equal `request.time`. On update, `createdBy` and `createdAt` are immutable (`incoming().createdBy == existing().createdBy && incoming().createdAt == existing().createdAt`).
4. **No Shadow Fields or Unbounded Payloads**: `name` is bounded to `2..80` chars; `steps` is bounded to `1..40` items; each `move` step's `options` is bounded to `1..20` items; coordinates are strictly integers in `0..6`; notations are `1..24` chars; document IDs match `^[a-zA-Z0-9_\-]+$` up to 128 chars.
5. **PII & Role Isolation (`/admins/{userId}`)**: `/admins/{userId}` contains admin email PII and role authority. Only the owning admin (`request.auth.uid == userId`) or bootstrapped verified admin can `get` their own record; `list` and client-side writes (`create`, `update`, `delete`) to `/admins/{userId}` are denied.
6. **Username + Password Player Accounts, AFK Bans & Elo Integrity**:
   - `/players/{usernameKey}` stores public non-email player profiles (`username`, `elo`, `wins`, `losses`, `draws`, `solvedPuzzles`, `banned`, `banReason`, `createdAt`, `updatedAt`). `usernameKey` is strictly `^[a-z0-9_]{3,24}$`.
   - New accounts must initialize at exact defaults (`elo == 0`, `wins == 0`, `losses == 0`, `draws == 0`, `solvedPuzzles.size() == 0`, `banned == false`, `banReason == ''`), matching `request.time` timestamps, and must atomically create `/playerSecrets/{usernameKey}` in the same write batch (`existsAfter`).
   - `/playerSecrets/{usernameKey}` stores strictly the 64-char hex PBKDF2 `passHash` and blocks all `read`, `update`, and `delete` operations so password hashes can never be leaked or listed.
   - Sign-in verification uses `/playerVerify/{usernameKey--passHash}` (`allow get` only; `allow list, write: if false`), checking `get(/playerSecrets/...)` equals the supplied hash without ever exposing the stored hash.
   - Self-authenticated profile updates require an atomic `playerProofs/{usernameKey}` write (`getAfter(...)`) carrying the matching `passHash`, keep `username` and `createdAt` immutable, clamp `elo` within `[0, 4000]`, cap per-match Elo deltas to `[-60, +60]`, and forbid self-unbanning (`!('banned' in existing()) || existing().banned == false || incoming().banned == true`).
   - Verified Administrators (`isVerifiedUser() && isAdmin()`) may update `/players/{usernameKey}` moderation/rating fields (`elo`, `wins`, `losses`, `draws`, `banned`, `banReason`, `updatedAt`) to reset Elo or lift/apply AFK bans while preserving immutable `username` and `createdAt`. Account deletion is disabled.
7. **Immutable Match Archive (`/matches/{matchId}`)**:
   - Stores completed non-PII game replays (`ownerKey`, `gameMode`, `playerSide`, `whiteName`, `blackName`, `whiteElo`, `blackElo`, `winner`, `reason`, `openingName`, `moves`, `createdAt`) with strict bounds (`moves.size() <= 160`, valid `0..6` coordinates, `elo` in `0..4000`, `openingName` `<= 80` chars).
   - `create` enforces `createdAt == request.time` and requires an atomic `/playerProofs/{ownerKey}` batch proof (`getAfter(...).data.updatedAt == request.time`), preventing spoofed match uploads on another user's account.
   - `update` and `delete` are disabled (`allow update, delete: if false;`); `list` queries are bounded (`limit <= 30`) and validated against `resource.data.ownerKey`.

## The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Opening Create**: Anonymous client calls `POST /openings/op1` with valid opening payload.
2. **Non-Admin Authenticated Opening Create**: Signed-in non-admin user attempts to create `/openings/op1`.
3. **Unverified Admin Email Spoof**: User with `email == "derinizlesin@gmail.com"` and `email_verified == false` attempts to create `/openings/op1`.
4. **Identity Spoofing on Opening Create**: Admin sets `createdBy: "other_uid_123"` instead of `request.auth.uid`.
5. **Shadow / Ghost Field Injection**: Client injects extra field `isOfficial: true` on `/openings` or `isAdmin: true` on `/players`.
6. **Client-Forged Timestamp**: Client sets `createdAt` or `updatedAt` to a past timestamp instead of `request.time`.
7. **Resource Exhaustion / ID Poisoning**: Client writes `/openings/bad$id`, `/players/Bad-Name`, or oversized arrays (`steps > 40`, `solvedPuzzles > 100`).
8. **Out-of-Bounds Board Coordinate**: Admin creates a `move` step with `{ row: 7, col: 0 }` (outside `0..6`).
9. **Privilege Escalation (Self-Admin Write)**: Authenticated non-admin attempts to create `/admins/{theirUid}`.
10. **Password Hash Leakage**: Client attempts `get` or `list` on `/playerSecrets/{usernameKey}` or `list` on `/playerVerify`.
11. **Unverified Player Profile Tampering**: Attacker updates `/players/{targetUser}` without a matching atomic `/playerProofs/{targetUser}` `passHash` batch write.
12. **Inflated Initial Elo or Massive Elo Jump**: Client creates `/players/{user}` with `elo: 2500` instead of `0`, or updates `elo` by `+500` in a single request (`> +60` delta cap).
