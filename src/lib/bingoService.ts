import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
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
  type Guess,
  type Player,
  type PlayerRole,
  type PlayerStatus,
  type ProfileDraft,
  type Room,
} from '../types/bingo';
import { db, handleFirestoreError, OperationType } from './firebase';
import { createEmptyGuesses, generatePlayerId, generateRoomCode, isSafePhotoUrl } from './utils';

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

function sanitizeGuesses(guesses: Guess[]): Guess[] {
  return SQUARE_IDS.map((expectedId, index) => {
    const item = guesses[index];
    const text = (item?.text ?? '').trim().slice(0, LIMITS.GUESS_TEXT_MAX);
    const crossedOff = Boolean(item?.crossedOff);
    const crossedDate =
      crossedOff && item?.crossedDate && LIMITS.ISO_DATE_PATTERN.test(item.crossedDate)
        ? item.crossedDate
        : null;
    const isCrossed = crossedOff && crossedDate !== null && text.length > 0;
    return {
      id: expectedId,
      text,
      crossedOff: isCrossed,
      crossedDate: isCrossed ? crossedDate : null,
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
  };
}

function mapPlayer(id: string, data: DocumentData): Player {
  const rawGuesses = Array.isArray(data.guesses) ? data.guesses : createEmptyGuesses();
  const guesses: Guess[] = SQUARE_IDS.map((expectedId, idx) => {
    const item = rawGuesses[idx] as Partial<Guess> | undefined;
    return {
      id: typeof item?.id === 'string' ? item.id : expectedId,
      text: typeof item?.text === 'string' ? item.text : '',
      crossedOff: Boolean(item?.crossedOff),
      crossedDate: typeof item?.crossedDate === 'string' ? item.crossedDate : null,
    };
  });
  const status: PlayerStatus =
    data.status === 'approved' || data.status === 'rejected' ? data.status : 'pending';
  const isCoordinator = data.role === 'coordinator' || Boolean(data.isCoordinator);
  const role: PlayerRole = isCoordinator ? 'coordinator' : 'member';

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
    boardLocked: Boolean(data.boardLocked),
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
    const guesses = createEmptyGuesses();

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

export interface JoinRoomInput {
  name: string;
  email: string;
  photoUrl?: string | null;
  userId?: string | null;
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
  const guesses = createEmptyGuesses();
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

export async function submitPlayerBoard(
  roomCode: string,
  playerId: string,
  guesses: Guess[],
): Promise<void> {
  const database = requireDb();
  const path = `rooms/${roomCode}/players/${playerId}`;
  const cleanGuesses = sanitizeGuesses(guesses);
  if (cleanGuesses.some((g) => g.text.length === 0)) {
    throw new Error('Fill in all 6 predictions before submitting your board.');
  }
  try {
    await updateDoc(doc(database, 'rooms', roomCode, 'players', playerId), {
      guesses: cleanGuesses,
      boardLocked: true,
    });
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
    await updateDoc(doc(database, 'rooms', roomCode, 'players', playerId), { boardLocked });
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
