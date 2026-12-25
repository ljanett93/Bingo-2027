import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  LIMITS,
  SQUARE_IDS,
  type BanterMessage,
  type BanterMessageType,
  type BoardStatus,
  type FactCheckFlag,
  type Guess,
  type Player,
  type PlayerRole,
  type PlayerStatus,
  type ProfileDraft,
  type Room,
} from '../types/bingo';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  createEmptyGuesses,
  generatePlayerId,
  generateRoomCode,
  getGuessStatus,
  getNowIsoTimestamp,
  getSquareIdsForCount,
  getTodayIsoDate,
  isSafePhotoUrl,
  normalizeSquareCount,
  WALL_REVEAL_BANTER_TEXT,
} from './utils';

function requireDb() {
  if (!db) {
    throw new Error('Firebase is not configured.');
  }
  return db;
}

function sanitizeOptionalUserId(uid: string | null | undefined): string | null {
  if (typeof uid !== 'string') return null;
  const trimmed = uid.trim();
  return LIMITS.USER_ID_PATTERN.test(trimmed) ? trimmed : null;
}

function sanitizeOptionalIsoTimestamp(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (
    trimmed.length < LIMITS.ISO_TIMESTAMP_MIN ||
    trimmed.length > LIMITS.ISO_TIMESTAMP_MAX ||
    !LIMITS.ISO_TIMESTAMP_PATTERN.test(trimmed)
  ) {
    return null;
  }
  return trimmed;
}

function sanitizeOptionalNote(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, maxLength);
  return trimmed.length > 0 ? trimmed : null;
}

const VALID_SQUARE_ID_SET = new Set<string>(SQUARE_IDS);

function sanitizeFactCheckFlags(flags: unknown): FactCheckFlag[] {
  if (!Array.isArray(flags)) return [];
  const result: FactCheckFlag[] = [];
  for (const item of flags) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Partial<FactCheckFlag>;
    const squareId = typeof raw.squareId === 'string' ? raw.squareId.trim() : '';
    const text = typeof raw.text === 'string' ? raw.text.trim().slice(0, LIMITS.GUESS_TEXT_MAX) : '';
    const reason =
      typeof raw.reason === 'string' ? raw.reason.trim().slice(0, LIMITS.FACT_CHECK_REASON_MAX) : '';
    if (!VALID_SQUARE_ID_SET.has(squareId) || !text || !reason) continue;
    if (result.some((existing) => existing.squareId === squareId)) continue;
    result.push({ squareId, text, reason });
    if (result.length >= LIMITS.FACT_CHECK_MAX_FLAGS) break;
  }
  return result;
}

function sanitizeGuesses(guesses: Guess[], targetCount?: number): Guess[] {
  const count = normalizeSquareCount(targetCount ?? guesses.length);
  return getSquareIdsForCount(count).map((expectedId, index) => {
    const item = guesses[index];
    const text = (item?.text ?? '').trim().slice(0, LIMITS.GUESS_TEXT_MAX);
    const derivedStatus = getGuessStatus(item);
    const safeCaptainNote = sanitizeOptionalNote(item?.captainNote, LIMITS.CAPTAIN_NOTE_MAX);
    const safeProofNote = sanitizeOptionalNote(item?.proofNote, LIMITS.PROOF_NOTE_MAX);

    if (text.length === 0) {
      return {
        id: expectedId,
        text: '',
        crossedOff: false,
        crossedDate: null,
        status: 'open',
        claimedAt: null,
        confirmedAt: null,
        proofNote: null,
        captainNote: null,
      };
    }

    if (derivedStatus === 'confirmed') {
      const crossedDate =
        item?.crossedDate && LIMITS.ISO_DATE_PATTERN.test(item.crossedDate)
          ? item.crossedDate
          : null;
      if (crossedDate) {
        return {
          id: expectedId,
          text,
          crossedOff: true,
          crossedDate,
          status: 'confirmed',
          claimedAt: sanitizeOptionalIsoTimestamp(item?.claimedAt),
          confirmedAt: sanitizeOptionalIsoTimestamp(item?.confirmedAt) ?? crossedDate,
          proofNote: safeProofNote,
          captainNote: null,
        };
      }
    }

    if (derivedStatus === 'pending') {
      const claimedAt =
        sanitizeOptionalIsoTimestamp(item?.claimedAt) ?? getNowIsoTimestamp();
      return {
        id: expectedId,
        text,
        crossedOff: false,
        crossedDate: null,
        status: 'pending',
        claimedAt,
        confirmedAt: null,
        proofNote: safeProofNote,
        captainNote: null,
      };
    }

    return {
      id: expectedId,
      text,
      crossedOff: false,
      crossedDate: null,
      status: 'open',
      claimedAt: null,
      confirmedAt: null,
      proofNote: null,
      captainNote: safeCaptainNote,
    };
  });
}

