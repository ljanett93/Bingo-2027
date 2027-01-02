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
  type AdminHubGroupSummary,
  type AdminHubItem,
  type AdminHubSummary,
  type BanterMessage,
  type BanterMessageType,
  type BingoWatchScanResponse,
  type BoardStatus,
  type CoAdminPowers,
  type Dispute,
  type DisputeKind,
  type DisputeMessage,
  type DisputeOutcome,
  type DisputeSource,
  type DisputeStatus,
  type DisputeVoteChoice,
  type FactCheckFlag,
  type Guess,
  type NotificationPreferences,
  type Player,
  type PlayerRole,
  type PlayerStatus,
  type PossibleHit,
  type PossibleHitStatus,
  type ProfileDraft,
  type RecentGroup,
  type Room,
  type SquareReviewStatus,
} from '../types/bingo';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  CANONICAL_APP_ORIGIN,
  createEmptyGuesses,
  DEFAULT_POSSIBLE_HIT_SNOOZE_MS,
  generatePlayerId,
  generateRoomCode,
  getCoAdminPowersForRoom,
  getDefaultFinishAtForYear,
  getDisputeKindLabel,
  getGuessReviewStatus,
  getGuessStatus,
  getNowIsoTimestamp,
  getPlayerBoardStage,
  getSquareIdsForCount,
  getTodayIsoDate,
  hashEmailForPreferences,
  isActiveViceCaptain,
  isCoordinatorPlayer,
  isPlayerBoardAwaitingReview,
  isPlayerBoardSubmitted,
  isPossibleHitHiddenLocally,
  isSafePhotoUrl,
  normalizeCoAdminPowers,
  normalizeExternalSourceUrl,
  normalizeFinishAt,
  normalizeGuessesForCount,
  normalizeNotificationPreferences,
  normalizeOptionalDateTime,
  normalizeSeasonYear,
  normalizeSquareCount,
  readCoordinatorUnlocked,
  summarizeBoardReview,
  tallyDisputeVotes,
  WALL_REVEAL_BANTER_TEXT,
  writePossibleHitDismissedLocal,
  writePossibleHitSnoozedLocal,
} from './utils';
import {
  buildCaptainOutboxDocId,
  buildSubmissionReminderOutboxDocId,
  computePendingCaptainCounts,
  countFilledSquaresSimple,
  findUnsubmittedApprovedPlayersWithEmail,
  formatDateTimeLabel,
  formatPendingActionsSummary,
  getTodayUtcIsoDate,
  isBasicValidEmail,
  resolveActiveLeaderForEmail,
} from './emailHelpers';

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
    const safeReviewNote = sanitizeOptionalNote(item?.reviewNote, LIMITS.CAPTAIN_NOTE_MAX);
    const safePlayerReply = sanitizeOptionalNote(item?.playerReply, LIMITS.CAPTAIN_NOTE_MAX);
    const hasExplicitReviewStatus =
      item?.reviewStatus === 'pending' ||
      item?.reviewStatus === 'approved' ||
      item?.reviewStatus === 'rejected' ||
      item?.reviewStatus === 'queried' ||
      item?.reviewStatus === 'tribunal';
    const reviewFields = hasExplicitReviewStatus
      ? {
          reviewStatus: item.reviewStatus as SquareReviewStatus,
          reviewNote:
            item.reviewStatus === 'rejected' || item.reviewStatus === 'queried'
              ? safeReviewNote
              : null,
          ...(safePlayerReply ? { playerReply: safePlayerReply } : {}),
        }
      : {};

    if (text.length === 0) {
      if (derivedStatus === 'replacement_required') {
        return {
          id: expectedId,
          text: '',
          crossedOff: false,
          crossedDate: null,
          status: 'replacement_required',
          claimedAt: null,
          confirmedAt: null,
          proofNote: null,
          captainNote: safeCaptainNote,
        };
      }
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
          ...reviewFields,
        };
      }
    }

    if (derivedStatus === 'pending' || derivedStatus === 'replacement_pending') {
      const claimedAt =
        sanitizeOptionalIsoTimestamp(item?.claimedAt) ?? getNowIsoTimestamp();
      return {
        id: expectedId,
        text,
        crossedOff: false,
        crossedDate: null,
        status: derivedStatus,
        claimedAt,
        confirmedAt: null,
        proofNote: safeProofNote,
        captainNote: null,
        ...reviewFields,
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
      ...reviewFields,
    };
  });
}

function sanitizeOptionalPlayerId(id: unknown): string | null {
  if (typeof id !== 'string') return null;
  const trimmed = id.trim();
  return LIMITS.PLAYER_ID_PATTERN.test(trimmed) ? trimmed : null;
}

