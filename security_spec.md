# 2027 Bingo Security Specification

## Access Model Note
2027 Bingo supports a lightweight passwordless flow alongside optional Google Sign-In for unified cross-device profiles:
- Rooms are accessed via an exact uppercase room code (`/?room=CODE`). Listing `/rooms` is denied so rooms cannot be enumerated.
- Players receive an unguessable UUID return link (`/?room=CODE&player=ID`).
- Coordinators unlock room management using the room's 4-digit `adminPin` (or automatically when signed in as the room's `creatorUserId`).
- Signed-in users store a single unified profile at `/user_profiles/{userId}`, strictly readable and writable only by that authenticated user (plus the verified app admin for read recovery).

Because this manual version supports passwordless invite links without a custom backend, `adminPin` and player `email` fields reside on room/player documents per the requested schema (`rooms/{roomCode}` and `rooms/{roomCode}/players/{playerId}`). Anyone who possesses a room code could inspect or mutate those room documents directly via the Firestore API. Before sharing broadly or with sensitive data, consider requiring Firebase Authentication for all writes, moving PIN verification to a backend, and isolating player emails into a private subcollection.

## Data Invariants
1. **Default Deny**: Every path outside `/user_profiles/{userId}`, `/rooms/{roomCode}`, and `/rooms/{roomCode}/players/{playerId}` denies all reads and writes.
2. **Private Unified User Profiles**: `/user_profiles/{userId}` forbids `list`, restricts `get` to the owner (`request.auth.uid == userId`) or verified app admin, and restricts `create`/`update`/`delete` to the verified owner (`email_verified == true`) with immutable `userId` and `createdAt`, and server-enforced `updatedAt == request.time`.
3. **No Room Enumeration**: `allow list` on `/rooms` is permanently `false`.
4. **Strict IDs**: `roomCode` matches `^[A-Z0-9]{4,12}$`; `playerId` matches `^[a-zA-Z0-9_\-]{8,64}$`; `userId` matches `^[a-zA-Z0-9_\-]{1,128}$`.
5. **Strict Room Creation & No Creator Spoofing**: Only `name`, `createdAt`, `adminPin`, `locked`, and optional `creatorUserId` are allowed; `locked` must start `false`; `adminPin` must match `^[0-9]{4}$`; `createdAt == request.time`; if `creatorUserId` is non-null, it must equal `request.auth.uid`.
6. **Immutable Room Identity**: Only `locked` (boolean) may change on room update; `name`, `adminPin`, `createdAt`, and `creatorUserId` remain immutable; rooms cannot be deleted by clients.
7. **Parent Existence (Master Gate)**: A player document can only be read, created, updated, or deleted if its parent `/rooms/{roomCode}` exists (except during the atomic batch creating the room and its coordinator).
8. **No Self-Approval on Join & No User Spoofing**: Joining an existing room requires `status == 'pending'`, `role` absent or `'member'`, `isCoordinator` absent or `false`, `boardLocked` absent or `false`, `createdAt == request.time`, and exactly 6 valid uncrossed guess objects (`sq-1`..`sq-6`). If `userId` is non-null, it must equal `request.auth.uid`.
9. **Atomic Creator Provisioning**: A player document may be created with `status == 'approved'`, `role == 'coordinator'`, `isCoordinator == true`, and `boardLocked` absent or `false` **only** when the parent room does not exist yet and is created in the same atomic batch (`!exists(room) && existsAfter(room)`).
10. **Total Array Guarding**: All 6 elements of `guesses` (indices 0–5) are individually validated for exact keys, types, lengths, and `crossedOff`/`crossedDate` consistency.
11. **Server-Enforced Lock**: When the parent room has `locked == true` OR the player has `boardLocked == true`, updating `guesses` is rejected if any square's `text` or `id` changed; only `crossedOff` and `crossedDate` may be toggled. Submitting a board (`boardLocked: true`) requires all 6 squares to have non-empty text.
12. **Bounded Scoped Lists**: Listing players requires `limit <= 100` and restricts queries to status-scoped filters (`['pending', 'approved', 'rejected']`) or the caller's own `userId == request.auth.uid`.
13. **Coordinator Self-Rejection & Deletion Protection**: Status updates can never transition a coordinator record (`isCoordinator == true` or `role == 'coordinator'`) to `rejected`. Deleting a coordinator record is permanently denied. Non-coordinator `pending`, `approved`, and `rejected` records can be deleted (supporting pending withdrawal, member removal, and permanent cleanup of rejected applications).
14. **Editable Profiles & Recovery Actions**: Every update branch validates the full merged document with `isValidPlayer(incoming())` and uses `affectedKeys().hasOnly(...)`:
    - `guesses` (pending/approved only, respecting `locked`)
    - `photoUrl` (any status)
    - `name`, `email`, `photoUrl` (any status — fixes typos, syncs profile edits, edits pending/rejected applications)
    - `status` (`pending` -> `approved`/`rejected`, `rejected` -> `pending`/`approved`, never rejecting a coordinator)
    - `name`, `email`, `photoUrl`, `status` (`rejected` -> `pending` re-apply)
    - `status`, `isCoordinator`, `role` (restore/promote `pending`/`rejected` -> `approved` coordinator, restricted to `isAppAdmin()`, `isRoomCreator(roomCode)`, or an existing coordinator record)
    - `userId` (link `request.auth.uid` only when `userId` is currently absent or `null`)
    - `guesses`, `boardLocked` (pending/approved only, transitioning `boardLocked` to `true` only when all 6 guesses are non-empty, and keeping `text` unchanged if `room.locked == true`)
    - `boardLocked` (pending/approved only, coordinator safety-net unlock transitioning `boardLocked` from `true` back to `false` without mutating any other field)