function mapRoom(code: string, data: DocumentData): Room {
  return {
    code,
    name: typeof data.name === 'string' ? data.name : '',
    createdAt: data.createdAt ?? null,
    adminPin: typeof data.adminPin === 'string' ? data.adminPin : '',
    locked: Boolean(data.locked),
    creatorUserId: sanitizeOptionalUserId(data.creatorUserId),
    squareCount: normalizeSquareCount(data.squareCount),
    revealBoardsEarly: Boolean(data.revealBoardsEarly),
    wallRevealPosted: Boolean(data.wallRevealPosted),
  };
}

function mapPlayer(id: string, data: DocumentData): Player {
  const rawGuesses = Array.isArray(data.guesses) ? data.guesses : createEmptyGuesses();
  const mappedLength =
    rawGuesses.length >= LIMITS.SQUARE_COUNT_MIN && rawGuesses.length <= LIMITS.SQUARE_COUNT_MAX
      ? rawGuesses.length
      : LIMITS.SQUARE_COUNT_DEFAULT;
  const guesses: Guess[] = getSquareIdsForCount(mappedLength).map((expectedId, idx) => {
    const item = rawGuesses[idx] as Partial<Guess> | undefined;
    const crossedOff = Boolean(item?.crossedOff);
    const status = getGuessStatus({ status: item?.status, crossedOff });
    return {
      id: typeof item?.id === 'string' ? item.id : expectedId,
      text: typeof item?.text === 'string' ? item.text : '',
      crossedOff: status === 'confirmed',
      crossedDate:
        status === 'confirmed' && typeof item?.crossedDate === 'string'
          ? item.crossedDate
          : null,
      status,
      claimedAt: typeof item?.claimedAt === 'string' ? item.claimedAt : null,
      confirmedAt: typeof item?.confirmedAt === 'string' ? item.confirmedAt : null,
      proofNote: typeof item?.proofNote === 'string' ? item.proofNote : null,
      captainNote: typeof item?.captainNote === 'string' ? item.captainNote : null,
    };
  });
  const status: PlayerStatus =
    data.status === 'approved' || data.status === 'rejected' ? data.status : 'pending';
  const isCoordinator = data.role === 'coordinator' || Boolean(data.isCoordinator);
  const role: PlayerRole = isCoordinator ? 'coordinator' : 'member';
  const boardLocked = Boolean(data.boardLocked);
  const boardStatus: BoardStatus =
    data.boardStatus === 'draft' || data.boardStatus === 'locked' || data.boardStatus === 'rejected'
      ? data.boardStatus
      : boardLocked
        ? 'locked'
        : 'draft';
  const rejectionReason =
    typeof data.rejectionReason === 'string' && data.rejectionReason.trim().length > 0
      ? data.rejectionReason.trim().slice(0, LIMITS.REJECTION_REASON_MAX)
      : null;

  return {
    id,
    name: typeof data.name === 'string' ? data.name : '',
    email: typeof data.email === 'string' ? data.email : '',
    status,
    role,
    createdAt: data.createdAt ?? null,
    guesses,
    photoUrl: isSafePhotoUrl(data.photoUrl) ? data.photoUrl : null,
    isCoordinator,
    userId: sanitizeOptionalUserId(data.userId),
    boardLocked,
    boardStatus,
    rejectionReason,
    rejectedAt: data.rejectedAt ?? null,
    factCheckFlags: sanitizeFactCheckFlags(data.factCheckFlags),
  };
}

function membershipPriority(player: Player): number {
  if (player.isCoordinator || player.role === 'coordinator') return 0;
  if (player.status === 'approved') return 1;
  if (player.status === 'pending') return 2;
  return 3;
}

export interface CreateRoomInput {
  groupName: string;
  adminPin: string;
  creatorName: string;
  creatorEmail?: string;
  creatorPhotoUrl?: string | null;
  creatorUserId?: string | null;
  squareCount?: number;
}

