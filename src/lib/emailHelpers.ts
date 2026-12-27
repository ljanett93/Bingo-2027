export interface PendingCaptainCounts {
  playersWaiting: number;
  boardsWaiting: number;
  claimsWaiting: number;
  tiedDisputes: number;
  replacementsWaiting: number;
  total: number;
}

export interface EmailParticipantLike {
  id: string;
  name: string;
  email: string;
  status: string;
  role?: string;
  isCoordinator?: boolean;
  boardLocked?: boolean;
  boardStatus?: string;
  captainApproved?: boolean;
  guesses?: Array<{
    text?: string;
    crossedOff?: boolean;
    status?: string;
  }>;
}

export interface EmailRoomLike {
  code: string;
  name: string;
  captainId?: string | null;
  viceCaptainId?: string | null;
  delegatedToVice?: boolean;
}

export interface EmailDisputeLike {
  status: string;
}

export const BASIC_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isBasicValidEmail(email: string | null | undefined): boolean {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  return trimmed.length >= 3 && trimmed.length <= 160 && BASIC_EMAIL_PATTERN.test(trimmed);
}

export function getTodayUtcIsoDate(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function getGuessStatusSimple(guess: {
  text?: string;
  crossedOff?: boolean;
  status?: string;
}): string {
  if (
    guess.status === 'open' ||
    guess.status === 'pending' ||
    guess.status === 'confirmed' ||
    guess.status === 'replacement_required' ||
    guess.status === 'replacement_pending'
  ) {
    return guess.status;
  }
  return guess.crossedOff ? 'confirmed' : 'open';
}

export function computePendingCaptainCounts(
  players: EmailParticipantLike[],
  disputes: EmailDisputeLike[] = [],
): PendingCaptainCounts {
  let playersWaiting = 0;
  let boardsWaiting = 0;
  let claimsWaiting = 0;
  let replacementsWaiting = 0;

  for (const player of players) {
    const isSubmitted = player.boardLocked === true || player.boardStatus === 'locked';
    const isAwaitingBoardReview =
      isSubmitted && player.boardStatus !== 'rejected' && player.captainApproved !== true;

    if (player.status === 'pending' && !isSubmitted) {
      playersWaiting += 1;
    }
    if ((player.status === 'pending' || player.status === 'approved') && isAwaitingBoardReview) {
      boardsWaiting += 1;
    }
    if (player.status === 'approved' || player.status === 'pending') {
      for (const guess of player.guesses ?? []) {
        const status = getGuessStatusSimple(guess);
        if (status === 'pending' && (guess.text ?? '').trim().length > 0) {
          claimsWaiting += 1;
        } else if (status === 'replacement_pending' && (guess.text ?? '').trim().length > 0) {
          replacementsWaiting += 1;
        }
      }
    }
  }

  let tiedDisputes = 0;
  for (const dispute of disputes) {
    if (dispute.status === 'awaiting_captain') {
      tiedDisputes += 1;
    }
  }

  const total =
    playersWaiting + boardsWaiting + claimsWaiting + tiedDisputes + replacementsWaiting;

  return {
    playersWaiting,
    boardsWaiting,
    claimsWaiting,
    tiedDisputes,
    replacementsWaiting,
    total,
  };
}

function joinListNatural(parts: string[]): string {
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`;
}

export function formatPendingActionsSummary(
  counts: PendingCaptainCounts,
  roomName: string,
): string {
  const parts: string[] = [];
  if (counts.playersWaiting > 0) {
    parts.push(`${counts.playersWaiting} ${counts.playersWaiting === 1 ? 'player' : 'players'}`);
  }
  if (counts.boardsWaiting > 0) {
    parts.push(`${counts.boardsWaiting} ${counts.boardsWaiting === 1 ? 'board' : 'boards'}`);
  }
  if (counts.claimsWaiting > 0) {
    parts.push(
      `${counts.claimsWaiting} ${counts.claimsWaiting === 1 ? 'bingo claim' : 'bingo claims'}`,
    );
  }
  if (counts.replacementsWaiting > 0) {
    parts.push(
      `${counts.replacementsWaiting} ${counts.replacementsWaiting === 1 ? 'replacement' : 'replacements'}`,
    );
  }
  if (counts.tiedDisputes > 0) {
    parts.push(
      `${counts.tiedDisputes} ${counts.tiedDisputes === 1 ? 'tie-break dispute' : 'tie-break disputes'}`,
    );
  }

  if (parts.length === 0) {
    return `No pending items waiting in ${roomName}`;
  }

  return `${joinListNatural(parts)} waiting in ${roomName}`;
}

export function resolveActiveLeaderForEmail<T extends EmailParticipantLike>(
  room: EmailRoomLike,
  players: T[],
): { player: T | null; isViceCaptain: boolean } {
  const findOriginalCaptain = (): T | null => {
    if (room.captainId) {
      const byId = players.find((p) => p.id === room.captainId);
      if (byId) return byId;
    }
    const coord = players.find(
      (p) => p.isCoordinator === true || p.role === 'coordinator',
    );
    return coord ?? null;
  };

  if (room.delegatedToVice && room.viceCaptainId) {
    const vice = players.find((p) => p.id === room.viceCaptainId && p.status === 'approved');
    if (vice && isBasicValidEmail(vice.email)) {
      return { player: vice, isViceCaptain: true };
    }
  }

  return { player: findOriginalCaptain(), isViceCaptain: false };
}

export function buildCaptainOutboxDocId(roomCode: string, digestDate: string): string {
  return `captain-${roomCode}-${digestDate}`;
}

export function buildSubmissionReminderOutboxDocId(
  roomCode: string,
  digestDate: string,
  playerId: string,
): string {
  const safeSuffix = playerId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12);
  return `rem-${roomCode}-${digestDate}-${safeSuffix}`;
}

export function countFilledSquaresSimple(
  guesses: Array<{ text?: string }> | undefined,
): number {
  if (!Array.isArray(guesses)) return 0;
  let filled = 0;
  for (const g of guesses) {
    if (typeof g?.text === 'string' && g.text.trim().length > 0) filled += 1;
  }
  return filled;
}

export function findUnsubmittedApprovedPlayersWithEmail<T extends EmailParticipantLike>(
  players: T[],
): T[] {
  return players.filter(
    (p) =>
      p.status === 'approved' &&
      p.boardLocked !== true &&
      isBasicValidEmail(p.email),
  );
}

const LOCAL_DATETIME_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$/;

export function formatDateTimeLabel(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!LOCAL_DATETIME_PATTERN.test(trimmed)) return null;
  const [datePart, timePart] = trimmed.split('T');
  const [yearStr, monthStr, dayStr] = datePart.split('-');
  const date = new Date(Date.UTC(Number(yearStr), Number(monthStr) - 1, Number(dayStr)));
  if (Number.isNaN(date.getTime())) return null;
  const formattedDate = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
  return `${formattedDate}, ${timePart}`;
}

export type DigestFrequency = 'threshold_or_weekly' | 'weekly' | 'daily' | 'off';

export interface OutboxDigestCandidate {
  id: string;
  recipientEmail: string;
  recipientName: string;
  type: 'captain_pending_actions' | 'vice_captain_assigned';
  roomCode: string;
  roomName: string;
  subject: string;
  summary: string;
  actionUrl: string;
  digestDate: string;
  pendingCounts?: PendingCaptainCounts | null;
}

export interface DeduplicatedRoomDigestItem extends OutboxDigestCandidate {
  mergedIds: string[];
  effectivePendingCount: number;
}

export function normalizePendingCounts(raw: unknown): PendingCaptainCounts | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Partial<PendingCaptainCounts>;
  const safeInt = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
  const playersWaiting = safeInt(rec.playersWaiting);
  const boardsWaiting = safeInt(rec.boardsWaiting);
  const claimsWaiting = safeInt(rec.claimsWaiting);
  const tiedDisputes = safeInt(rec.tiedDisputes);
  const replacementsWaiting = safeInt(rec.replacementsWaiting);
  const computedTotal =
    playersWaiting + boardsWaiting + claimsWaiting + tiedDisputes + replacementsWaiting;
  const rawTotal = safeInt(rec.total);
  return {
    playersWaiting,
    boardsWaiting,
    claimsWaiting,
    tiedDisputes,
    replacementsWaiting,
    total: Math.max(computedTotal, rawTotal),
  };
}

/**
 * Collapses multiple pending outbox entries for the same roomCode into one clean card.
 * Keeps vice_captain_assigned and captain_pending_actions consolidated per room while
 * remembering every underlying outbox doc ID so delivery status updates all of them.
 */
export function deduplicateDigestItemsByRoom(
  items: OutboxDigestCandidate[],
): DeduplicatedRoomDigestItem[] {
  const byRoom = new Map<string, {
    pendingItems: OutboxDigestCandidate[];
    vcItems: OutboxDigestCandidate[];
    mergedIds: string[];
  }>();

  for (const item of items) {
    const key = (item.roomCode || item.roomName || item.id).trim().toUpperCase();
    let bucket = byRoom.get(key);
    if (!bucket) {
      bucket = { pendingItems: [], vcItems: [], mergedIds: [] };
      byRoom.set(key, bucket);
    }
    bucket.mergedIds.push(item.id);
    if (item.type === 'vice_captain_assigned') {
      bucket.vcItems.push(item);
    } else {
      bucket.pendingItems.push(item);
    }
  }

  const results: DeduplicatedRoomDigestItem[] = [];
  for (const [, bucket] of byRoom.entries()) {
    const sortByLatest = (a: OutboxDigestCandidate, b: OutboxDigestCandidate) => {
      const dateCmp = b.digestDate.localeCompare(a.digestDate);
      if (dateCmp !== 0) return dateCmp;
      return b.id.localeCompare(a.id);
    };

    const sortedPending = [...bucket.pendingItems].sort(sortByLatest);
    const sortedVc = [...bucket.vcItems].sort(sortByLatest);
    const latestPending = sortedPending[0] ?? null;
    const latestVc = sortedVc[0] ?? null;

    if (latestPending) {
      // Pick the latest entry with valid pendingCounts (never double-count across days).
      let bestCounts: PendingCaptainCounts | null = null;
      for (const candidate of sortedPending) {
        const normalized = normalizePendingCounts(candidate.pendingCounts);
        if (normalized && normalized.total > 0) {
          bestCounts = normalized;
          break;
        }
      }
      const roomName = latestPending.roomName || latestVc?.roomName || 'Bells Bingo';
      const summaryBase = bestCounts
        ? formatPendingActionsSummary(bestCounts, roomName)
        : latestPending.summary;
      const summary = latestVc
        ? `Appointed Vice Captain · ${summaryBase}`
        : summaryBase;
      const effectivePendingCount = bestCounts ? bestCounts.total : 1;
      const subject = latestVc
        ? `Bells Bingo: Vice Captain & ${effectivePendingCount} pending ${effectivePendingCount === 1 ? 'review' : 'reviews'} in ${roomName}`
        : `Bells Bingo: ${effectivePendingCount} pending ${effectivePendingCount === 1 ? 'review' : 'reviews'} in ${roomName}`;

      results.push({
        ...latestPending,
        type: latestVc ? 'vice_captain_assigned' : 'captain_pending_actions',
        subject: subject.slice(0, 160),
        summary: summary.slice(0, 400),
        pendingCounts: bestCounts,
        mergedIds: bucket.mergedIds,
        effectivePendingCount,
      });
    } else if (latestVc) {
      results.push({
        ...latestVc,
        mergedIds: bucket.mergedIds,
        effectivePendingCount: 0,
      });
    }
  }

  return results;
}

export const CAPTAIN_DIGEST_THRESHOLD = 5;
export const WEEKLY_DIGEST_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

export function shouldSendCaptainDigest(params: {
  frequency: DigestFrequency;
  totalPendingItems: number;
  hasViceCaptainAssignment: boolean;
  lastDigestSentAtMs: number | null;
  nowMs?: number;
}): { send: boolean; reason: 'vice_captain' | 'daily' | 'threshold' | 'weekly' | 'throttled' | 'off' | 'empty' } {
  if (params.frequency === 'off') {
    return { send: false, reason: 'off' };
  }
  if (params.hasViceCaptainAssignment) {
    return { send: true, reason: 'vice_captain' };
  }
  if (params.totalPendingItems <= 0) {
    return { send: false, reason: 'empty' };
  }
  if (params.frequency === 'daily') {
    return { send: true, reason: 'daily' };
  }
  const nowMs = params.nowMs ?? Date.now();
  const weeklyDue =
    params.lastDigestSentAtMs === null ||
    nowMs - params.lastDigestSentAtMs >= WEEKLY_DIGEST_INTERVAL_MS;

  if (params.frequency === 'weekly') {
    return weeklyDue ? { send: true, reason: 'weekly' } : { send: false, reason: 'throttled' };
  }
  // Default: 'threshold_or_weekly'
  if (params.totalPendingItems >= CAPTAIN_DIGEST_THRESHOLD) {
    return { send: true, reason: 'threshold' };
  }
  if (weeklyDue) {
    return { send: true, reason: 'weekly' };
  }
  return { send: false, reason: 'throttled' };
}