function mapRoom(code: string, data: DocumentData): Room {
    const seasonYear = normalizeSeasonYear(data.seasonYear);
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
      captainId: sanitizeOptionalPlayerId(data.captainId),
      viceCaptainId: sanitizeOptionalPlayerId(data.viceCaptainId),
      delegatedToVice: Boolean(data.delegatedToVice),
      coAdminPowers: data.coAdminPowers
        ? normalizeCoAdminPowers(data.coAdminPowers as Partial<CoAdminPowers>)
        : undefined,
      finishAt: normalizeFinishAt(data.finishAt, seasonYear),
      startAt: normalizeOptionalDateTime(data.startAt),
      submissionDeadlineAt: normalizeOptionalDateTime(data.submissionDeadlineAt),
      gameFinalised: Boolean(data.gameFinalised),
      gameFinalisedAt: data.gameFinalisedAt ?? null,
      seasonYear,
      tribunalQuorum:
        typeof data.tribunalQuorum === 'number' &&
        Number.isInteger(data.tribunalQuorum) &&
        data.tribunalQuorum >= 1 &&
        data.tribunalQuorum <= 50
          ? data.tribunalQuorum
          : null,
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
    const reviewStatus =
      item?.reviewStatus === 'pending' ||
      item?.reviewStatus === 'approved' ||
      item?.reviewStatus === 'rejected' ||
      item?.reviewStatus === 'queried' ||
      item?.reviewStatus === 'tribunal'
        ? item.reviewStatus
        : undefined;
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
      reviewStatus,
      reviewNote: typeof item?.reviewNote === 'string' ? item.reviewNote : null,
      playerReply: typeof item?.playerReply === 'string' ? item.playerReply : null,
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
    captainApproved: data.captainApproved === true,
    captainApprovedAt: data.captainApprovedAt ?? null,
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
  seasonYear?: number;
  submissionDeadlineAt?: string | null;
  startAt?: string | null;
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
  const cleanSeasonYear = normalizeSeasonYear(input.seasonYear);
  const defaultFinishAt = getDefaultFinishAtForYear(cleanSeasonYear);
  const cleanStartAt = normalizeOptionalDateTime(input.startAt);
  const cleanSubmissionDeadlineAt = normalizeOptionalDateTime(input.submissionDeadlineAt);

  if (!cleanGroupName) {
    throw new Error('Please enter a group name.');
  }
  if (!LIMITS.ADMIN_PIN_PATTERN.test(cleanPin)) {
    throw new Error('Admin PIN must be exactly 4 digits.');
  }
  if (!cleanCreatorName) {
    throw new Error('Please enter your name.');
  }
  if (cleanCreatorEmail && !isBasicValidEmail(cleanCreatorEmail)) {
    throw new Error('Enter a valid email address, or leave it blank.');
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
        captainId: playerId,
        viceCaptainId: null,
        delegatedToVice: false,
        finishAt: defaultFinishAt,
        startAt: cleanStartAt,
        submissionDeadlineAt: cleanSubmissionDeadlineAt,
        gameFinalised: false,
        gameFinalisedAt: null,
        seasonYear: cleanSeasonYear,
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
        captainApproved: false,
        captainApprovedAt: null,
        rejectionReason: null,
        rejectedAt: null,
      });
      await batch.commit();

      void ensureWatchRoomSynced({
        code,
        name: cleanGroupName,
        seasonYear: cleanSeasonYear,
        gameFinalised: false,
      });

      return {
        room: {
          code,
          name: cleanGroupName,
          createdAt: null,
          adminPin: cleanPin,
          locked: false,
          creatorUserId: cleanCreatorUserId,
          squareCount: cleanSquareCount,
          captainId: playerId,
          viceCaptainId: null,
          delegatedToVice: false,
          finishAt: defaultFinishAt,
          startAt: cleanStartAt,
          submissionDeadlineAt: cleanSubmissionDeadlineAt,
          gameFinalised: false,
          gameFinalisedAt: null,
          seasonYear: cleanSeasonYear,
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
          captainApproved: false,
          captainApprovedAt: null,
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
        authorName: 'Bells Bingo',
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

export async function delegateToViceCaptain(
  roomCode: string,
  captainId: string | null,
  viceCaptainId: string,
  viceCaptainName?: string,
  powers?: CoAdminPowers,
): Promise<void> {
  const database = requireDb();
  const cleanViceId = sanitizeOptionalPlayerId(viceCaptainId);
  if (!cleanViceId) {
    throw new Error('Select a valid player to delegate Co-admin control.');
  }
  const cleanCaptainId = sanitizeOptionalPlayerId(captainId);
  const normalizedPowers = normalizeCoAdminPowers(powers);
  const path = `rooms/${roomCode}`;
  try {
    const payload: Record<string, unknown> = {
      viceCaptainId: cleanViceId,
      delegatedToVice: true,
      coAdminPowers: normalizedPowers,
    };
    if (cleanCaptainId) {
      payload.captainId = cleanCaptainId;
    }
    await updateDoc(doc(database, 'rooms', roomCode), payload);
    const cleanName = viceCaptainName?.trim();
    if (cleanName) {
      void postSystemBanterMessage(
        roomCode,
        `🛡️ ${cleanName} was appointed Co-admin.`,
        cleanViceId,
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCoAdminPowers(
  roomCode: string,
  powers: CoAdminPowers,
): Promise<void> {
  const database = requireDb();
  const path = `rooms/${roomCode}`;
  try {
    await updateDoc(doc(database, 'rooms', roomCode), {
      coAdminPowers: normalizeCoAdminPowers(powers),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function reclaimCaptainControl(
  roomCode: string,
  captainId?: string | null,
  captainName?: string,
): Promise<void> {
  const database = requireDb();
  const cleanCaptainId = sanitizeOptionalPlayerId(captainId);
  const path = `rooms/${roomCode}`;
  try {
    const payload: Record<string, unknown> = {
      viceCaptainId: null,
      delegatedToVice: false,
    };
    if (cleanCaptainId) {
      payload.captainId = cleanCaptainId;
    }
    await updateDoc(doc(database, 'rooms', roomCode), payload);
    const cleanName = captainName?.trim();
    void postSystemBanterMessage(
      roomCode,
      cleanName
        ? `🛡️ ${cleanName} reclaimed Group Admin control.`
        : '🛡️ The Group Admin reclaimed control.',
      cleanCaptainId,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateRoomFinishAt(
  roomCode: string,
  finishAt: string,
): Promise<string> {
  const database = requireDb();
  const cleanFinishAt = finishAt.trim();
  if (!LIMITS.FINISH_AT_PATTERN.test(cleanFinishAt)) {
    throw new Error('Choose a valid finish date and time.');
  }
  const path = `rooms/${roomCode}`;
  try {
    await updateDoc(doc(database, 'rooms', roomCode), {
      finishAt: cleanFinishAt,
    });
    return cleanFinishAt;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateRoomDates(
  roomCode: string,
  dates: {
    startAt?: string | null;
    submissionDeadlineAt?: string | null;
    finishAt?: string;
  },
): Promise<{
  startAt?: string | null;
  submissionDeadlineAt?: string | null;
  finishAt?: string;
}> {
  const database = requireDb();
  const payload: Record<string, string | null> = {};

  if (dates.startAt !== undefined) {
    const clean = dates.startAt === null || dates.startAt.trim() === ''
      ? null
      : dates.startAt.trim();
    if (clean !== null && !LIMITS.FINISH_AT_PATTERN.test(clean)) {
      throw new Error('Choose a valid start date and time.');
    }
    payload.startAt = clean;
  }

  if (dates.submissionDeadlineAt !== undefined) {
    const clean =
      dates.submissionDeadlineAt === null || dates.submissionDeadlineAt.trim() === ''
        ? null
        : dates.submissionDeadlineAt.trim();
    if (clean !== null && !LIMITS.FINISH_AT_PATTERN.test(clean)) {
      throw new Error('Choose a valid submission deadline date and time.');
    }
    payload.submissionDeadlineAt = clean;
  }

  if (dates.finishAt !== undefined) {
    const clean = dates.finishAt.trim();
    if (!LIMITS.FINISH_AT_PATTERN.test(clean)) {
      throw new Error('Choose a valid finish date and time.');
    }
    payload.finishAt = clean;
  }

  if (Object.keys(payload).length === 0) return {};

  const path = `rooms/${roomCode}`;
  try {
    await updateDoc(doc(database, 'rooms', roomCode), payload);
    return payload as {
      startAt?: string | null;
      submissionDeadlineAt?: string | null;
      finishAt?: string;
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function finaliseRoomGame(
  roomCode: string,
  announcementText?: string,
): Promise<void> {
  const database = requireDb();
  const path = `rooms/${roomCode}`;
  const roomRef = doc(database, 'rooms', roomCode);
  try {
    await runTransaction(database, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) {
        throw new Error('Group not found.');
      }
      if (snap.data().gameFinalised === true) {
        return;
      }
      tx.update(roomRef, {
        gameFinalised: true,
        gameFinalisedAt: serverTimestamp(),
      });
    });
    const text =
      announcementText?.trim() ||
      '🏆 All bingos are in! Final standings are now official.';
    void postSystemBanterMessage(roomCode, text, null);
    void syncWatchRoomByCode(roomCode);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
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
      status: 'approved',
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
        status: 'approved',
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
  void refreshCaptainPendingAlertByCode(roomCode);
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
  options?: { skipBanter?: boolean },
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
  if (!options?.skipBanter) {
    const sqNum = String(squareIndex + 1).padStart(2, '0');
    void postSystemBanterMessage(
      roomCode,
      `↩️ ${player.name}'s bingo claim on square ${sqNum} was sent back${
        cleanNote ? ` — ${cleanNote}` : ''
      }.`,
      player.id,
    );
  }
  return nextGuesses;
}

export async function bulkConfirmBingoClaims(
  roomCode: string,
  claims: Array<{ player: Player; squareIndex: number }>,
): Promise<number> {
  if (claims.length === 0) return 0;
  const database = requireDb();
  const path = `rooms/${roomCode}/players`;
  const nowIso = getNowIsoTimestamp();
  const todayIso = getTodayIsoDate();

  const grouped = new Map<string, { player: Player; indices: Set<number> }>();
  for (const claim of claims) {
    const target = claim.player.guesses[claim.squareIndex];
    if (!target || !target.text.trim()) continue;
    const existing = grouped.get(claim.player.id);
    if (existing) {
      existing.indices.add(claim.squareIndex);
    } else {
      grouped.set(claim.player.id, {
        player: claim.player,
        indices: new Set([claim.squareIndex]),
      });
    }
  }

  let totalUpdated = 0;
  const batch = writeBatch(database);
  for (const { player, indices } of grouped.values()) {
    const nextGuesses = player.guesses.map((g, i) => {
      if (!indices.has(i) || !g.text.trim()) return g;
      totalUpdated += 1;
      return {
        ...g,
        status: 'confirmed' as const,
        crossedOff: true,
        crossedDate: todayIso,
        claimedAt: g.claimedAt ?? nowIso,
        confirmedAt: nowIso,
        proofNote: g.proofNote ?? null,
        captainNote: null,
      };
    });
    batch.update(doc(database, 'rooms', roomCode, 'players', player.id), {
      guesses: sanitizeGuesses(nextGuesses),
    });
  }

  if (totalUpdated === 0) return 0;

  try {
    await batch.commit();
    void postSystemBanterMessage(
      roomCode,
      `🎉 Group Admin approved ${totalUpdated} pending bingo ${
        totalUpdated === 1 ? 'claim' : 'claims'
      }!`,
      null,
    );
    return totalUpdated;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function forceSquareReplacement(
  roomCode: string,
  player: Player,
  squareIndex: number,
  note?: string,
): Promise<Guess[]> {
  const cleanNote =
    sanitizeOptionalNote(note, LIMITS.CAPTAIN_NOTE_MAX) ??
    'Removed by Group Admin / Disputes Tribunal — please submit a replacement prediction.';
  const nextGuesses = player.guesses.map((g, i) =>
    i === squareIndex
      ? {
          ...g,
          text: '',
          crossedOff: false,
          crossedDate: null,
          status: 'replacement_required' as const,
          claimedAt: null,
          confirmedAt: null,
          proofNote: null,
          captainNote: cleanNote,
        }
      : g,
  );
  // Deliberately leaves boardLocked and boardStatus untouched so all other squares stay locked.
  await updatePlayerGuesses(roomCode, player.id, nextGuesses);
  void postSystemBanterMessage(
    roomCode,
    `⚠️ ${player.name} needs to replace square ${String(squareIndex + 1).padStart(2, '0')}.`,
    player.id,
  );
  return nextGuesses;
}

export async function submitSquareReplacement(
  roomCode: string,
  player: Player,
  squareIndex: number,
  nextText: string,
): Promise<Guess[]> {
  const cleaned = nextText.trim().slice(0, LIMITS.GUESS_TEXT_MAX);
  if (!cleaned) {
    throw new Error('Write a replacement prediction before submitting.');
  }
  const nextGuesses = player.guesses.map((g, i) =>
    i === squareIndex
      ? {
          ...g,
          text: cleaned,
          crossedOff: false,
          crossedDate: null,
          status: 'replacement_pending' as const,
          claimedAt: getNowIsoTimestamp(),
          confirmedAt: null,
          proofNote: null,
          captainNote: null,
        }
      : g,
  );
  await updatePlayerGuesses(roomCode, player.id, nextGuesses);
  void refreshCaptainPendingAlertByCode(roomCode);
  return nextGuesses;
}

export async function approveSquareReplacement(
  roomCode: string,
  player: Player,
  squareIndex: number,
): Promise<Guess[]> {
  const target = player.guesses[squareIndex];
  if (!target || !target.text.trim()) {
    throw new Error('Cannot approve an empty replacement square.');
  }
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
  void postSystemBanterMessage(
    roomCode,
    `🔄 ${player.name} locked in a replacement prediction.`,
    player.id,
  );
  return nextGuesses;
}

export async function rejectSquareReplacement(
  roomCode: string,
  player: Player,
  squareIndex: number,
  reasonNote?: string,
  options?: { skipBanter?: boolean },
): Promise<Guess[]> {
  const cleanNote =
    sanitizeOptionalNote(reasonNote, LIMITS.CAPTAIN_NOTE_MAX) ??
    'Please try a different prediction.';
  const nextGuesses = player.guesses.map((g, i) =>
    i === squareIndex
      ? {
          ...g,
          text: '',
          crossedOff: false,
          crossedDate: null,
          status: 'replacement_required' as const,
          claimedAt: null,
          confirmedAt: null,
          proofNote: null,
          captainNote: cleanNote,
        }
      : g,
  );
  await updatePlayerGuesses(roomCode, player.id, nextGuesses);
  if (!options?.skipBanter) {
    const sqNum = String(squareIndex + 1).padStart(2, '0');
    void postSystemBanterMessage(
      roomCode,
      `↩️ ${player.name}'s replacement on square ${sqNum} was sent back — ${cleanNote}`,
      player.id,
    );
  }
  return nextGuesses;
}

export async function bulkApprovePendingReplacements(
  roomCode: string,
  items: Array<{ player: Player; squareIndex: number }>,
): Promise<number> {
  if (items.length === 0) return 0;
  const database = requireDb();
  const path = `rooms/${roomCode}/players`;

  const grouped = new Map<string, { player: Player; indices: Set<number> }>();
  for (const item of items) {
    const target = item.player.guesses[item.squareIndex];
    if (!target || !target.text.trim()) continue;
    const existing = grouped.get(item.player.id);
    if (existing) {
      existing.indices.add(item.squareIndex);
    } else {
      grouped.set(item.player.id, {
        player: item.player,
        indices: new Set([item.squareIndex]),
      });
    }
  }

  let totalUpdated = 0;
  const batch = writeBatch(database);
  for (const { player, indices } of grouped.values()) {
    const nextGuesses = player.guesses.map((g, i) => {
      if (!indices.has(i) || !g.text.trim()) return g;
      totalUpdated += 1;
      return {
        ...g,
        status: 'open' as const,
        crossedOff: false,
        crossedDate: null,
        claimedAt: null,
        confirmedAt: null,
        proofNote: null,
        captainNote: null,
      };
    });
    batch.update(doc(database, 'rooms', roomCode, 'players', player.id), {
      guesses: sanitizeGuesses(nextGuesses),
    });
  }

  if (totalUpdated === 0) return 0;

  try {
    await batch.commit();
    void postSystemBanterMessage(
      roomCode,
      `🔄 Group Admin approved ${totalUpdated} pending replacement ${
        totalUpdated === 1 ? 'prediction' : 'predictions'
      }!`,
      null,
    );
    return totalUpdated;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function submitPlayerBoard(
  roomCode: string,
  playerId: string,
  guesses: Guess[],
  factCheckFlags: FactCheckFlag[] = [],
  expectedSquareCount?: number,
  playerName?: string,
  options?: { autoApprove?: boolean; promoteStatusApproved?: boolean },
): Promise<void> {
  const database = requireDb();
  const path = `rooms/${roomCode}/players/${playerId}`;
  const targetCount = normalizeSquareCount(expectedSquareCount ?? guesses.length);
  const autoApprove = options?.autoApprove ?? true;
  const promoteStatusApproved = options?.promoteStatusApproved === true;
  const cleanFlags = sanitizeFactCheckFlags(factCheckFlags);
  const flaggedIdSet = new Set(cleanFlags.map((f) => f.squareId));
  const finalGuesses = sanitizeGuesses(
    guesses.map((g) => {
      if (flaggedIdSet.has(g.id)) {
        return { ...g, reviewStatus: 'pending' as const, reviewNote: null };
      }
      if (autoApprove) {
        return { ...g, reviewStatus: 'approved' as const, reviewNote: null };
      }
      return g.reviewStatus === 'rejected'
        ? { ...g, reviewStatus: 'pending' as const, reviewNote: null }
        : g;
    }),
    targetCount,
  );
  if (finalGuesses.some((g) => g.text.length === 0)) {
    throw new Error(`Fill in all ${targetCount} predictions before submitting your board.`);
  }
  try {
    const payload: Record<string, unknown> = {
      guesses: finalGuesses,
      boardLocked: true,
      boardStatus: 'locked',
      captainApproved: autoApprove,
      captainApprovedAt: autoApprove ? serverTimestamp() : null,
      rejectionReason: null,
      rejectedAt: null,
      factCheckFlags: cleanFlags,
    };
    if (promoteStatusApproved) {
      payload.status = 'approved';
    }
    await updateDoc(doc(database, 'rooms', roomCode, 'players', playerId), payload);
    const cleanName = playerName?.trim();
    if (cleanName) {
      void postSystemBanterMessage(
        roomCode,
        cleanFlags.length > 0
          ? `⚠️ ${cleanName} went Live · Flagged (${cleanFlags.length} ${cleanFlags.length === 1 ? 'square' : 'squares'} flagged by the quick check — Admin can clear or review anytime).`
          : autoApprove
            ? `✅ ${cleanName} passed the automated check — their board is now live!`
            : `📨 ${cleanName} submitted their board.`,
        playerId,
      );
    }
    void refreshCaptainPendingAlertByCode(roomCode);
    void syncWatchRoomByCode(roomCode);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function savePlayerFactCheckFlags(
  roomCode: string,
  playerId: string,
  factCheckFlags: FactCheckFlag[],
  guesses?: Guess[],
  expectedSquareCount?: number,
): Promise<FactCheckFlag[]> {
  const database = requireDb();
  const path = `rooms/${roomCode}/players/${playerId}`;
  const cleanFlags = sanitizeFactCheckFlags(factCheckFlags);
  try {
    const payload: Record<string, unknown> = {
      factCheckFlags: cleanFlags,
    };
    if (guesses && guesses.length > 0) {
      payload.guesses = sanitizeGuesses(
        guesses,
        normalizeSquareCount(expectedSquareCount ?? guesses.length),
      );
    }
    await updateDoc(doc(database, 'rooms', roomCode, 'players', playerId), payload);
    return cleanFlags;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function clearSquareFactCheckFlag(
  roomCode: string,
  player: Player,
  squareId: string,
): Promise<FactCheckFlag[]> {
  const database = requireDb();
  const path = `rooms/${roomCode}/players/${player.id}`;
  const nextFlags = sanitizeFactCheckFlags(player.factCheckFlags).filter(
    (flag) => flag.squareId !== squareId,
  );
  try {
    await updateDoc(doc(database, 'rooms', roomCode, 'players', player.id), {
      factCheckFlags: nextFlags,
    });
    void refreshCaptainPendingAlertByCode(roomCode);
    return nextFlags;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function askAdminAboutFlaggedSquare(
  roomCode: string,
  player: Player,
  squareIndex: number,
  flag: FactCheckFlag,
  note?: string,
  updatedGuesses?: Guess[],
): Promise<void> {
  const database = requireDb();
  const path = `rooms/${roomCode}/players/${player.id}`;
  const cleanNote = sanitizeOptionalNote(note, LIMITS.CAPTAIN_NOTE_MAX);
  const existingFlags = sanitizeFactCheckFlags(player.factCheckFlags).filter(
    (f) => f.squareId !== flag.squareId,
  );
  const nextFlags = sanitizeFactCheckFlags([...existingFlags, flag]);
  try {
    const payload: Record<string, unknown> = {
      factCheckFlags: nextFlags,
    };
    if (updatedGuesses && updatedGuesses.length > 0) {
      payload.guesses = sanitizeGuesses(updatedGuesses, updatedGuesses.length);
    }
    await updateDoc(doc(database, 'rooms', roomCode, 'players', player.id), payload);
    const num = String(squareIndex + 1).padStart(2, '0');
    const author = player.name.trim() || 'Player';
    const notePart = cleanNote ? ` — "${cleanNote}"` : '';
    void postSystemBanterMessage(
      roomCode,
      `🙋 ${author} asked Admin to review square #${num}${notePart} (Flag: ${flag.reason})`,
      player.id,
    );
    void refreshCaptainPendingAlertByCode(roomCode);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateSquareReviewStatus(
  roomCode: string,
  player: Player,
  squareIndex: number,
  reviewStatus: SquareReviewStatus,
  reviewNote?: string | null,
): Promise<{
  guesses: Guess[];
  autoApprovedBoard: boolean;
  clearedBoardRejection: boolean;
  reopenedApprovedBoard: boolean;
}> {
  const database = requireDb();
  const path = `rooms/${roomCode}/players/${player.id}`;
  const wasRejectedBoard = player.boardStatus === 'rejected';
  const wasApprovedBoard = player.captainApproved === true;
  const cleanNote =
    reviewStatus === 'rejected' || reviewStatus === 'queried'
      ? sanitizeOptionalNote(reviewNote, LIMITS.CAPTAIN_NOTE_MAX)
      : null;

  const nextGuesses = sanitizeGuesses(
    player.guesses.map((g, i) =>
      i === squareIndex
        ? {
            ...g,
            reviewStatus,
            reviewNote: cleanNote,
            playerReply:
              reviewStatus === 'queried' || reviewStatus === 'rejected'
                ? null
                : g.playerReply ?? null,
          }
        : {
            ...g,
            reviewStatus: getGuessReviewStatus(g, wasApprovedBoard && reviewStatus === 'approved'),
            reviewNote:
              g.reviewStatus === 'rejected' || g.reviewStatus === 'queried'
                ? g.reviewNote ?? null
                : null,
            playerReply: g.playerReply ?? null,
          },
    ),
  );
  const summary = summarizeBoardReview(nextGuesses, false);
  const allFilled = nextGuesses.length > 0 && nextGuesses.every((g) => g.text.trim().length > 0);
  const shouldAutoApprove =
    summary.allApproved && allFilled && (player.boardLocked || wasRejectedBoard);
  const shouldClearWholeBoardRejection = wasRejectedBoard && !shouldAutoApprove;
  const shouldReopenApprovedBoard = wasApprovedBoard && !summary.allApproved;

  const targetSquareId = player.guesses[squareIndex]?.id ?? SQUARE_IDS[squareIndex];
  const remainingFlags = sanitizeFactCheckFlags(player.factCheckFlags).filter(
    (f) => f.squareId !== targetSquareId,
  );
  const flagRemoved = remainingFlags.length !== sanitizeFactCheckFlags(player.factCheckFlags).length;

  try {
    if (shouldAutoApprove) {
      await updateDoc(doc(database, 'rooms', roomCode, 'players', player.id), {
        guesses: nextGuesses,
        status: 'approved',
        boardLocked: true,
        boardStatus: 'locked',
        captainApproved: true,
        captainApprovedAt: serverTimestamp(),
        rejectionReason: null,
        rejectedAt: null,
        factCheckFlags: [],
      });
      if (player.name.trim()) {
        void postSystemBanterMessage(
          roomCode,
          `✅ ${player.name.trim()}'s board was approved by the Group Admin.`,
          player.id,
        );
      }
      void refreshCaptainPendingAlertByCode(roomCode);
    } else if (shouldClearWholeBoardRejection) {
      await updateDoc(doc(database, 'rooms', roomCode, 'players', player.id), {
        guesses: nextGuesses,
        boardLocked: true,
        boardStatus: 'locked',
        captainApproved: false,
        captainApprovedAt: null,
        rejectionReason: null,
        rejectedAt: null,
        factCheckFlags: reviewStatus === 'approved' ? remainingFlags : sanitizeFactCheckFlags(player.factCheckFlags),
      });
      if (reviewStatus === 'queried' && player.name.trim()) {
        const num = String(squareIndex + 1).padStart(2, '0');
        void postSystemBanterMessage(
          roomCode,
          `❓ Group Admin queried ${player.name.trim()}'s square #${num} for clarification.`,
          player.id,
        );
      }
      void refreshCaptainPendingAlertByCode(roomCode);
    } else if (shouldReopenApprovedBoard) {
      const payload: Record<string, unknown> = {
        guesses: nextGuesses,
        captainApproved: false,
        captainApprovedAt: null,
      };
      if (reviewStatus === 'approved' && flagRemoved) {
        payload.factCheckFlags = remainingFlags;
      }
      await updateDoc(doc(database, 'rooms', roomCode, 'players', player.id), payload);
      if (reviewStatus === 'queried' && player.name.trim()) {
        const num = String(squareIndex + 1).padStart(2, '0');
        void postSystemBanterMessage(
          roomCode,
          `❓ Group Admin queried ${player.name.trim()}'s square #${num} for clarification.`,
          player.id,
        );
      }
      void refreshCaptainPendingAlertByCode(roomCode);
    } else {
      const payload: Record<string, unknown> = {
        guesses: nextGuesses,
      };
      if (reviewStatus === 'approved' && flagRemoved) {
        payload.factCheckFlags = remainingFlags;
      }
      await updateDoc(doc(database, 'rooms', roomCode, 'players', player.id), payload);
      if (reviewStatus === 'queried' && player.name.trim()) {
        const num = String(squareIndex + 1).padStart(2, '0');
        void postSystemBanterMessage(
          roomCode,
          `❓ Group Admin queried ${player.name.trim()}'s square #${num} for clarification.`,
          player.id,
        );
      }
    }
    return {
      guesses: nextGuesses,
      autoApprovedBoard: shouldAutoApprove,
      clearedBoardRejection: wasRejectedBoard,
      reopenedApprovedBoard: shouldReopenApprovedBoard,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function replyToQueriedSquare(
  roomCode: string,
  player: Player,
  squareIndex: number,
  input: { text: string; reply: string },
): Promise<Guess[]> {
  const database = requireDb();
  const path = `rooms/${roomCode}/players/${player.id}`;
  const cleanText = input.text.trim().slice(0, LIMITS.GUESS_TEXT_MAX);
  const cleanReply = input.reply.trim().slice(0, LIMITS.CAPTAIN_NOTE_MAX);
  if (!cleanText) {
    throw new Error('Prediction text cannot be empty.');
  }
  if (!cleanReply) {
    throw new Error('Add a short reply to clarify this square for the Admin.');
  }

  const nextGuesses = sanitizeGuesses(
    player.guesses.map((g, i) =>
      i === squareIndex
        ? {
            ...g,
            text: cleanText,
            reviewStatus: 'pending' as const,
            reviewNote: null,
            playerReply: cleanReply,
          }
        : {
            ...g,
            reviewStatus: getGuessReviewStatus(g, player.captainApproved === true),
            reviewNote:
              g.reviewStatus === 'rejected' || g.reviewStatus === 'queried'
                ? g.reviewNote ?? null
                : null,
            playerReply: g.playerReply ?? null,
          },
    ),
  );

  try {
    await updateDoc(doc(database, 'rooms', roomCode, 'players', player.id), {
      guesses: nextGuesses,
    });
    if (player.name.trim()) {
      const num = String(squareIndex + 1).padStart(2, '0');
      void postSystemBanterMessage(
        roomCode,
        `💬 ${player.name.trim()} replied to the Admin query on square #${num}.`,
        player.id,
      );
    }
    return nextGuesses;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function resubmitRejectedSquare(
  roomCode: string,
  player: Player,
  squareIndex: number,
  nextText: string,
): Promise<Guess[]> {
  const database = requireDb();
  const path = `rooms/${roomCode}/players/${player.id}`;
  const cleanText = nextText.trim().slice(0, LIMITS.GUESS_TEXT_MAX);
  if (!cleanText) {
    throw new Error('Prediction text cannot be empty.');
  }

  const nextGuesses = sanitizeGuesses(
    player.guesses.map((g, i) =>
      i === squareIndex
        ? {
            ...g,
            text: cleanText,
            crossedOff: false,
            crossedDate: null,
            status: 'open' as const,
            claimedAt: null,
            confirmedAt: null,
            proofNote: null,
            captainNote: null,
            reviewStatus: 'pending' as const,
            reviewNote: null,
            playerReply: null,
          }
        : {
            ...g,
            reviewStatus: getGuessReviewStatus(g, false),
            reviewNote:
              g.reviewStatus === 'rejected' || g.reviewStatus === 'queried'
                ? g.reviewNote ?? null
                : null,
            playerReply: g.playerReply ?? null,
          },
    ),
  );

  const targetSquareId = player.guesses[squareIndex]?.id ?? SQUARE_IDS[squareIndex];
  const remainingFlags = sanitizeFactCheckFlags(player.factCheckFlags).filter(
    (f) => f.squareId !== targetSquareId,
  );
  try {
    await updateDoc(doc(database, 'rooms', roomCode, 'players', player.id), {
      guesses: nextGuesses,
      factCheckFlags: remainingFlags,
    });
    if (player.name.trim()) {
      const num = String(squareIndex + 1).padStart(2, '0');
      void postSystemBanterMessage(
        roomCode,
        `✏️ ${player.name.trim()} updated & resubmitted square #${num}.`,
        player.id,
      );
    }
    return nextGuesses;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function returnFlaggedBoardSquares(
  roomCode: string,
  player: Player,
): Promise<string> {
  const database = requireDb();
  const path = `rooms/${roomCode}/players/${player.id}`;
  const flaggedItems = player.guesses
    .map((g, idx) => ({ guess: g, idx }))
    .filter(({ guess }) => guess.reviewStatus === 'rejected');

  if (flaggedItems.length === 0) {
    throw new Error('Mark at least one square as Rejected before returning flagged squares.');
  }

  const normalizedGuesses = sanitizeGuesses(
    player.guesses.map((g) => ({
      ...g,
      reviewStatus: getGuessReviewStatus(g, false),
      reviewNote: g.reviewStatus === 'rejected' ? g.reviewNote ?? null : null,
    })),
  );

  const squareLabels = flaggedItems
    .map(({ idx, guess }) => {
      const num = String(idx + 1).padStart(2, '0');
      const note = guess.reviewNote?.trim();
      return note ? `#${num} (${note})` : `#${num}`;
    })
    .join('; ');
  const summaryReason = `Please tweak ${
    flaggedItems.length === 1 ? 'square' : 'squares'
  } ${squareLabels}. Already-approved squares stay locked in.`.slice(
    0,
    LIMITS.REJECTION_REASON_MAX,
  );

  try {
    await updateDoc(doc(database, 'rooms', roomCode, 'players', player.id), {
      guesses: normalizedGuesses,
      boardLocked: false,
      boardStatus: 'rejected',
      captainApproved: false,
      captainApprovedAt: null,
      rejectionReason: summaryReason,
      rejectedAt: serverTimestamp(),
      factCheckFlags: [],
    });
    if (player.name.trim()) {
      void postSystemBanterMessage(
        roomCode,
        `↩️ ${player.name.trim()}'s board was returned to tweak ${flaggedItems.length} ${
          flaggedItems.length === 1 ? 'square' : 'squares'
        }.`,
        player.id,
      );
    }
    void refreshCaptainPendingAlertByCode(roomCode);
    return summaryReason;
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
        captainApproved: false,
        captainApprovedAt: null,
        rejectionReason: null,
        rejectedAt: null,
        factCheckFlags: [],
      });
    } else {
      await updateDoc(doc(database, 'rooms', roomCode, 'players', playerId), {
        boardLocked: true,
        boardStatus: 'locked',
        captainApproved: false,
        captainApprovedAt: null,
        rejectionReason: null,
        rejectedAt: null,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function approvePlayerBoard(
  roomCode: string,
  playerId: string,
  playerName?: string,
  guesses?: Guess[],
): Promise<void> {
  const database = requireDb();
  const path = `rooms/${roomCode}/players/${playerId}`;
  try {
    const payload: Record<string, unknown> = {
      status: 'approved',
      boardLocked: true,
      boardStatus: 'locked',
      captainApproved: true,
      captainApprovedAt: serverTimestamp(),
      rejectionReason: null,
      rejectedAt: null,
      factCheckFlags: [],
    };
    if (guesses && guesses.length > 0) {
      payload.guesses = sanitizeGuesses(
        guesses.map((g) => ({
          ...g,
          reviewStatus: 'approved' as const,
          reviewNote: null,
        })),
      );
    }
    await updateDoc(doc(database, 'rooms', roomCode, 'players', playerId), payload);
    const cleanName = playerName?.trim();
    if (cleanName) {
      void postSystemBanterMessage(
        roomCode,
        `✅ ${cleanName}'s board was approved by the Group Admin.`,
        playerId,
      );
    }
    void refreshCaptainPendingAlertByCode(roomCode);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function unconfirmPlayerBoardApproval(
  roomCode: string,
  playerId: string,
  playerName?: string,
): Promise<void> {
  const database = requireDb();
  const path = `rooms/${roomCode}/players/${playerId}`;
  try {
    await updateDoc(doc(database, 'rooms', roomCode, 'players', playerId), {
      captainApproved: false,
      captainApprovedAt: null,
    });
    const cleanName = playerName?.trim();
    if (cleanName) {
      void postSystemBanterMessage(
        roomCode,
        `↩️ ${cleanName}'s board was moved back to awaiting review.`,
        playerId,
      );
    }
    void refreshCaptainPendingAlertByCode(roomCode);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function bulkApproveSubmittedBoards(
  roomCode: string,
  players: Player[],
): Promise<number> {
  if (players.length === 0) return 0;
  const database = requireDb();
  const path = `rooms/${roomCode}/players`;
  const uniqueIds = new Set<string>();
  const batch = writeBatch(database);
  for (const player of players) {
    if (uniqueIds.has(player.id)) continue;
    uniqueIds.add(player.id);
    batch.update(doc(database, 'rooms', roomCode, 'players', player.id), {
      guesses: sanitizeGuesses(
        player.guesses.map((g) => ({
          ...g,
          reviewStatus: 'approved' as const,
          reviewNote: null,
        })),
      ),
      status: 'approved',
      captainApproved: true,
      captainApprovedAt: serverTimestamp(),
    });
  }
  const count = uniqueIds.size;
  if (count === 0) return 0;
  try {
    await batch.commit();
    void postSystemBanterMessage(
      roomCode,
      `✅ Group Admin approved ${count} submitted ${
        count === 1 ? 'board' : 'boards'
      }!`,
      null,
    );
    void refreshCaptainPendingAlertByCode(roomCode);
    return count;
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
      captainApproved: false,
      captainApprovedAt: null,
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
  options?: { playerName?: string; reasonNote?: string; skipBanter?: boolean },
): Promise<void> {
  const database = requireDb();
  const path = `rooms/${roomCode}/players/${playerId}`;
  try {
    await updateDoc(doc(database, 'rooms', roomCode, 'players', playerId), { status });
    if (!options?.skipBanter && options?.playerName?.trim()) {
      const cleanName = options.playerName.trim();
      const cleanNote = sanitizeOptionalNote(options.reasonNote, LIMITS.CAPTAIN_NOTE_MAX);
      if (status === 'approved') {
        void postSystemBanterMessage(
          roomCode,
          `✅ ${cleanName} was approved by the Group Admin.`,
          playerId,
        );
      } else if (status === 'rejected') {
        void postSystemBanterMessage(
          roomCode,
          `↩️ ${cleanName}'s request was sent back${cleanNote ? ` — ${cleanNote}` : ''}.`,
          playerId,
        );
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function bulkApprovePendingPlayers(
  roomCode: string,
  players: Player[],
): Promise<number> {
  if (players.length === 0) return 0;
  const database = requireDb();
  const path = `rooms/${roomCode}/players`;
  const uniqueIds = new Set<string>();
  const batch = writeBatch(database);
  for (const player of players) {
    if (uniqueIds.has(player.id)) continue;
    uniqueIds.add(player.id);
    batch.update(doc(database, 'rooms', roomCode, 'players', player.id), {
      status: 'approved',
    });
  }
  const count = uniqueIds.size;
  if (count === 0) return 0;
  try {
    await batch.commit();
    void postSystemBanterMessage(
      roomCode,
      `✅ Group Admin approved ${count} pending ${
        count === 1 ? 'board request' : 'board requests'
      }!`,
      null,
    );
    return count;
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

export async function removePlayer(
  roomCode: string,
  playerId: string,
  options?: { clearViceCaptain?: boolean },
): Promise<void> {
  const database = requireDb();
  const path = `rooms/${roomCode}/players/${playerId}`;
  try {
    const playerRef = doc(database, 'rooms', roomCode, 'players', playerId);
    if (options?.clearViceCaptain) {
      const batch = writeBatch(database);
      batch.update(doc(database, 'rooms', roomCode), {
        viceCaptainId: null,
        delegatedToVice: false,
      });
      batch.delete(playerRef);
      await batch.commit();
    } else {
      await deleteDoc(playerRef);
    }

    // Best-effort cleanup of any Possible Hits associated with this removed member
    try {
      const hitsSnap = await getDocs(
        query(
          collection(database, 'rooms', roomCode, 'possibleHits'),
          where('playerId', '==', playerId),
          limit(LIMITS.MAX_POSSIBLE_HITS_QUERY),
        ),
      );
      if (!hitsSnap.empty) {
        const cleanupBatch = writeBatch(database);
        hitsSnap.docs.forEach((d) => cleanupBatch.delete(d.ref));
        await cleanupBatch.commit();
      }
    } catch {
      // Non-blocking cleanup for stale possibleHits docs
    }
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
  const rawReplyToId = typeof data.replyToId === 'string' ? data.replyToId.trim() : null;
  const replyToId =
    rawReplyToId && LIMITS.PLAYER_ID_PATTERN.test(rawReplyToId) ? rawReplyToId : null;
  const rawReplyToAuthor = typeof data.replyToAuthor === 'string' ? data.replyToAuthor.trim() : '';
  return {
    id,
    type,
    authorName:
      typeof data.authorName === 'string' && data.authorName.trim()
        ? data.authorName.trim().slice(0, LIMITS.PLAYER_NAME_MAX)
        : type === 'system'
          ? 'Bells Bingo'
          : 'Player',
    authorAvatar: isSafePhotoUrl(data.authorAvatar) ? data.authorAvatar : null,
    playerId,
    text: typeof data.text === 'string' ? data.text.trim().slice(0, LIMITS.MESSAGE_TEXT_MAX) : '',
    quoteText: rawQuote ? rawQuote.slice(0, LIMITS.QUOTE_TEXT_MAX) : null,
    replyToId,
    replyToAuthor: rawReplyToAuthor ? rawReplyToAuthor.slice(0, LIMITS.PLAYER_NAME_MAX) : null,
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
  replyToId?: string | null;
  replyToAuthor?: string | null;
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
    (input.type === 'system' ? 'Bells Bingo' : 'Player');
  const cleanAvatar = isSafePhotoUrl(input.authorAvatar) ? input.authorAvatar : null;
  const rawPlayerId = typeof input.playerId === 'string' ? input.playerId.trim() : null;
  const cleanPlayerId =
    rawPlayerId && LIMITS.PLAYER_ID_PATTERN.test(rawPlayerId) ? rawPlayerId : null;
  const rawQuote = typeof input.quoteText === 'string' ? input.quoteText.trim() : '';
  const cleanQuote = rawQuote ? rawQuote.slice(0, LIMITS.QUOTE_TEXT_MAX) : null;
  const rawReplyToId = typeof input.replyToId === 'string' ? input.replyToId.trim() : null;
  const cleanReplyToId =
    rawReplyToId && LIMITS.PLAYER_ID_PATTERN.test(rawReplyToId) ? rawReplyToId : null;
  const rawReplyToAuthor = typeof input.replyToAuthor === 'string' ? input.replyToAuthor.trim() : '';
  const cleanReplyToAuthor =
    cleanReplyToId && rawReplyToAuthor ? rawReplyToAuthor.slice(0, LIMITS.PLAYER_NAME_MAX) : null;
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
      replyToId: cleanReplyToId,
      replyToAuthor: cleanReplyToAuthor,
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
      authorName: 'Bells Bingo',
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

function mapDispute(id: string, data: DocumentData): Dispute {
  const source: DisputeSource =
    data.source === 'captain_referral' ? 'captain_referral' : 'player_dispute';
  const kind: DisputeKind =
    data.kind === 'bingo_claim' || data.kind === 'granted_bingo_challenge'
      ? data.kind
      : 'card_challenge';
  const status: DisputeStatus =
    data.status === 'awaiting_captain' || data.status === 'resolved'
      ? data.status
      : 'open';
  const outcome: DisputeOutcome | null =
    data.outcome === 'granted' ||
    data.outcome === 'rejected' ||
    data.outcome === 'kept' ||
    data.outcome === 'removed' ||
    data.outcome === 'claim_removed'
      ? data.outcome
      : null;

  const votes: Record<string, DisputeVoteChoice> = {};
  if (data.votes && typeof data.votes === 'object' && !Array.isArray(data.votes)) {
    for (const [key, val] of Object.entries(data.votes as Record<string, unknown>)) {
      if (LIMITS.PLAYER_ID_PATTERN.test(key) && (val === 'keep' || val === 'remove')) {
        votes[key] = val;
      }
    }
  }

  const rawSqIndex = typeof data.squareIndex === 'number' ? Math.round(data.squareIndex) : 0;
  const squareIndex = Math.min(LIMITS.SQUARE_COUNT_MAX - 1, Math.max(0, rawSqIndex));
  const squareId =
    typeof data.squareId === 'string' && VALID_SQUARE_ID_SET.has(data.squareId)
      ? data.squareId
      : `sq-${squareIndex + 1}`;

  return {
    id,
    source,
    kind,
    status,
    outcome,
    raisedByPlayerId: sanitizeOptionalPlayerId(data.raisedByPlayerId),
    raisedByName:
      typeof data.raisedByName === 'string' && data.raisedByName.trim()
        ? data.raisedByName.trim().slice(0, LIMITS.PLAYER_NAME_MAX)
        : source === 'captain_referral'
          ? 'Group Admin'
          : 'Player',
    raisedByAvatar: isSafePhotoUrl(data.raisedByAvatar) ? data.raisedByAvatar : null,
    targetPlayerId: sanitizeOptionalPlayerId(data.targetPlayerId) ?? '',
    targetPlayerName:
      typeof data.targetPlayerName === 'string' && data.targetPlayerName.trim()
        ? data.targetPlayerName.trim().slice(0, LIMITS.PLAYER_NAME_MAX)
        : 'Player',
    squareIndex,
    squareId,
    predictionText:
      typeof data.predictionText === 'string'
        ? data.predictionText.trim().slice(0, LIMITS.GUESS_TEXT_MAX)
        : '',
    reason:
      typeof data.reason === 'string'
        ? data.reason.trim().slice(0, LIMITS.DISPUTE_REASON_MAX)
        : '',
    votes,
    resolutionNote:
      typeof data.resolutionNote === 'string' && data.resolutionNote.trim()
        ? data.resolutionNote.trim().slice(0, LIMITS.DISPUTE_RESOLUTION_NOTE_MAX)
        : null,
    resolvedByName:
      typeof data.resolvedByName === 'string' && data.resolvedByName.trim()
        ? data.resolvedByName.trim().slice(0, LIMITS.PLAYER_NAME_MAX)
        : null,
    deadlineAt:
      typeof data.deadlineAt === 'string' && data.deadlineAt.trim()
        ? data.deadlineAt.trim().slice(0, LIMITS.ISO_TIMESTAMP_MAX)
        : null,
    quorumVotes:
      typeof data.quorumVotes === 'number' &&
      Number.isInteger(data.quorumVotes) &&
      data.quorumVotes >= 1 &&
      data.quorumVotes <= 50
        ? data.quorumVotes
        : null,
    createdAt: data.createdAt ?? null,
    resolvedAt: data.resolvedAt ?? null,
  };
}

function mapDisputeMessage(id: string, data: DocumentData): DisputeMessage {
  return {
    id,
    authorName:
      typeof data.authorName === 'string' && data.authorName.trim()
        ? data.authorName.trim().slice(0, LIMITS.PLAYER_NAME_MAX)
        : 'Player',
    authorAvatar: isSafePhotoUrl(data.authorAvatar) ? data.authorAvatar : null,
    playerId: sanitizeOptionalPlayerId(data.playerId),
    text: typeof data.text === 'string' ? data.text.trim().slice(0, LIMITS.MESSAGE_TEXT_MAX) : '',
    createdAt: data.createdAt ?? null,
  };
}

export function subscribeDisputes(
  roomCode: string,
  onData: (disputes: Dispute[]) => void,
  onError: (error: unknown) => void,
): Unsubscribe {
  const database = requireDb();
  const path = `rooms/${roomCode}/disputes`;
  const q = query(
    collection(database, 'rooms', roomCode, 'disputes'),
    where('status', 'in', ['open', 'awaiting_captain', 'resolved']),
    limit(LIMITS.MAX_DISPUTES_QUERY),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => mapDispute(d.id, d.data()));
      items.sort((a, b) => {
        const aMs = a.createdAt ? a.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
        const bMs = b.createdAt ? b.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
        if (bMs !== aMs) return bMs - aMs;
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

export interface CreateDisputeInput {
  source: DisputeSource;
  kind: DisputeKind;
  raisedByPlayerId: string | null;
  raisedByName: string;
  raisedByAvatar?: string | null;
  targetPlayerId: string;
  targetPlayerName: string;
  squareIndex: number;
  squareId: string;
  predictionText: string;
  reason: string;
  deadlineAt?: string | null;
  quorumVotes?: number | null;
}

export async function createDispute(
  roomCode: string,
  input: CreateDisputeInput,
): Promise<string> {
  const database = requireDb();
  const cleanReason = input.reason.trim().slice(0, LIMITS.DISPUTE_REASON_MAX);
  const cleanPrediction = input.predictionText.trim().slice(0, LIMITS.GUESS_TEXT_MAX);
  const cleanTargetId = sanitizeOptionalPlayerId(input.targetPlayerId);
  if (!cleanTargetId) {
    throw new Error('Could not identify the target player for this dispute.');
  }
  if (!cleanPrediction) {
    throw new Error('Cannot dispute an empty square.');
  }
  if (!cleanReason) {
    throw new Error('Add a short reason for this dispute.');
  }
  const cleanSquareIndex = Math.min(LIMITS.SQUARE_COUNT_MAX - 1, Math.max(0, Math.round(input.squareIndex)));
  const cleanSquareId = VALID_SQUARE_ID_SET.has(input.squareId)
    ? input.squareId
    : `sq-${cleanSquareIndex + 1}`;
  const cleanRaisedById = sanitizeOptionalPlayerId(input.raisedByPlayerId);
  const cleanRaisedByName =
    input.raisedByName.trim().slice(0, LIMITS.PLAYER_NAME_MAX) ||
    (input.source === 'captain_referral' ? 'Group Admin' : 'Player');
  const cleanTargetName =
    input.targetPlayerName.trim().slice(0, LIMITS.PLAYER_NAME_MAX) || 'Player';
  const cleanAvatar = isSafePhotoUrl(input.raisedByAvatar) ? input.raisedByAvatar : null;
  const disputeId = generatePlayerId();
  const path = `rooms/${roomCode}/disputes/${disputeId}`;

  try {
    await setDoc(doc(database, 'rooms', roomCode, 'disputes', disputeId), {
      source: input.source,
      kind: input.kind,
      status: 'open',
      outcome: null,
      raisedByPlayerId: cleanRaisedById,
      raisedByName: cleanRaisedByName,
      raisedByAvatar: cleanAvatar,
      targetPlayerId: cleanTargetId,
      targetPlayerName: cleanTargetName,
      squareIndex: cleanSquareIndex,
      squareId: cleanSquareId,
      predictionText: cleanPrediction,
      reason: cleanReason,
      votes: {},
      resolutionNote: null,
      resolvedByName: null,
      deadlineAt:
        input.deadlineAt === null
          ? null
          : typeof input.deadlineAt === 'string' && LIMITS.ISO_TIMESTAMP_PATTERN.test(input.deadlineAt)
            ? input.deadlineAt
            : new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString(),
      quorumVotes:
        typeof input.quorumVotes === 'number' &&
        Number.isInteger(input.quorumVotes) &&
        input.quorumVotes >= 1 &&
        input.quorumVotes <= 50
          ? input.quorumVotes
          : null,
      createdAt: serverTimestamp(),
      resolvedAt: null,
    });

    const snippet =
      cleanPrediction.length > 90 ? `${cleanPrediction.slice(0, 89).trimEnd()}…` : cleanPrediction;
    const banterText =
      input.source === 'captain_referral'
        ? `⚖️ Group Admin sent ${cleanTargetName}'s bingo claim to the Tribunal: "${snippet}"`
        : `⚖️ ${cleanRaisedByName} opened a Tribunal dispute on ${cleanTargetName}'s square: "${snippet}"`;
    void postSystemBanterMessage(roomCode, banterText, cleanRaisedById);
    return disputeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function castDisputeVote(
  roomCode: string,
  disputeId: string,
  playerId: string,
  choice: DisputeVoteChoice,
): Promise<void> {
  const database = requireDb();
  const cleanPlayerId = sanitizeOptionalPlayerId(playerId);
  if (!cleanPlayerId) {
    throw new Error('Only approved players can vote on disputes.');
  }
  const path = `rooms/${roomCode}/disputes/${disputeId}`;
  try {
    await updateDoc(doc(database, 'rooms', roomCode, 'disputes', disputeId), {
      [`votes.${cleanPlayerId}`]: choice,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

async function applySquareRemovalSideEffect(
  roomCode: string,
  dispute: Dispute,
  outcome: DisputeOutcome,
): Promise<string | null> {
  if (outcome === 'granted') {
    const targetPlayer = await fetchPlayer(roomCode, dispute.targetPlayerId);
    if (targetPlayer) {
      if (getGuessStatus(targetPlayer.guesses[dispute.squareIndex]) === 'replacement_pending') {
        await approveSquareReplacement(roomCode, targetPlayer, dispute.squareIndex);
      } else {
        await confirmBingoSquare(roomCode, targetPlayer, dispute.squareIndex);
      }
    }
    return null;
  }

  if (outcome === 'rejected') {
    const targetPlayer = await fetchPlayer(roomCode, dispute.targetPlayerId);
    if (targetPlayer) {
      if (getGuessStatus(targetPlayer.guesses[dispute.squareIndex]) === 'replacement_pending') {
        await rejectSquareReplacement(
          roomCode,
          targetPlayer,
          dispute.squareIndex,
          'Replacement rejected by Disputes Tribunal.',
          { skipBanter: true },
        );
      } else {
        await returnSquareToOpen(
          roomCode,
          targetPlayer,
          dispute.squareIndex,
          'Claim rejected by Disputes Tribunal.',
          { skipBanter: true },
        );
      }
    }
    return null;
  }

  if (outcome === 'claim_removed') {
    const targetPlayer = await fetchPlayer(roomCode, dispute.targetPlayerId);
    if (targetPlayer) {
      await returnSquareToOpen(
        roomCode,
        targetPlayer,
        dispute.squareIndex,
        'Bingo claim removed by Disputes Tribunal.',
      );
    }
    return null;
  }

  if (outcome === 'removed') {
    const targetPlayer = await fetchPlayer(roomCode, dispute.targetPlayerId);
    if (!targetPlayer) return null;
    await forceSquareReplacement(
      roomCode,
      targetPlayer,
      dispute.squareIndex,
      'Removed by Disputes Tribunal — please submit a replacement prediction.',
    );
    return null;
  }

  return null;
}

export async function resolveDisputeByVote(
  roomCode: string,
  dispute: Dispute,
  resolverName: string,
): Promise<{ status: 'awaiting_captain' | 'resolved'; outcome: DisputeOutcome | null }> {
  const database = requireDb();
  const path = `rooms/${roomCode}/disputes/${dispute.id}`;
  const cleanResolver = resolverName.trim().slice(0, LIMITS.PLAYER_NAME_MAX) || 'Group Admin';
  const { keepCount, removeCount } = tallyDisputeVotes(dispute.votes);

  let nextStatus: 'awaiting_captain' | 'resolved' = 'resolved';
  let outcome: DisputeOutcome | null = null;
  let resolutionNote = '';

  if (dispute.source === 'captain_referral') {
    const isCardChallenge = dispute.kind === 'card_challenge';
    if (keepCount >= removeCount) {
      outcome = 'granted';
      resolutionNote =
        keepCount === removeCount
          ? isCardChallenge
            ? `50/50 split (${keepCount}–${removeCount}) — Prediction approved per Tribunal rules.`
            : `50/50 split (${keepCount}–${removeCount}) — Bingo granted per Tribunal rules.`
          : isCardChallenge
            ? `Vote closed (${keepCount} Approve · ${removeCount} Reject) — Prediction approved.`
            : `Vote closed (${keepCount} Grant · ${removeCount} Reject) — Bingo granted.`;
    } else {
      outcome = 'rejected';
      resolutionNote = isCardChallenge
        ? `Vote closed (${keepCount} Approve · ${removeCount} Reject) — Prediction rejected.`
        : `Vote closed (${keepCount} Grant · ${removeCount} Reject) — Claim rejected.`;
    }
  } else {
    if (keepCount === removeCount) {
      nextStatus = 'awaiting_captain';
      outcome = null;
      resolutionNote = `50/50 split (${keepCount}–${removeCount}) — escalated to Group Admin for final call.`;
    } else if (keepCount > removeCount) {
      outcome = 'kept';
      resolutionNote = `Vote closed (${keepCount} Keep · ${removeCount} Remove) — Kept as is.`;
    } else if (dispute.kind === 'granted_bingo_challenge') {
      outcome = 'claim_removed';
      resolutionNote = `Vote closed (${keepCount} Keep · ${removeCount} Remove) — Bingo claim removed.`;
    } else {
      outcome = 'removed';
      resolutionNote = `Vote closed (${keepCount} Keep · ${removeCount} Remove) — Square removed for replacement.`;
    }
  }

  try {
    if (nextStatus === 'awaiting_captain') {
      await updateDoc(doc(database, 'rooms', roomCode, 'disputes', dispute.id), {
        status: 'awaiting_captain',
        resolutionNote: resolutionNote.slice(0, LIMITS.DISPUTE_RESOLUTION_NOTE_MAX),
        resolvedByName: cleanResolver,
      });
      void postSystemBanterMessage(
        roomCode,
        `⚖️ 50/50 tie on ${dispute.targetPlayerName}'s dispute (${keepCount}–${removeCount}) — escalated to the Group Admin.`,
        dispute.targetPlayerId,
      );
      void refreshCaptainPendingAlertByCode(roomCode);
      return { status: 'awaiting_captain', outcome: null };
    }

    const extraNote = outcome
      ? await applySquareRemovalSideEffect(roomCode, dispute, outcome)
      : null;
    const finalNote = (extraNote ? `${resolutionNote} ${extraNote}` : resolutionNote).slice(
      0,
      LIMITS.DISPUTE_RESOLUTION_NOTE_MAX,
    );

    await updateDoc(doc(database, 'rooms', roomCode, 'disputes', dispute.id), {
      status: 'resolved',
      outcome,
      resolutionNote: finalNote,
      resolvedByName: cleanResolver,
      resolvedAt: serverTimestamp(),
    });

    const outcomeSummary =
      outcome === 'granted'
        ? `Bingo granted for ${dispute.targetPlayerName}`
        : outcome === 'rejected'
          ? `${dispute.targetPlayerName}'s claim was rejected`
          : outcome === 'claim_removed'
            ? `${dispute.targetPlayerName}'s bingo claim was removed`
            : outcome === 'removed'
              ? `${dispute.targetPlayerName}'s square was removed for replacement`
              : `${dispute.targetPlayerName}'s square/bingo stays intact`;
    void postSystemBanterMessage(
      roomCode,
      `⚖️ Tribunal resolved: ${outcomeSummary} (${keepCount}–${removeCount}).`,
      dispute.targetPlayerId,
    );

    return { status: 'resolved', outcome };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminOverrideDispute(
  roomCode: string,
  dispute: Dispute,
  decision: 'keep' | 'remove',
  resolverName: string,
  note?: string,
): Promise<DisputeOutcome> {
  const database = requireDb();
  const path = `rooms/${roomCode}/disputes/${dispute.id}`;
  const cleanResolver = resolverName.trim().slice(0, LIMITS.PLAYER_NAME_MAX) || 'Group Admin';
  const { keepCount, removeCount } = tallyDisputeVotes(dispute.votes);

  const outcome: DisputeOutcome =
    dispute.source === 'captain_referral'
      ? decision === 'keep'
        ? 'granted'
        : 'rejected'
      : decision === 'keep'
        ? 'kept'
        : dispute.kind === 'granted_bingo_challenge'
          ? 'claim_removed'
          : 'removed';

  const baseNote = note?.trim()
    ? note.trim()
    : `Closed by Group Admin (${keepCount}–${removeCount} votes).`;

  try {
    const extraNote = await applySquareRemovalSideEffect(roomCode, dispute, outcome);
    const finalNote = (extraNote ? `${baseNote} ${extraNote}` : baseNote).slice(
      0,
      LIMITS.DISPUTE_RESOLUTION_NOTE_MAX,
    );

    await updateDoc(doc(database, 'rooms', roomCode, 'disputes', dispute.id), {
      status: 'resolved',
      outcome,
      resolutionNote: finalNote,
      resolvedByName: cleanResolver,
      resolvedAt: serverTimestamp(),
    });

    const outcomeLabel =
      outcome === 'granted'
        ? `approved/granted for ${dispute.targetPlayerName}`
        : outcome === 'rejected'
          ? `rejected for ${dispute.targetPlayerName}`
          : outcome === 'claim_removed'
            ? `removed claim for ${dispute.targetPlayerName}`
            : outcome === 'removed'
              ? `removed square for replacement (${dispute.targetPlayerName})`
              : `kept intact (${dispute.targetPlayerName})`;
    void postSystemBanterMessage(
      roomCode,
      `⚖️ Admin closed Tribunal case: ${outcomeLabel}.`,
      dispute.targetPlayerId,
    );

    return outcome;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateRoomTribunalQuorum(
  roomCode: string,
  quorum: number | null,
): Promise<void> {
  const database = requireDb();
  const path = `rooms/${roomCode}`;
  const cleanQuorum =
    typeof quorum === 'number' && Number.isFinite(quorum)
      ? Math.min(50, Math.max(1, Math.round(quorum)))
      : null;
  try {
    await updateDoc(doc(database, 'rooms', roomCode), {
      tribunalQuorum: cleanQuorum,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function resolveEscalatedDispute(
  roomCode: string,
  dispute: Dispute,
  decision: 'keep' | 'remove',
  resolverName: string,
): Promise<DisputeOutcome> {
  const database = requireDb();
  const path = `rooms/${roomCode}/disputes/${dispute.id}`;
  const cleanResolver = resolverName.trim().slice(0, LIMITS.PLAYER_NAME_MAX) || 'Group Admin';

  const outcome: DisputeOutcome =
    decision === 'keep'
      ? 'kept'
      : dispute.kind === 'granted_bingo_challenge'
        ? 'claim_removed'
        : 'removed';

  const baseNote =
    decision === 'keep'
      ? `Tie-breaker by ${cleanResolver} — Kept as is.`
      : dispute.kind === 'granted_bingo_challenge'
        ? `Tie-breaker by ${cleanResolver} — Bingo claim removed.`
        : `Tie-breaker by ${cleanResolver} — Square removed for replacement.`;

  try {
    const extraNote = await applySquareRemovalSideEffect(roomCode, dispute, outcome);
    const finalNote = (extraNote ? `${baseNote} ${extraNote}` : baseNote).slice(
      0,
      LIMITS.DISPUTE_RESOLUTION_NOTE_MAX,
    );

    await updateDoc(doc(database, 'rooms', roomCode, 'disputes', dispute.id), {
      status: 'resolved',
      outcome,
      resolutionNote: finalNote,
      resolvedByName: cleanResolver,
      resolvedAt: serverTimestamp(),
    });

    const outcomeSummary =
      outcome === 'kept'
        ? `${dispute.targetPlayerName}'s square/bingo kept as is`
        : outcome === 'claim_removed'
          ? `${dispute.targetPlayerName}'s bingo claim removed`
          : `${dispute.targetPlayerName}'s square removed for replacement`;
    void postSystemBanterMessage(
      roomCode,
      `⚖️ Admin tie-breaker: ${outcomeSummary}.`,
      dispute.targetPlayerId,
    );

    return outcome;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeDisputeMessages(
  roomCode: string,
  disputeId: string,
  onData: (messages: DisputeMessage[]) => void,
  onError: (error: unknown) => void,
): Unsubscribe {
  const database = requireDb();
  const path = `rooms/${roomCode}/disputes/${disputeId}/messages`;
  const q = query(
    collection(database, 'rooms', roomCode, 'disputes', disputeId, 'messages'),
    limit(LIMITS.MAX_MESSAGES_QUERY),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => mapDisputeMessage(d.id, d.data()));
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

export async function postDisputeMessage(
  roomCode: string,
  disputeId: string,
  input: {
    authorName: string;
    authorAvatar?: string | null;
    playerId: string | null;
    text: string;
  },
): Promise<string> {
  const database = requireDb();
  const cleanText = input.text.trim().slice(0, LIMITS.MESSAGE_TEXT_MAX);
  if (!cleanText) {
    throw new Error('Write a message before sending.');
  }
  const cleanAuthor = input.authorName.trim().slice(0, LIMITS.PLAYER_NAME_MAX) || 'Player';
  const cleanAvatar = isSafePhotoUrl(input.authorAvatar) ? input.authorAvatar : null;
  const cleanPlayerId = sanitizeOptionalPlayerId(input.playerId);
  const messageId = generatePlayerId();
  const path = `rooms/${roomCode}/disputes/${disputeId}/messages/${messageId}`;

  try {
    await setDoc(doc(database, 'rooms', roomCode, 'disputes', disputeId, 'messages', messageId), {
      authorName: cleanAuthor,
      authorAvatar: cleanAvatar,
      playerId: cleanPlayerId,
      text: cleanText,
      createdAt: serverTimestamp(),
    });
    return messageId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteDisputeMessage(
  roomCode: string,
  disputeId: string,
  messageId: string,
): Promise<void> {
  const database = requireDb();
  const path = `rooms/${roomCode}/disputes/${disputeId}/messages/${messageId}`;
  try {
    await deleteDoc(doc(database, 'rooms', roomCode, 'disputes', disputeId, 'messages', messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncCaptainPendingAlertToOutbox(
  _room: Room,
  _players: Player[],
  _disputes: Dispute[],
): Promise<boolean> {
  // Automated follow-up and digest emails are disabled; email sending is strictly opt-in / manual recovery.
  return false;
}

export async function refreshCaptainPendingAlertByCode(_roomCode: string): Promise<void> {
  // Automated follow-up and digest emails are disabled.
}

export interface ViceCaptainNotifyResult {
  queued: boolean;
  sent: boolean;
  reason?: 'no_email' | 'not_configured' | 'send_failed';
}

export async function queueAndSendViceCaptainEmail(params: {
  room: Room;
  viceCaptain: Player;
  captainName: string;
  pendingCount: number;
  actionUrl: string;
}): Promise<ViceCaptainNotifyResult> {
  const email = params.viceCaptain.email.trim().toLowerCase();
  if (!isBasicValidEmail(email)) {
    return { queued: false, sent: false, reason: 'no_email' };
  }
  const database = requireDb();
  const todayIso = getTodayUtcIsoDate();
  const outboxId = `vc-${params.room.code}-${generatePlayerId().slice(0, 12)}`;
  const outboxRef = doc(database, 'emailOutbox', outboxId);
  const cleanViceName =
    params.viceCaptain.name.trim().slice(0, LIMITS.PLAYER_NAME_MAX) || 'Co-admin';
  const cleanRoomName =
    params.room.name.trim().slice(0, LIMITS.ROOM_NAME_MAX) || params.room.code;
  const cleanUrl = params.actionUrl.trim().slice(0, LIMITS.EMAIL_OUTBOX_URL_MAX);
  const summary =
    params.pendingCount > 0
      ? `You've been handed Co-admin duties for ${cleanRoomName} (${params.pendingCount} pending ${
          params.pendingCount === 1 ? 'item' : 'items'
        } waiting).`
      : `You've been handed Co-admin duties for ${cleanRoomName}.`;
  const subject = `Bells Bingo: You're now Co-admin for ${cleanRoomName} (${params.room.code})`.slice(
    0,
    LIMITS.EMAIL_OUTBOX_SUBJECT_MAX,
  );

  let queued = false;
  try {
    await setDoc(outboxRef, {
      recipientEmail: email,
      recipientName: cleanViceName,
      type: 'vice_captain_assigned',
      roomCode: params.room.code,
      roomName: cleanRoomName,
      subject,
      summary: summary.slice(0, LIMITS.EMAIL_OUTBOX_SUMMARY_MAX),
      actionUrl: cleanUrl,
      status: 'pending',
      digestDate: todayIso,
      createdAt: serverTimestamp(),
      sentAt: null,
    });
    queued = true;
  } catch (err) {
    console.error('Failed to queue Vice Captain notification in emailOutbox:', err);
  }

  try {
    const res = await fetch('/api/send-vice-captain-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to: email,
        viceName: cleanViceName,
        captainName: params.captainName.trim() || 'Group Admin',
        roomName: cleanRoomName,
        roomCode: params.room.code,
        pendingCount: params.pendingCount,
        actionUrl: cleanUrl,
      }),
    });
    if (res.ok) {
      const payload = (await res.json()) as { sent?: boolean; reason?: 'not_configured' | 'send_failed' };
      if (payload?.sent === true) {
        if (queued) {
          try {
            await updateDoc(outboxRef, {
              status: 'sent',
              sentAt: serverTimestamp(),
            });
          } catch {
            // Keep graceful.
          }
        }
        return { queued, sent: true };
      }
      return {
        queued,
        sent: false,
        reason: payload?.reason ?? 'not_configured',
      };
    }
    return { queued, sent: false, reason: 'send_failed' };
  } catch {
    return { queued, sent: false, reason: 'send_failed' };
  }
}

export interface SendSubmissionRemindersResult {
  sent: boolean;
  sentCount: number;
  failedCount: number;
  totalEligible: number;
  error?: string;
}

export async function sendSubmissionRemindersNow(params: {
  room: Room;
  approvedPlayers: Player[];
  baseUrl?: string;
}): Promise<SendSubmissionRemindersResult> {
  const eligible = findUnsubmittedApprovedPlayersWithEmail(params.approvedPlayers);
  if (eligible.length === 0) {
    return {
      sent: false,
      sentCount: 0,
      failedCount: 0,
      totalEligible: 0,
      error: 'No approved players with a saved email still need to submit their card.',
    };
  }

  const origin = params.baseUrl?.trim() || CANONICAL_APP_ORIGIN;
  const cleanOrigin = origin.replace(/\/+$/, '');
  const roomUrl = `${cleanOrigin}/?room=${encodeURIComponent(params.room.code)}`.slice(
    0,
    LIMITS.EMAIL_OUTBOX_URL_MAX,
  );
  const squareCount = normalizeSquareCount(params.room.squareCount);
  const seasonYear = normalizeSeasonYear(params.room.seasonYear);
  const cleanRoomName = params.room.name.trim().slice(0, LIMITS.ROOM_NAME_MAX) || params.room.code;
  const deadlineLabel = formatDateTimeLabel(params.room.submissionDeadlineAt);
  const todayIso = getTodayUtcIsoDate();

  const recipients = eligible.map((player) => {
    const filledCount = countFilledSquaresSimple(player.guesses);
    const personalUrl = `${cleanOrigin}/?room=${encodeURIComponent(
      params.room.code,
    )}&player=${encodeURIComponent(player.id)}`.slice(0, LIMITS.EMAIL_OUTBOX_URL_MAX);
    return {
      email: player.email.trim().toLowerCase(),
      name: player.name.trim().slice(0, LIMITS.PLAYER_NAME_MAX) || 'Player',
      filledCount,
      personalUrl,
    };
  });

  // Queue outbox entries in parallel (non-blocking if Firestore write encounters an issue).
  const outboxIds = new Map<string, string>();
  if (db) {
    await Promise.all(
      eligible.map(async (player) => {
        const outboxId = buildSubmissionReminderOutboxDocId(params.room.code, todayIso, player.id);
        const filledCount = countFilledSquaresSimple(player.guesses);
        const email = player.email.trim().toLowerCase();
        const personalUrl = `${cleanOrigin}/?room=${encodeURIComponent(
          params.room.code,
        )}&player=${encodeURIComponent(player.id)}`.slice(0, LIMITS.EMAIL_OUTBOX_URL_MAX);
        const summary = deadlineLabel
          ? `Reminder: ${filledCount}/${squareCount} squares filled for ${cleanRoomName}. Submission deadline: ${deadlineLabel}.`
          : `Reminder: ${filledCount}/${squareCount} squares filled for ${cleanRoomName}. Submit your card to lock it in!`;
        const subject = `Bells Bingo: Submit your card for ${cleanRoomName} (${params.room.code})`.slice(
          0,
          LIMITS.EMAIL_OUTBOX_SUBJECT_MAX,
        );
        try {
          const ref = doc(db!, 'emailOutbox', outboxId);
          const existing = await getDoc(ref);
          if (!existing.exists()) {
            await setDoc(ref, {
              recipientEmail: email,
              recipientName: player.name.trim().slice(0, LIMITS.PLAYER_NAME_MAX) || 'Player',
              type: 'card_submission_reminder',
              roomCode: params.room.code,
              roomName: cleanRoomName,
              subject,
              summary: summary.slice(0, LIMITS.EMAIL_OUTBOX_SUMMARY_MAX),
              actionUrl: personalUrl,
              status: 'pending',
              digestDate: todayIso,
              createdAt: serverTimestamp(),
              sentAt: null,
            });
          } else if (existing.data().status === 'pending') {
            await updateDoc(ref, {
              recipientEmail: email,
              recipientName: player.name.trim().slice(0, LIMITS.PLAYER_NAME_MAX) || 'Player',
              roomName: cleanRoomName,
              subject,
              summary: summary.slice(0, LIMITS.EMAIL_OUTBOX_SUMMARY_MAX),
              actionUrl: personalUrl,
            });
          }
          outboxIds.set(email, outboxId);
        } catch (err) {
          console.error('[reminders] Failed queuing outbox doc:', err);
        }
      }),
    );
  }

  try {
    const response = await fetch('/api/send-submission-reminder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomName: cleanRoomName,
        roomCode: params.room.code,
        squareCount,
        seasonYear,
        submissionDeadlineAt: params.room.submissionDeadlineAt ?? null,
        returnUrl: roomUrl,
        recipients,
      }),
    });

    const payload = (await response.json().catch(() => null)) as {
      sent?: boolean;
      sentCount?: number;
      failedCount?: number;
      deliveredEmails?: string[];
      failedEmails?: string[];
      error?: string;
    } | null;

    // Update outbox doc statuses if we created any.
    if (db && payload) {
      const delivered = new Set((payload.deliveredEmails ?? []).map((e) => e.toLowerCase()));
      const failed = new Set((payload.failedEmails ?? []).map((e) => e.toLowerCase()));
      await Promise.all(
        Array.from(outboxIds.entries()).map(async ([email, outboxId]) => {
          const nextStatus: 'sent' | 'failed' | null = delivered.has(email)
            ? 'sent'
            : failed.has(email)
              ? 'failed'
              : null;
          if (!nextStatus) return;
          try {
            await updateDoc(doc(db!, 'emailOutbox', outboxId), {
              status: nextStatus,
              sentAt: nextStatus === 'sent' ? serverTimestamp() : null,
            });
          } catch {
            // Non-blocking status sync.
          }
        }),
      );
    }

    if (!response.ok || payload?.sent !== true) {
      return {
        sent: false,
        sentCount: payload?.sentCount ?? 0,
        failedCount: payload?.failedCount ?? eligible.length,
        totalEligible: eligible.length,
        error:
          payload?.error ||
          `Could not send reminder emails (HTTP ${response.status}).`,
      };
    }

    return {
      sent: true,
      sentCount: payload.sentCount ?? eligible.length,
      failedCount: payload.failedCount ?? 0,
      totalEligible: eligible.length,
    };
  } catch {
    return {
      sent: false,
      sentCount: 0,
      failedCount: eligible.length,
      totalEligible: eligible.length,
      error: 'Could not reach the reminder email service. Please try again.',
    };
  }
}

export async function loadEmailPreferences(
  email: string,
): Promise<NotificationPreferences | null> {
  if (!db) return null;
  const emailHash = await hashEmailForPreferences(email);
  if (!emailHash) return null;
  try {
    const snap = await getDoc(doc(db, 'emailPreferences', emailHash));
    if (!snap.exists()) return null;
    return normalizeNotificationPreferences(snap.data());
  } catch (err) {
    console.error('[emailPreferences] Failed loading preferences:', err);
    return null;
  }
}

export async function saveEmailPreferences(
  email: string,
  prefs: NotificationPreferences,
): Promise<boolean> {
  if (!db) return false;
  const emailHash = await hashEmailForPreferences(email);
  if (!emailHash) return false;
  const normalized = normalizeNotificationPreferences(prefs);
  const ref = doc(db, 'emailPreferences', emailHash);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        captainDigestFrequency: normalized.captainDigestFrequency,
        playerSubmissionReminders: normalized.playerSubmissionReminders,
        playerDisputeAlerts: normalized.playerDisputeAlerts,
        playerWeeklySummary: normalized.playerWeeklySummary,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        emailHash,
        captainDigestFrequency: normalized.captainDigestFrequency,
        playerSubmissionReminders: normalized.playerSubmissionReminders,
        playerDisputeAlerts: normalized.playerDisputeAlerts,
        playerWeeklySummary: normalized.playerWeeklySummary,
        lastCaptainDigestSentAt: null,
        lastPlayerSummarySentAt: null,
        updatedAt: serverTimestamp(),
      });
    }
    return true;
  } catch (err) {
    console.error('[emailPreferences] Failed saving preferences:', err);
    return false;
  }
}

export async function fetchAdminHubSummary(params: {
  recentGroups: RecentGroup[];
  currentUserId: string | null;
  currentEmail: string;
}): Promise<AdminHubSummary> {
  const empty: AdminHubSummary = {
    groups: [],
    managedGroupCount: 0,
    groupsWithPendingCount: 0,
    totalApprovals: 0,
    totalBoards: 0,
    totalDisputes: 0,
    totalPending: 0,
  };
  if (!db || params.recentGroups.length === 0) return empty;

  const uniqueGroups = new Map<string, RecentGroup>();
  for (const g of params.recentGroups) {
    const code = g.roomCode.trim().toUpperCase();
    if (!LIMITS.ROOM_CODE_PATTERN.test(code)) continue;
    if (!uniqueGroups.has(code)) uniqueGroups.set(code, g);
  }

  const normalizedEmail = params.currentEmail.trim().toLowerCase();
  const summaries: AdminHubGroupSummary[] = [];

  await Promise.allSettled(
    Array.from(uniqueGroups.values()).map(async (group) => {
      const code = group.roomCode.trim().toUpperCase();
      const room = await fetchRoom(code);
      if (!room) return;

      const [playersSnap, disputesSnap] = await Promise.all([
        getDocs(
          query(
            collection(db!, 'rooms', code, 'players'),
            where('status', 'in', ['pending', 'approved']),
            limit(LIMITS.MAX_PLAYERS_QUERY),
          ),
        ),
        getDocs(
          query(
            collection(db!, 'rooms', code, 'disputes'),
            where('status', 'in', ['open', 'awaiting_captain']),
            limit(LIMITS.MAX_DISPUTES_QUERY),
          ),
        ),
      ]);

      const players = playersSnap.docs.map((d) => mapPlayer(d.id, d.data()));
      const disputes = disputesSnap.docs.map((d) => mapDispute(d.id, d.data()));

      const matchingPlayer = players.find((p) => {
        if (group.playerId && p.id === group.playerId) return true;
        if (params.currentUserId && p.userId && p.userId === params.currentUserId) return true;
        if (normalizedEmail && p.email && p.email.trim().toLowerCase() === normalizedEmail) {
          return true;
        }
        return false;
      });

      const isOriginalAdmin =
        readCoordinatorUnlocked(code) ||
        group.isCoordinator ||
        Boolean(params.currentUserId && room.creatorUserId === params.currentUserId) ||
        Boolean(
          matchingPlayer &&
            (isCoordinatorPlayer(matchingPlayer) ||
              (room.captainId && matchingPlayer.id === room.captainId)),
        );
      const isCoAdmin = Boolean(matchingPlayer && isActiveViceCaptain(room, matchingPlayer.id));

      if (!isOriginalAdmin && !isCoAdmin) return;

      const coAdminPowers = getCoAdminPowersForRoom(room);
      const canReviewBoards = isOriginalAdmin || coAdminPowers.reviewBoards;

      const pendingApprovals: AdminHubItem[] = [];
      const submittedBoards: AdminHubItem[] = [];
      const openDisputes: AdminHubItem[] = [];
      const seenPlayerIds = new Set<string>();

      // Unused legacy disputes read kept safe for compatibility with older rooms
      void disputes;

      if (canReviewBoards) {
        for (const p of players) {
          if (seenPlayerIds.has(p.id)) continue;
          seenPlayerIds.add(p.id);

          const queriedSquares = p.guesses.filter(
            (g) => g.text.trim().length > 0 && getGuessReviewStatus(g, false) === 'queried',
          );
          const rejectedSquares = p.guesses.filter(
            (g) => g.text.trim().length > 0 && getGuessReviewStatus(g, false) === 'rejected',
          );
          const wholeBoardRejected = p.boardStatus === 'rejected';
          const legacyPendingClaims = p.guesses.filter(
            (g) =>
              g.text.trim().length > 0 &&
              (getGuessStatus(g) === 'pending' || getGuessStatus(g) === 'replacement_pending'),
          );
          const factCheckCount = p.factCheckFlags?.length ?? 0;

          if (queriedSquares.length > 0) {
            submittedBoards.push({
              id: `query:${code}:${p.id}`,
              roomCode: code,
              roomName: room.name,
              kind: 'board_review',
              title: `${p.name || 'Player'} · ${queriedSquares.length} ${
                queriedSquares.length === 1 ? 'query' : 'queries'
              }`,
              subtitle: 'Open clarification query',
              target: 'review-boards',
            });
          } else if (wholeBoardRejected || rejectedSquares.length > 0) {
            const count = rejectedSquares.length > 0 ? rejectedSquares.length : 1;
            submittedBoards.push({
              id: `reject:${code}:${p.id}`,
              roomCode: code,
              roomName: room.name,
              kind: 'board_review',
              title: `${p.name || 'Player'} · Rejected`,
              subtitle:
                rejectedSquares.length > 0
                  ? `${count} rejected ${count === 1 ? 'square' : 'squares'} awaiting tweak`
                  : 'Card returned for tweaks',
              target: 'review-boards',
            });
          } else if (legacyPendingClaims.length > 0 || factCheckCount > 0) {
            const totalFlags = legacyPendingClaims.length + factCheckCount;
            submittedBoards.push({
              id: `flag:${code}:${p.id}`,
              roomCode: code,
              roomName: room.name,
              kind: 'board_review',
              title: `${p.name || 'Player'} · ${totalFlags} ${
                totalFlags === 1 ? 'flag' : 'flags'
              }`,
              subtitle:
                legacyPendingClaims.length > 0
                  ? `${legacyPendingClaims.length} claimed ${
                      legacyPendingClaims.length === 1 ? 'square' : 'squares'
                    } to check`
                  : `${factCheckCount} automated check ${
                      factCheckCount === 1 ? 'note' : 'notes'
                    }`,
              target: 'review-boards',
            });
          }
        }
      }

      summaries.push({
        roomCode: code,
        roomName: room.name,
        pendingApprovals,
        submittedBoards,
        openDisputes,
        totalPending: pendingApprovals.length + submittedBoards.length + openDisputes.length,
      });
    }),
  );

  summaries.sort((a, b) => {
    if (b.totalPending !== a.totalPending) return b.totalPending - a.totalPending;
    return a.roomName.localeCompare(b.roomName, undefined, { sensitivity: 'base' });
  });

  const totalApprovals = summaries.reduce((s, g) => s + g.pendingApprovals.length, 0);
  const totalBoards = summaries.reduce((s, g) => s + g.submittedBoards.length, 0);
  const totalDisputes = summaries.reduce((s, g) => s + g.openDisputes.length, 0);
  const totalPending = totalApprovals + totalBoards + totalDisputes;
  const groupsWithPendingCount = summaries.filter((g) => g.totalPending > 0).length;

  return {
    groups: summaries,
    managedGroupCount: summaries.length,
    groupsWithPendingCount,
    totalApprovals,
    totalBoards,
    totalDisputes,
    totalPending,
  };
}

export interface UserCardEntry {
  room: Room;
  player: Player;
  squareCount: number;
}

export interface FetchAllUserCardsResult {
  activeCards: UserCardEntry[];
  draftCount: number;
  failedCount: number;
}

/**
 * Fetches the current user's locked/active bingo cards across all known groups
 * using bounded one-time reads (getDoc per saved playerId, or bounded userId query).
 */
export async function fetchAllUserCards(params: {
  recentGroups: RecentGroup[];
  currentUserId: string | null;
}): Promise<FetchAllUserCardsResult> {
  if (!db || params.recentGroups.length === 0) {
    return { activeCards: [], draftCount: 0, failedCount: 0 };
  }

  const uniqueGroups = new Map<string, RecentGroup>();
  for (const g of params.recentGroups) {
    const code = g.roomCode.trim().toUpperCase();
    if (!LIMITS.ROOM_CODE_PATTERN.test(code)) continue;
    if (!uniqueGroups.has(code)) uniqueGroups.set(code, g);
  }

  const activeCards: UserCardEntry[] = [];
  let draftCount = 0;
  let failedCount = 0;

  const results = await Promise.allSettled(
    Array.from(uniqueGroups.values()).map(async (group) => {
      const code = group.roomCode.trim().toUpperCase();
      const room = await fetchRoom(code);
      if (!room) return;

      let player: Player | null = null;
      if (group.playerId && LIMITS.PLAYER_ID_PATTERN.test(group.playerId)) {
        player = await fetchPlayer(code, group.playerId);
      }
      if (!player && params.currentUserId) {
        player = await findPlayerByUserId(code, params.currentUserId);
      }
      if (!player) return;

      const squareCount = normalizeSquareCount(room.squareCount);
      const isActive = isPlayerBoardSubmitted(player) && player.boardStatus !== 'rejected';
      if (isActive) {
        activeCards.push({
          room,
          player: {
            ...player,
            guesses: normalizeGuessesForCount(player.guesses, squareCount),
          },
          squareCount,
        });
      } else {
        draftCount += 1;
      }
    }),
  );

  for (const r of results) {
    if (r.status === 'rejected') failedCount += 1;
  }

  activeCards.sort((a, b) =>
    a.room.name.localeCompare(b.room.name, undefined, { sensitivity: 'base' }),
  );

  return { activeCards, draftCount, failedCount };
}

export interface PossibleHitWithContext {
  hit: PossibleHit;
  room: Room;
  player: Player;
  squareIndex: number;
}

function mapPossibleHit(id: string, data: DocumentData): PossibleHit | null {
  const roomCode = typeof data.roomCode === 'string' ? data.roomCode.trim().toUpperCase() : '';
  const playerId = typeof data.playerId === 'string' ? data.playerId.trim() : '';
  const squareId = typeof data.squareId === 'string' ? data.squareId.trim() : '';
  const predictionText =
    typeof data.predictionText === 'string' ? data.predictionText.trim() : '';
  const headline = typeof data.headline === 'string' ? data.headline.trim() : '';
  const sourceUrl = normalizeExternalSourceUrl(
    typeof data.sourceUrl === 'string' ? data.sourceUrl : null,
  );
  if (
    !LIMITS.ROOM_CODE_PATTERN.test(roomCode) ||
    !LIMITS.PLAYER_ID_PATTERN.test(playerId) ||
    !VALID_SQUARE_ID_SET.has(squareId) ||
    !predictionText ||
    !headline ||
    !sourceUrl
  ) {
    return null;
  }

  const rawStatus = data.status;
  const status: PossibleHitStatus =
    rawStatus === 'claimed' || rawStatus === 'dismissed' ? rawStatus : 'pending';
  const roomName =
    typeof data.roomName === 'string' && data.roomName.trim()
      ? data.roomName.trim().slice(0, LIMITS.ROOM_NAME_MAX)
      : roomCode;
  const playerName =
    typeof data.playerName === 'string' && data.playerName.trim()
      ? data.playerName.trim().slice(0, LIMITS.PLAYER_NAME_MAX)
      : 'Player';
  const sourceTitle =
    typeof data.sourceTitle === 'string' && data.sourceTitle.trim()
      ? data.sourceTitle.trim().slice(0, LIMITS.POSSIBLE_HIT_SOURCE_TITLE_MAX)
      : null;
  const checkedAt = sanitizeOptionalIsoTimestamp(data.checkedAt) ?? getNowIsoTimestamp();
  const snoozedUntil = sanitizeOptionalIsoTimestamp(data.snoozedUntil);

  return {
    id,
    roomCode,
    roomName,
    playerId,
    playerName,
    squareId,
    predictionText,
    headline: headline.slice(0, LIMITS.POSSIBLE_HIT_HEADLINE_MAX),
    sourceUrl,
    sourceTitle,
    checkedAt,
    status,
    snoozedUntil,
    createdAt: data.createdAt ?? null,
    updatedAt: data.updatedAt ?? null,
  };
}

export async function ensureWatchRoomSynced(
  room: Pick<Room, 'code' | 'name' | 'seasonYear' | 'gameFinalised'>,
): Promise<void> {
  if (!db) return;
  const code = room.code.trim().toUpperCase();
  if (!LIMITS.ROOM_CODE_PATTERN.test(code)) return;
  const cleanName = room.name.trim().slice(0, LIMITS.ROOM_NAME_MAX) || code;
  try {
    await setDoc(doc(db, 'watchRooms', code), {
      roomCode: code,
      roomName: cleanName,
      seasonYear: normalizeSeasonYear(room.seasonYear),
      active: room.gameFinalised !== true,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking sync for scheduled weekly scans
  }
}

export async function syncWatchRoomByCode(roomCode: string): Promise<void> {
  const code = roomCode.trim().toUpperCase();
  if (!LIMITS.ROOM_CODE_PATTERN.test(code)) return;
  try {
    const room = await fetchRoom(code);
    if (!room) return;
    await ensureWatchRoomSynced(room);
  } catch {
    // Non-blocking
  }
}

function doesHitMatchOpenSquare(
  hit: PossibleHit,
  player: Player,
  squareCount?: number,
): number {
  const safeCount = normalizeSquareCount(squareCount ?? player.guesses.length);
  const guesses = normalizeGuessesForCount(player.guesses, safeCount);
  const squareIndex = guesses.findIndex((g) => g.id === hit.squareId);
  if (squareIndex === -1) return -1;
  const guess = guesses[squareIndex];
  if (!guess) return -1;
  if (guess.crossedOff || getGuessStatus(guess) !== 'open') return -1;
  if (guess.text.trim() !== hit.predictionText.trim()) return -1;
  return squareIndex;
}

export function subscribeRoomPendingPossibleHits(
  roomCode: string,
  onData: (hits: PossibleHit[]) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  const database = requireDb();
  const code = roomCode.trim().toUpperCase();
  const path = `rooms/${code}/possibleHits`;
  const q = query(
    collection(database, 'rooms', code, 'possibleHits'),
    where('status', '==', 'pending'),
    limit(LIMITS.MAX_POSSIBLE_HITS_QUERY),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const hits: PossibleHit[] = [];
      snapshot.docs.forEach((d) => {
        const mapped = mapPossibleHit(d.id, d.data());
        if (mapped) hits.push(mapped);
      });
      hits.sort((a, b) => b.checkedAt.localeCompare(a.checkedAt));
      onData(hits);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    },
  );
}

export async function fetchPendingPlayerPossibleHitsAcrossGroups(params: {
  recentGroups: RecentGroup[];
  currentUserId: string | null;
}): Promise<PossibleHitWithContext[]> {
  if (!db || params.recentGroups.length === 0) return [];

  const uniqueGroups = new Map<string, RecentGroup>();
  for (const g of params.recentGroups) {
    const code = g.roomCode.trim().toUpperCase();
    if (!LIMITS.ROOM_CODE_PATTERN.test(code)) continue;
    if (!uniqueGroups.has(code)) uniqueGroups.set(code, g);
  }

  const collected: PossibleHitWithContext[] = [];

  await Promise.allSettled(
    Array.from(uniqueGroups.values()).map(async (group) => {
      const code = group.roomCode.trim().toUpperCase();
      const [room, hitsSnap] = await Promise.all([
        fetchRoom(code),
        getDocs(
          query(
            collection(db!, 'rooms', code, 'possibleHits'),
            where('status', '==', 'pending'),
            limit(LIMITS.MAX_POSSIBLE_HITS_QUERY),
          ),
        ),
      ]);
      if (!room || hitsSnap.empty) return;

      let player: Player | null = null;
      if (group.playerId && LIMITS.PLAYER_ID_PATTERN.test(group.playerId)) {
        player = await fetchPlayer(code, group.playerId);
      }
      if (!player && params.currentUserId) {
        player = await findPlayerByUserId(code, params.currentUserId);
      }
      if (!player) return;

      for (const hitDoc of hitsSnap.docs) {
        const hit = mapPossibleHit(hitDoc.id, hitDoc.data());
        if (!hit || hit.playerId !== player.id) continue;
        if (isPossibleHitHiddenLocally(hit)) continue;
        const squareIndex = doesHitMatchOpenSquare(hit, player, room.squareCount);
        if (squareIndex === -1) continue;
        collected.push({ hit, room, player, squareIndex });
      }
    }),
  );

  collected.sort((a, b) => {
    const timeDiff = b.hit.checkedAt.localeCompare(a.hit.checkedAt);
    if (timeDiff !== 0) return timeDiff;
    return a.room.name.localeCompare(b.room.name, undefined, { sensitivity: 'base' });
  });

  return collected;
}

export async function fetchAdminPossibleHitsAcrossGroups(params: {
  recentGroups: RecentGroup[];
  currentUserId: string | null;
  currentEmail: string;
}): Promise<PossibleHitWithContext[]> {
  if (!db || params.recentGroups.length === 0) return [];

  const uniqueGroups = new Map<string, RecentGroup>();
  for (const g of params.recentGroups) {
    const code = g.roomCode.trim().toUpperCase();
    if (!LIMITS.ROOM_CODE_PATTERN.test(code)) continue;
    if (!uniqueGroups.has(code)) uniqueGroups.set(code, g);
  }

  const normalizedEmail = params.currentEmail.trim().toLowerCase();
  const results: PossibleHitWithContext[] = [];

  await Promise.allSettled(
    Array.from(uniqueGroups.values()).map(async (group) => {
      const code = group.roomCode.trim().toUpperCase();
      const room = await fetchRoom(code);
      if (!room) return;

      const [playersSnap, hitsSnap] = await Promise.all([
        getDocs(
          query(
            collection(db!, 'rooms', code, 'players'),
            where('status', 'in', ['pending', 'approved']),
            limit(LIMITS.MAX_PLAYERS_QUERY),
          ),
        ),
        getDocs(
          query(
            collection(db!, 'rooms', code, 'possibleHits'),
            where('status', '==', 'pending'),
            limit(LIMITS.MAX_POSSIBLE_HITS_QUERY),
          ),
        ),
      ]);

      if (hitsSnap.empty) return;

      const players = playersSnap.docs.map((d) => mapPlayer(d.id, d.data()));
      const matchingPlayer = players.find((p) => {
        if (group.playerId && p.id === group.playerId) return true;
        if (params.currentUserId && p.userId && p.userId === params.currentUserId) return true;
        if (normalizedEmail && p.email && p.email.trim().toLowerCase() === normalizedEmail) {
          return true;
        }
        return false;
      });

      const isOriginalAdmin =
        readCoordinatorUnlocked(code) ||
        group.isCoordinator ||
        Boolean(params.currentUserId && room.creatorUserId === params.currentUserId) ||
        Boolean(
          matchingPlayer &&
            (isCoordinatorPlayer(matchingPlayer) ||
              (room.captainId && matchingPlayer.id === room.captainId)),
        );
      const isCoAdmin = Boolean(matchingPlayer && isActiveViceCaptain(room, matchingPlayer.id));

      if (!isOriginalAdmin && !isCoAdmin) return;
      const canReview = isOriginalAdmin || getCoAdminPowersForRoom(room).reviewBoards;
      if (!canReview) return;

      const playersById = new Map(players.map((p) => [p.id, p]));
      for (const hitDoc of hitsSnap.docs) {
        const hit = mapPossibleHit(hitDoc.id, hitDoc.data());
        if (!hit) continue;
        const targetPlayer = playersById.get(hit.playerId);
        if (!targetPlayer) continue;
        const squareIndex = doesHitMatchOpenSquare(hit, targetPlayer, room.squareCount);
        if (squareIndex === -1) continue;
        results.push({ hit, room, player: targetPlayer, squareIndex });
      }
    }),
  );

  results.sort((a, b) => {
    const roomDiff = a.room.name.localeCompare(b.room.name, undefined, { sensitivity: 'base' });
    if (roomDiff !== 0) return roomDiff;
    const playerDiff = a.player.name.localeCompare(b.player.name, undefined, { sensitivity: 'base' });
    if (playerDiff !== 0) return playerDiff;
    return b.hit.checkedAt.localeCompare(a.hit.checkedAt);
  });

  return results;
}

export async function claimPossibleHit(params: {
  hit: PossibleHit;
  player: Player;
}): Promise<Guess[]> {
  const database = requireDb();
  const { hit, player } = params;
  const squareIndex = player.guesses.findIndex((g) => g.id === hit.squareId);
  if (squareIndex === -1) {
    throw new Error('Could not find that square on the board.');
  }
  const proofSummary = `${hit.headline} — ${hit.sourceUrl}`.slice(0, LIMITS.PROOF_NOTE_MAX);
  const updatedGuesses = await confirmBingoSquare(
    hit.roomCode,
    player,
    squareIndex,
    proofSummary,
  );
  try {
    const hitRef = doc(database, 'rooms', hit.roomCode, 'possibleHits', hit.id);
    const snap = await getDoc(hitRef);
    if (snap.exists() && snap.data().status === 'pending') {
      await updateDoc(hitRef, {
        status: 'claimed',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    console.error('[possibleHits] Non-blocking status sync after claim:', err);
  }
  return updatedGuesses;
}

export async function dismissPossibleHit(
  roomCode: string,
  hitId: string,
): Promise<void> {
  const database = requireDb();
  const code = roomCode.trim().toUpperCase();
  writePossibleHitDismissedLocal(hitId);
  const path = `rooms/${code}/possibleHits/${hitId}`;
  try {
    const hitRef = doc(database, 'rooms', code, 'possibleHits', hitId);
    const snap = await getDoc(hitRef);
    if (snap.exists() && snap.data().status === 'pending') {
      await updateDoc(hitRef, {
        status: 'dismissed',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function snoozePossibleHit(
  roomCode: string,
  hitId: string,
  durationMs: number = DEFAULT_POSSIBLE_HIT_SNOOZE_MS,
): Promise<void> {
  const database = requireDb();
  const code = roomCode.trim().toUpperCase();
  const untilMs = Date.now() + Math.max(60_000, durationMs);
  const snoozedUntil = new Date(untilMs).toISOString();
  writePossibleHitSnoozedLocal(hitId, durationMs);
  const path = `rooms/${code}/possibleHits/${hitId}`;
  try {
    const hitRef = doc(database, 'rooms', code, 'possibleHits', hitId);
    const snap = await getDoc(hitRef);
    if (snap.exists() && snap.data().status === 'pending') {
      await updateDoc(hitRef, {
        snoozedUntil,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function triggerBingoWatchScan(
  roomCodes: string[],
  forceRefresh = false,
): Promise<BingoWatchScanResponse> {
  const uniqueCodes = Array.from(
    new Set(
      roomCodes
        .map((c) => c.trim().toUpperCase())
        .filter((c) => LIMITS.ROOM_CODE_PATTERN.test(c)),
    ),
  ).slice(0, 25);

  if (uniqueCodes.length === 0) {
    throw new Error('No managed rooms available to scan.');
  }

  await Promise.allSettled(uniqueCodes.map((code) => syncWatchRoomByCode(code)));

  const response = await fetch('/api/cron/bingo-watch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      roomCodes: uniqueCodes,
      forceRefresh,
    }),
  });

  const payload = (await response.json().catch(() => null)) as
    | (Partial<BingoWatchScanResponse> & { error?: string })
    | null;

  if (!response.ok || payload?.ok !== true) {
    throw new Error(
      payload?.error || `Weekly scan failed (HTTP ${response.status}). Please try again.`,
    );
  }

  return {
    ok: true,
    scannedRooms: payload.scannedRooms ?? 0,
    distinctPredictions: payload.distinctPredictions ?? 0,
    cacheHits: payload.cacheHits ?? 0,
    webChecksRun: payload.webChecksRun ?? 0,
    matchesFound: payload.matchesFound ?? 0,
    hitsCreatedOrUpdated: payload.hitsCreatedOrUpdated ?? 0,
    checkedAt: payload.checkedAt ?? getNowIsoTimestamp(),
  };
}