export async function createRoom(
  input: CreateRoomInput,
): Promise<{ room: Room; player: Player }> {
  const database = requireDb();
  const cleanGroupName = input.groupName.trim().slice(0, LIMITS.ROOM_NAME_MAX);
  const cleanPin = input.adminPin.trim();
  const cleanCreatorName = input.creatorName.trim().slice(0, LIMITS.PLAYER_NAME_MAX);
  const cleanCreatorEmail = (input.creatorEmail ?? '')
    .trim()
    .toLowerCase()
    .slice(0, LIMITS.PLAYER_EMAIL_MAX);
  const cleanPhotoUrl = isSafePhotoUrl(input.creatorPhotoUrl) ? input.creatorPhotoUrl : null;
  const cleanCreatorUserId = sanitizeOptionalUserId(input.creatorUserId);
  const cleanSquareCount = normalizeSquareCount(input.squareCount);

  if (!cleanGroupName) {
    throw new Error('Please enter a group name.');
  }
  if (!LIMITS.ADMIN_PIN_PATTERN.test(cleanPin)) {
    throw new Error('Admin PIN must be exactly 4 digits.');
  }
  if (!cleanCreatorName) {
    throw new Error('Please enter your name.');
  }

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const code = generateRoomCode();
    const path = `rooms/${code}`;
    const roomRef = doc(database, 'rooms', code);
    const playerId = generatePlayerId();
    const playerRef = doc(database, 'rooms', code, 'players', playerId);
    const guesses = createEmptyGuesses(cleanSquareCount);

    try {
      const existingSnap = await getDoc(roomRef);
      if (existingSnap.exists()) continue;

      const batch = writeBatch(database);
      batch.set(roomRef, {
        name: cleanGroupName,
        createdAt: serverTimestamp(),
        adminPin: cleanPin,
        locked: false,
        creatorUserId: cleanCreatorUserId,
        squareCount: cleanSquareCount,
      });
      batch.set(playerRef, {
        name: cleanCreatorName,
        email: cleanCreatorEmail,
        status: 'approved',
        role: 'coordinator',
        isCoordinator: true,
        userId: cleanCreatorUserId,
        createdAt: serverTimestamp(),
        guesses,
        photoUrl: cleanPhotoUrl,
        boardLocked: false,
        boardStatus: 'draft',
        rejectionReason: null,
        rejectedAt: null,
      });
      await batch.commit();

      return {
        room: {
          code,
          name: cleanGroupName,
          createdAt: null,
          adminPin: cleanPin,
          locked: false,
          creatorUserId: cleanCreatorUserId,
          squareCount: cleanSquareCount,
        },
        player: {
          id: playerId,
          name: cleanCreatorName,
          email: cleanCreatorEmail,
          status: 'approved',
          role: 'coordinator',
          isCoordinator: true,
          userId: cleanCreatorUserId,
          createdAt: null,
          guesses,
          photoUrl: cleanPhotoUrl,
          boardLocked: false,
          boardStatus: 'draft',
          rejectionReason: null,
          rejectedAt: null,
        },
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  throw new Error('Could not reserve a unique room code. Please try again.');
}

export async function fetchRoom(roomCode: string): Promise<Room | null> {
  const database = requireDb();
  if (!LIMITS.ROOM_CODE_PATTERN.test(roomCode)) return null;
  const path = `rooms/${roomCode}`;
  try {
    const snap = await getDoc(doc(database, 'rooms', roomCode));
    if (!snap.exists()) return null;
    return mapRoom(snap.id, snap.data());
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchPlayer(roomCode: string, playerId: string): Promise<Player | null> {
  const database = requireDb();
  if (!LIMITS.ROOM_CODE_PATTERN.test(roomCode) || !LIMITS.PLAYER_ID_PATTERN.test(playerId)) {
    return null;
  }
  const path = `rooms/${roomCode}/players/${playerId}`;
  try {
    const snap = await getDoc(doc(database, 'rooms', roomCode, 'players', playerId));
    if (!snap.exists()) return null;
    return mapPlayer(snap.id, snap.data());
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeRoom(
  roomCode: string,
  onData: (room: Room | null) => void,
  onError: (error: unknown) => void,
): Unsubscribe {
  const database = requireDb();
  const path = `rooms/${roomCode}`;
  return onSnapshot(
    doc(database, 'rooms', roomCode),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(mapRoom(snap.id, snap.data()));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped);
      }
    },
  );
}

export async function setRoomLocked(roomCode: string, locked: boolean): Promise<void> {
  const database = requireDb();
  const path = `rooms/${roomCode}`;
  try {
    await updateDoc(doc(database, 'rooms', roomCode), { locked });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setRoomRevealBoardsEarly(
  roomCode: string,
  revealBoardsEarly: boolean,
): Promise<void> {
  const database = requireDb();
  const path = `rooms/${roomCode}`;
  try {
    await updateDoc(doc(database, 'rooms', roomCode), {
      revealBoardsEarly: Boolean(revealBoardsEarly),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function postWallRevealMessageOnce(roomCode: string): Promise<boolean> {
  const database = requireDb();
  if (!LIMITS.ROOM_CODE_PATTERN.test(roomCode)) return false;
  const roomRef = doc(database, 'rooms', roomCode);
  const messageId = 'wall-reveal-msg';
  const msgRef = doc(database, 'rooms', roomCode, 'messages', messageId);
  try {
    return await runTransaction(database, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return false;
      if (snap.data().wallRevealPosted === true) return false;
      tx.update(roomRef, { wallRevealPosted: true });
      tx.set(msgRef, {
        type: 'system',
        authorName: '2027 Bingo',
        authorAvatar: null,
        playerId: null,
        text: WALL_REVEAL_BANTER_TEXT,
        quoteText: null,
        createdAt: serverTimestamp(),
      });
      return true;
    });
  } catch (err) {
    console.error('Failed to post Group Wall reveal announcement:', err);
    return false;
  }
}

export async function updateRoomSquareCount(
  roomCode: string,
  nextSquareCount: number,
  playersToTrim: Player[] = [],
): Promise<void> {
  const database = requireDb();
  const cleanCount = normalizeSquareCount(nextSquareCount);
  const path = `rooms/${roomCode}`;
  const keptIds = new Set(getSquareIdsForCount(cleanCount));
  try {
    const batch = writeBatch(database);
    batch.update(doc(database, 'rooms', roomCode), { squareCount: cleanCount });
    for (const player of playersToTrim) {
      if (player.guesses.length > cleanCount) {
        const trimmedGuesses = sanitizeGuesses(player.guesses.slice(0, cleanCount), cleanCount);
        const trimmedFlags = sanitizeFactCheckFlags(player.factCheckFlags).filter((f) =>
          keptIds.has(f.squareId),
        );
        batch.update(doc(database, 'rooms', roomCode, 'players', player.id), {
          guesses: trimmedGuesses,
          factCheckFlags: trimmedFlags,
        });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function findPlayerByUserId(
  roomCode: string,
  userId: string,
): Promise<Player | null> {
  const database = requireDb();
  const cleanUserId = sanitizeOptionalUserId(userId);
  if (!cleanUserId || !LIMITS.ROOM_CODE_PATTERN.test(roomCode)) return null;
  const path = `rooms/${roomCode}/players`;
  try {
    const q = query(
      collection(database, 'rooms', roomCode, 'players'),
      where('userId', '==', cleanUserId),
      limit(5),
    );
    const snapshot = await getDocs(q);
    if (snapshot.empty) return null;
    const players = snapshot.docs.map((d) => mapPlayer(d.id, d.data()));
    players.sort((a, b) => membershipPriority(a) - membershipPriority(b));
    return players[0] ?? null;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchApprovedPlayers(roomCode: string): Promise<Player[]> {
  const database = requireDb();
  if (!LIMITS.ROOM_CODE_PATTERN.test(roomCode)) return [];
  const path = `rooms/${roomCode}/players`;
  try {
    const q = query(
      collection(database, 'rooms', roomCode, 'players'),
      where('status', '==', 'approved'),
      limit(LIMITS.MAX_PLAYERS_QUERY),
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => mapPlayer(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface JoinRoomInput {
  name: string;
  email: string;
  photoUrl?: string | null;
  userId?: string | null;
  squareCount?: number;
}

export async function joinRoom(
  roomCode: string,
  input: JoinRoomInput,
): Promise<{ player: Player; alreadyExisted: boolean }> {
  const database = requireDb();
  const cleanName = input.name.trim().slice(0, LIMITS.PLAYER_NAME_MAX);
  const cleanEmail = input.email.trim().toLowerCase().slice(0, LIMITS.PLAYER_EMAIL_MAX);
  const cleanPhotoUrl = isSafePhotoUrl(input.photoUrl) ? input.photoUrl : null;
  const cleanUserId = sanitizeOptionalUserId(input.userId);
  const cleanSquareCount = normalizeSquareCount(input.squareCount);

  if (!cleanName) {
    throw new Error('Please enter your name.');
  }

  if (cleanUserId) {
    const existing = await findPlayerByUserId(roomCode, cleanUserId);
    if (existing) {
      return { player: existing, alreadyExisted: true };
    }
  }

  const playerId = generatePlayerId();
  const guesses = createEmptyGuesses(cleanSquareCount);
  const path = `rooms/${roomCode}/players/${playerId}`;

  try {
    await setDoc(doc(database, 'rooms', roomCode, 'players', playerId), {
      name: cleanName,
      email: cleanEmail,
      status: 'pending',
      role: 'member',
      isCoordinator: false,
      userId: cleanUserId,
      createdAt: serverTimestamp(),
      guesses,
      photoUrl: cleanPhotoUrl,
      boardLocked: false,
      boardStatus: 'draft',
      rejectionReason: null,
      rejectedAt: null,
    });

    return {
      alreadyExisted: false,
      player: {
        id: playerId,
        name: cleanName,
        email: cleanEmail,
        status: 'pending',
        role: 'member',
        isCoordinator: false,
        userId: cleanUserId,
        createdAt: null,
        guesses,
        photoUrl: cleanPhotoUrl,
        boardLocked: false,
        boardStatus: 'draft',
        rejectionReason: null,
        rejectedAt: null,
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribePlayer(
  roomCode: string,
  playerId: string,
  onData: (player: Player | null) => void,
  onError: (error: unknown) => void,
): Unsubscribe {
  const database = requireDb();
  const path = `rooms/${roomCode}/players/${playerId}`;
  return onSnapshot(
    doc(database, 'rooms', roomCode, 'players', playerId),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(mapPlayer(snap.id, snap.data()));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped);
      }
    },
  );
}

export function subscribePlayersByStatus(
  roomCode: string,
  status: PlayerStatus,
  onData: (players: Player[]) => void,
  onError: (error: unknown) => void,
): Unsubscribe {
  const database = requireDb();
  const path = `rooms/${roomCode}/players`;
  const q = query(
    collection(database, 'rooms', roomCode, 'players'),
    where('status', '==', status),
    limit(LIMITS.MAX_PLAYERS_QUERY),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map((d) => mapPlayer(d.id, d.data())));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped);
      }
    },
  );
}

export async function updatePlayerGuesses(
  roomCode: string,
  playerId: string,
  guesses: Guess[],
): Promise<void> {
  const database = requireDb();
  const path = `rooms/${roomCode}/players/${playerId}`;
  const cleanGuesses = sanitizeGuesses(guesses);
  try {
    await updateDoc(doc(database, 'rooms', roomCode, 'players', playerId), {
      guesses: cleanGuesses,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function submitSquareClaim(
  roomCode: string,
  player: Player,
  squareIndex: number,
  proofNote: string,
): Promise<Guess[]> {
  const target = player.guesses[squareIndex];
  if (!target || !target.text.trim()) {
    throw new Error('Add a prediction before claiming a bingo.');
  }
  const cleanProof = sanitizeOptionalNote(proofNote, LIMITS.PROOF_NOTE_MAX);
  const nextGuesses = player.guesses.map((g, i) =>
    i === squareIndex
      ? {
          ...g,
          status: 'pending' as const,
          crossedOff: false,
          crossedDate: null,
          claimedAt: getNowIsoTimestamp(),
          confirmedAt: null,
          proofNote: cleanProof,
          captainNote: null,
        }
      : g,
  );
  await updatePlayerGuesses(roomCode, player.id, nextGuesses);
  return nextGuesses;
}

export async function withdrawSquareClaim(
  roomCode: string,
  player: Player,
  squareIndex: number,
): Promise<Guess[]> {
  const nextGuesses = player.guesses.map((g, i) =>
    i === squareIndex
      ? {
          ...g,
          status: 'open' as const,
          crossedOff: false,
          crossedDate: null,
          claimedAt: null,
          confirmedAt: null,
          proofNote: null,
          captainNote: null,
        }
      : g,
  );
  await updatePlayerGuesses(roomCode, player.id, nextGuesses);
  return nextGuesses;
}

export async function confirmBingoSquare(
  roomCode: string,
  player: Player,
  squareIndex: number,
  proofNote?: string,
): Promise<Guess[]> {
  const target = player.guesses[squareIndex];
  if (!target || !target.text.trim()) {
    throw new Error('Cannot confirm an empty square.');
  }
  const nowIso = getNowIsoTimestamp();
  const hasProofArg = proofNote !== undefined;
  const cleanProof = hasProofArg ? sanitizeOptionalNote(proofNote, LIMITS.PROOF_NOTE_MAX) : null;
  const nextGuesses = player.guesses.map((g, i) =>
    i === squareIndex
      ? {
          ...g,
          status: 'confirmed' as const,
          crossedOff: true,
          crossedDate: getTodayIsoDate(),
          claimedAt: g.claimedAt ?? nowIso,
          confirmedAt: nowIso,
          proofNote: hasProofArg ? (cleanProof ?? g.proofNote ?? null) : (g.proofNote ?? null),
          captainNote: null,
        }
      : g,
  );
  await updatePlayerGuesses(roomCode, player.id, nextGuesses);
  void postSystemBanterMessage(
    roomCode,
    `🎉 ${player.name} got a Bingo: ${target.text.trim()}`,
    player.id,
  );
  return nextGuesses;
}

export async function returnSquareToOpen(
  roomCode: string,
  player: Player,
  squareIndex: number,
  reasonNote?: string,
): Promise<Guess[]> {
  const cleanNote = sanitizeOptionalNote(reasonNote, LIMITS.CAPTAIN_NOTE_MAX);
  const nextGuesses = player.guesses.map((g, i) =>
    i === squareIndex
      ? {
          ...g,
          status: 'open' as const,
          crossedOff: false,
          crossedDate: null,
          claimedAt: null,
          confirmedAt: null,
          proofNote: null,
          captainNote: cleanNote,
        }
      : g,
  );
  await updatePlayerGuesses(roomCode, player.id, nextGuesses);
  return nextGuesses;
}

export async function submitPlayerBoard(
  roomCode: string,
  playerId: string,
  guesses: Guess[],
  factCheckFlags: FactCheckFlag[] = [],
  expectedSquareCount?: number,
  playerName?: string,
): Promise<void> {
  const database = requireDb();
  const path = `rooms/${roomCode}/players/${playerId}`;
  const targetCount = normalizeSquareCount(expectedSquareCount ?? guesses.length);
  const cleanGuesses = sanitizeGuesses(guesses, targetCount);
  if (cleanGuesses.some((g) => g.text.length === 0)) {
    throw new Error(`Fill in all ${targetCount} predictions before submitting your board.`);
  }
  const cleanFlags = sanitizeFactCheckFlags(factCheckFlags);
  try {
    await updateDoc(doc(database, 'rooms', roomCode, 'players', playerId), {
      guesses: cleanGuesses,
      boardLocked: true,
      boardStatus: 'locked',
      rejectionReason: null,
      rejectedAt: null,
      factCheckFlags: cleanFlags,
    });
    const cleanName = playerName?.trim();
    if (cleanName) {
      void postSystemBanterMessage(
        roomCode,
        `🔒 ${cleanName} locked in their 2027 board`,
        playerId,
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setPlayerBoardLocked(
  roomCode: string,
  playerId: string,
  boardLocked: boolean,
): Promise<void> {
  const database = requireDb();
  const path = `rooms/${roomCode}/players/${playerId}`;
  try {
    if (!boardLocked) {
      await updateDoc(doc(database, 'rooms', roomCode, 'players', playerId), {
        boardLocked: false,
        boardStatus: 'draft',
        rejectionReason: null,
        rejectedAt: null,
        factCheckFlags: [],
      });
    } else {
      await updateDoc(doc(database, 'rooms', roomCode, 'players', playerId), {
        boardLocked: true,
        boardStatus: 'locked',
        rejectionReason: null,
        rejectedAt: null,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function rejectPlayerBoard(
  roomCode: string,
  playerId: string,
  reason: string,
  playerName?: string,
): Promise<string> {
  const database = requireDb();
  const path = `rooms/${roomCode}/players/${playerId}`;
  const cleanReason = reason.trim().slice(0, LIMITS.REJECTION_REASON_MAX);
  if (!cleanReason) {
    throw new Error('Please add a short reason so the player knows what to fix.');
  }
  try {
    await updateDoc(doc(database, 'rooms', roomCode, 'players', playerId), {
      boardLocked: false,
      boardStatus: 'rejected',
      rejectionReason: cleanReason,
      rejectedAt: serverTimestamp(),
      factCheckFlags: [],
    });
    const cleanName = playerName?.trim();
    if (cleanName) {
      void postSystemBanterMessage(
        roomCode,
        `↩️ ${cleanName}'s board was sent back for a tweak`,
        playerId,
      );
    }
    return cleanReason;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updatePlayerPhoto(
  roomCode: string,
  playerId: string,
  photoUrl: string | null,
): Promise<void> {
  const database = requireDb();
  const path = `rooms/${roomCode}/players/${playerId}`;
  const cleanPhotoUrl = isSafePhotoUrl(photoUrl) ? photoUrl : null;
  try {
    await updateDoc(doc(database, 'rooms', roomCode, 'players', playerId), {
      photoUrl: cleanPhotoUrl,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updatePlayerProfile(
  roomCode: string,
  playerId: string,
  profile: ProfileDraft,
): Promise<void> {
  const database = requireDb();
  const cleanName = profile.name.trim().slice(0, LIMITS.PLAYER_NAME_MAX);
  const cleanEmail = profile.email.trim().toLowerCase().slice(0, LIMITS.PLAYER_EMAIL_MAX);
  const cleanPhotoUrl = isSafePhotoUrl(profile.photoUrl) ? profile.photoUrl : null;
  if (!cleanName) {
    throw new Error('Please enter a name.');
  }
  const path = `rooms/${roomCode}/players/${playerId}`;
  try {
    await updateDoc(doc(database, 'rooms', roomCode, 'players', playerId), {
      name: cleanName,
      email: cleanEmail,
      photoUrl: cleanPhotoUrl,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function resubmitRejectedApplication(
  roomCode: string,
  playerId: string,
  profile: ProfileDraft,
): Promise<void> {
  const database = requireDb();
  const cleanName = profile.name.trim().slice(0, LIMITS.PLAYER_NAME_MAX);
  const cleanEmail = profile.email.trim().toLowerCase().slice(0, LIMITS.PLAYER_EMAIL_MAX);
  const cleanPhotoUrl = isSafePhotoUrl(profile.photoUrl) ? profile.photoUrl : null;
  if (!cleanName) {
    throw new Error('Please enter your name.');
  }
  const path = `rooms/${roomCode}/players/${playerId}`;
  try {
    await updateDoc(doc(database, 'rooms', roomCode, 'players', playerId), {
      name: cleanName,
      email: cleanEmail,
      photoUrl: cleanPhotoUrl,
      status: 'pending',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function linkPlayerToUser(
  roomCode: string,
  playerId: string,
  userId: string,
): Promise<void> {
  const database = requireDb();
  const cleanUserId = sanitizeOptionalUserId(userId);
  if (!cleanUserId) return;
  const path = `rooms/${roomCode}/players/${playerId}`;
  try {
    await updateDoc(doc(database, 'rooms', roomCode, 'players', playerId), {
      userId: cleanUserId,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setPlayerStatus(
  roomCode: string,
  playerId: string,
  status: PlayerStatus,
): Promise<void> {
  const database = requireDb();
  const path = `rooms/${roomCode}/players/${playerId}`;
  try {
    await updateDoc(doc(database, 'rooms', roomCode, 'players', playerId), { status });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function restoreCoordinatorPlayer(
  roomCode: string,
  playerId: string,
  promoteRole: boolean,
): Promise<void> {
  const database = requireDb();
  const path = `rooms/${roomCode}/players/${playerId}`;
  try {
    if (promoteRole) {
      await updateDoc(doc(database, 'rooms', roomCode, 'players', playerId), {
        status: 'approved',
        isCoordinator: true,
        role: 'coordinator',
      });
    } else {
      await updateDoc(doc(database, 'rooms', roomCode, 'players', playerId), {
        status: 'approved',
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removePlayer(roomCode: string, playerId: string): Promise<void> {
  const database = requireDb();
  const path = `rooms/${roomCode}/players/${playerId}`;
  try {
    await deleteDoc(doc(database, 'rooms', roomCode, 'players', playerId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function mapBanterMessage(id: string, data: DocumentData): BanterMessage {
  const rawType = data.type;
  const type: BanterMessageType =
    rawType === 'system' || rawType === 'dispute' ? rawType : 'chat';
  const rawPlayerId = typeof data.playerId === 'string' ? data.playerId.trim() : null;
  const playerId = rawPlayerId && LIMITS.PLAYER_ID_PATTERN.test(rawPlayerId) ? rawPlayerId : null;
  const rawQuote = typeof data.quoteText === 'string' ? data.quoteText.trim() : '';
  return {
    id,
    type,
    authorName:
      typeof data.authorName === 'string' && data.authorName.trim()
        ? data.authorName.trim().slice(0, LIMITS.PLAYER_NAME_MAX)
        : type === 'system'
          ? '2027 Bingo'
          : 'Player',
    authorAvatar: isSafePhotoUrl(data.authorAvatar) ? data.authorAvatar : null,
    playerId,
    text: typeof data.text === 'string' ? data.text.trim().slice(0, LIMITS.MESSAGE_TEXT_MAX) : '',
    quoteText: rawQuote ? rawQuote.slice(0, LIMITS.QUOTE_TEXT_MAX) : null,
    createdAt: data.createdAt ?? null,
  };
}

export function subscribeBanterMessages(
  roomCode: string,
  onData: (messages: BanterMessage[]) => void,
  onError: (error: unknown) => void,
): Unsubscribe {
  const database = requireDb();
  const path = `rooms/${roomCode}/messages`;
  const q = query(
    collection(database, 'rooms', roomCode, 'messages'),
    where('type', 'in', ['chat', 'system', 'dispute']),
    limit(LIMITS.MAX_MESSAGES_QUERY),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => mapBanterMessage(d.id, d.data()));
      items.sort((a, b) => {
        const aMs = a.createdAt ? a.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
        const bMs = b.createdAt ? b.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
        if (aMs !== bMs) return aMs - bMs;
        return a.id.localeCompare(b.id);
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped);
      }
    },
  );
}

export interface PostBanterMessageInput {
  type: BanterMessageType;
  authorName: string;
  authorAvatar?: string | null;
  playerId: string | null;
  text: string;
  quoteText?: string | null;
}

export async function postBanterMessage(
  roomCode: string,
  input: PostBanterMessageInput,
): Promise<string> {
  const database = requireDb();
  const cleanText = input.text.trim().slice(0, LIMITS.MESSAGE_TEXT_MAX);
  if (!cleanText) {
    throw new Error('Write a message before sending.');
  }
  const cleanAuthor =
    input.authorName.trim().slice(0, LIMITS.PLAYER_NAME_MAX) ||
    (input.type === 'system' ? '2027 Bingo' : 'Player');
  const cleanAvatar = isSafePhotoUrl(input.authorAvatar) ? input.authorAvatar : null;
  const rawPlayerId = typeof input.playerId === 'string' ? input.playerId.trim() : null;
  const cleanPlayerId =
    rawPlayerId && LIMITS.PLAYER_ID_PATTERN.test(rawPlayerId) ? rawPlayerId : null;
  const rawQuote = typeof input.quoteText === 'string' ? input.quoteText.trim() : '';
  const cleanQuote = rawQuote ? rawQuote.slice(0, LIMITS.QUOTE_TEXT_MAX) : null;
  const messageId = generatePlayerId();
  const path = `rooms/${roomCode}/messages/${messageId}`;

  try {
    await setDoc(doc(database, 'rooms', roomCode, 'messages', messageId), {
      type: input.type,
      authorName: cleanAuthor,
      authorAvatar: cleanAvatar,
      playerId: cleanPlayerId,
      text: cleanText,
      quoteText: cleanQuote,
      createdAt: serverTimestamp(),
    });
    return messageId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function postSystemBanterMessage(
  roomCode: string,
  text: string,
  playerId: string | null = null,
): Promise<void> {
  if (!LIMITS.ROOM_CODE_PATTERN.test(roomCode)) return;
  const cleanText = text.trim().slice(0, LIMITS.MESSAGE_TEXT_MAX);
  if (!cleanText) return;
  try {
    await postBanterMessage(roomCode, {
      type: 'system',
      authorName: '2027 Bingo',
      authorAvatar: null,
      playerId,
      text: cleanText,
      quoteText: null,
    });
  } catch (err) {
    // System activity notifications should never block core Bingo/board actions.
    console.error('Failed to post system banter notification:', err);
  }
}

export async function deleteBanterMessage(
  roomCode: string,
  messageId: string,
): Promise<void> {
  const database = requireDb();
  const path = `rooms/${roomCode}/messages/${messageId}`;
  try {
    await deleteDoc(doc(database, 'rooms', roomCode, 'messages', messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