15. **Bounded Profile Photo**: Optional `photoUrl` must be `null` or a JPEG/WebP base64 data URL of at most 60,000 characters (`^data:image/(jpeg|webp);base64,[A-Za-z0-9+/=]+$`).

## Dirty Dozen Payloads (Must Return PERMISSION_DENIED)
1. **Room enumeration**: `LIST /rooms` -> denied (`allow list: if false`).
2. **User profile enumeration / cross-user read**: `LIST /user_profiles` or `GET /user_profiles/other-uid` -> denied.
3. **Oversized room code**: `CREATE /rooms/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA` -> denied (`isValidRoomCode`).
4. **Room created pre-locked or spoofing creatorUserId**: `CREATE /rooms/PINE27` with `locked: true` or `creatorUserId: "victim-uid"` -> denied.
5. **Invalid PIN format**: `CREATE /rooms/PINE27` with `adminPin: "abcd"` -> denied.
6. **Ghost field / shadow write**: `CREATE /user_profiles/{uid}` or `/rooms/PINE27` with extra `isOfficial: true` -> denied (`hasOnly`).
7. **Mutating adminPin or creatorUserId on update**: `UPDATE /rooms/PINE27` with `{ adminPin: "9999" }` -> denied (`affectedKeys().hasOnly(['locked'])`).
8. **Orphan player creation**: `CREATE /rooms/NOPE99/players/player-uuid-1234` -> denied (`roomExists`).
9. **Self-approved or coordinator join on existing room**: `CREATE /rooms/PINE27/players/player-uuid-1234` with `status: "approved"` or `role: "coordinator"` -> denied.
10. **Rejecting or deleting a coordinator record**: `UPDATE` `status: "rejected"` or `DELETE` on a player with `role: "coordinator"` / `isCoordinator: true` -> denied.
11. **Editing prediction text while locked or submitting incomplete board**: `UPDATE /rooms/PINE27/players/player-uuid-1234` changing `guesses[0].text` when `rooms/PINE27.locked == true` or `player.boardLocked == true`, or setting `boardLocked: true` with an empty square -> denied.
12. **Status or role escalation alongside guess/profile edit**: `UPDATE /rooms/PINE27/players/player-uuid-1234` with both `name` and `role: "coordinator"` or `guesses` and `status: "approved"` -> denied (`affectedKeys().hasOnly`).
