import confetti from 'canvas-confetti';
import {
  LIMITS,
  SQUARE_IDS,
  type AppRoute,
  type BoardStatus,
  type CaptainDigestFrequency,
  type CoAdminPowers,
  type Dispute,
  type DisputeKind,
  type DisputeOutcome,
  type Guess,
  type NotificationPreferences,
  type Player,
  type PossibleHit,
  type RecentGroup,
  type Room,
  type SquareReviewStatus,
  type SquareStatus,
  type UserProfile,
} from '../types/bingo';

const FESTIVE_WORDS = [
  'XMAS',
  'PINE',
  'SNOW',
  'STAR',
  'GOLD',
  'GLOW',
  'FIZZ',
  'WISH',
  'BELL',
  'NOEL',
  'MINT',
  'YULE',
  'GIFT',
  'HOPE',
  'JOYX',
  'EVER',
  'MIST',
  'FIRE',
  'COCO',
  'SLEI',
];

const CLEAN_FESTIVE_WORDS = FESTIVE_WORDS.filter((w) => w !== 'JOYX' && w !== 'SLEI').concat([
  'WREN',
  'DOVE',
  'PLUM',
  'SAGE',
  'COZY',
  'HALO',
]);

export function generateRoomCode(): string {
  const word = CLEAN_FESTIVE_WORDS[Math.floor(Math.random() * CLEAN_FESTIVE_WORDS.length)];
  const digits = String(Math.floor(10 + Math.random() * 90));
  return `${word}${digits}`;
}

export function generatePlayerId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let result = '';
  for (let i = 0; i < 24; i += 1) {
    result += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return result;
}

export function normalizeSquareCount(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return LIMITS.SQUARE_COUNT_DEFAULT;
  const rounded = Math.round(num);
  return Math.min(LIMITS.SQUARE_COUNT_MAX, Math.max(LIMITS.SQUARE_COUNT_MIN, rounded));
}

export function getSquareIdsForCount(count: number): readonly string[] {
  return SQUARE_IDS.slice(0, normalizeSquareCount(count));
}

export function createEmptyGuess(id: string): Guess {
  return {
    id,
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

export function createEmptyGuesses(count: number = LIMITS.SQUARE_COUNT_DEFAULT): Guess[] {
  return getSquareIdsForCount(count).map((id) => createEmptyGuess(id));
}

export function normalizeGuessesForCount(guesses: Guess[], count: number): Guess[] {
  return getSquareIdsForCount(count).map((expectedId, index) => {
    const existing = guesses[index];
    if (!existing) return createEmptyGuess(expectedId);
    return {
      ...existing,
      id: expectedId,
    };
  });
}

const PROGRESS_GRID_COLS: Record<number, string> = {
  3: 'grid-cols-3',
  4: 'grid-cols-4',
  5: 'grid-cols-5',
  6: 'grid-cols-6',
  7: 'grid-cols-7',
  8: 'grid-cols-8',
  9: 'grid-cols-9',
  10: 'grid-cols-10',
};

export function getProgressGridColsClass(count: number): string {
  return PROGRESS_GRID_COLS[normalizeSquareCount(count)] ?? 'grid-cols-6';
}

export function getMiniStripWidthClass(count: number): string {
  const safe = normalizeSquareCount(count);
  if (safe <= 4) return 'w-16';
  if (safe <= 6) return 'w-24';
  if (safe <= 8) return 'w-28';
  return 'w-32';
}

export function getBoardGridClass(count: number): string {
  const safe = normalizeSquareCount(count);
  if (safe === 3) return 'grid-cols-2 sm:grid-cols-3';
  if (safe === 4) return 'grid-cols-2';
  if (safe === 8) return 'grid-cols-2 md:grid-cols-4';
  return 'grid-cols-2 md:grid-cols-3';
}

export function getLastSquareSpanClass(index: number, count: number): string {
  const safe = normalizeSquareCount(count);
  if (index !== safe - 1) return '';
  if (safe === 3) return 'col-span-2 sm:col-span-1';
  if (safe === 5 || safe === 7 || safe === 9) return 'col-span-2 md:col-span-1';
  if (safe === 10) return 'md:col-span-3';
  return '';
}

export function normalizeRoomCode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.includes('room=')) {
    try {
      const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://example.com/${trimmed.replace(/^\/+/, '')}`);
      const param = parsed.searchParams.get('room');
      if (param) {
        return param.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      }
    } catch {
      const match = trimmed.match(/room=([a-zA-Z0-9]+)/i);
      if (match?.[1]) return match[1].toUpperCase();
    }
  }
  return trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function readRouteFromLocation(): AppRoute {
  if (typeof window === 'undefined') {
    return { roomCode: null, playerId: null };
  }
  const params = new URLSearchParams(window.location.search);
  const rawRoom = params.get('room');
  const rawPlayer = params.get('player');
  const roomCode = rawRoom ? rawRoom.trim().toUpperCase() : null;
  const playerId = rawPlayer ? rawPlayer.trim() : null;
  return {
    roomCode: roomCode && LIMITS.ROOM_CODE_PATTERN.test(roomCode) ? roomCode : null,
    playerId: playerId && LIMITS.PLAYER_ID_PATTERN.test(playerId) ? playerId : null,
  };
}

export const CANONICAL_APP_ORIGIN = 'https://bellsbingo.co.uk';

function getBaseUrl(): string {
  return `${CANONICAL_APP_ORIGIN}/`;
}

export function buildInviteUrl(roomCode: string): string {
  const params = new URLSearchParams({ room: roomCode });
  return `${getBaseUrl()}?${params.toString()}`;
}

export function buildPlayerUrl(roomCode: string, playerId: string): string {
  const params = new URLSearchParams({ room: roomCode, player: playerId });
  return `${getBaseUrl()}?${params.toString()}`;
}

export function buildRelativeUrl(roomCode: string | null, playerId?: string | null): string {
  const base = window.location.pathname || '/';
  if (!roomCode) return base;
  const params = new URLSearchParams({ room: roomCode });
  if (playerId) params.set('player', playerId);
  return `${base}?${params.toString()}`;
}

export function buildMailtoUrl(params: {
  email: string;
  groupName: string;
  roomCode: string;
  personalUrl: string;
  guesses: Guess[];
  squareCount?: number;
  seasonYear?: number;
}): string {
  const count = normalizeSquareCount(params.squareCount ?? params.guesses.length);
  const year = normalizeSeasonYear(params.seasonYear);
  const subject = `Bells Bingo: My ${year} Card – ${params.groupName}`;
  const predictionLines = getSquareIdsForCount(count).map((_, index) => {
    const guess = params.guesses[index];
    const text = guess?.text.trim() ? guess.text.trim() : '[blank]';
    const sqStatus = getGuessStatus(guess);
    const suffix =
      sqStatus === 'confirmed'
        ? guess?.crossedDate
          ? ` (Bingo, ${formatCrossedDate(guess.crossedDate)})`
          : ' (Bingo)'
        : sqStatus === 'pending'
          ? ' (Claim pending Group Admin confirmation)'
          : '';
    return `${index + 1}. ${text}${suffix}`;
  });

  const body = [
    `Group: ${params.groupName}`,
    `Room Code: ${params.roomCode}`,
    '',
    'Personal return link (open anytime to view or update your card):',
    params.personalUrl,
    '',
    `My ${year} predictions:`,
    ...predictionLines,
  ].join('\r\n');

  return `mailto:${encodeURIComponent(params.email.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function buildA3PdfFilename(groupName: string, roomCode: string, seasonYear?: number): string {
  const year = normalizeSeasonYear(seasonYear);
  const safe = groupName
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `Bells-Bingo-${year}-${safe || roomCode}-A3.pdf`;
}

export function buildA3ExportMailtoUrl(params: {
  email: string;
  groupName: string;
  roomCode: string;
  playerCount: number;
  pageCount: number;
  filename: string;
  groupUrl: string;
  seasonYear?: number;
}): string {
  const year = normalizeSeasonYear(params.seasonYear);
  const subject = `Bells Bingo: ${year} A3 Printable Sheet – ${params.groupName}`;
  const playerLabel = params.playerCount === 1 ? '1 approved player' : `${params.playerCount} approved players`;
  const sheetLabel = params.pageCount === 1 ? '1 A3 landscape sheet' : `${params.pageCount} A3 landscape sheets`;
  const body = [
    `Hi! Here is our finished Bells Bingo (${year}) printable board.`,
    '',
    `Group: ${params.groupName}`,
    `Room Code: ${params.roomCode}`,
    `Players: ${playerLabel} (${sheetLabel})`,
    '',
    `Reminder: Please attach the downloaded PDF (${params.filename}) to this email before sending or printing.`,
    '',
    'Open the live group board anytime:',
    params.groupUrl,
  ].join('\r\n');

  return `mailto:${encodeURIComponent(params.email.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function buildRejectionMailtoUrl(params: {
  email: string;
  name: string;
  roomName: string;
  roomCode: string;
  reason: string;
  returnUrl: string;
}): string {
  const subject = 'Bells Bingo: Try again buddy! Your board needs a tweak';
  const body = [
    `Hey ${params.name},`,
    '',
    `Try again buddy! Your Group Admin sent your Bells Bingo board for "${params.roomName}" (${params.roomCode}) back for a quick tweak.`,
    '',
    `Reason: ${params.reason}`,
    '',
    'All your saved predictions are still intact. Open your board here to update them and submit again:',
    params.returnUrl,
  ].join('\r\n');

  return `mailto:${encodeURIComponent(params.email.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to textarea copy for restricted iframe contexts.
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.className = 'fixed -top-full left-0 opacity-0 pointer-events-none';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatCrossedDate(isoDate: string | null): string {
  if (!isoDate || !LIMITS.ISO_DATE_PATTERN.test(isoDate)) return '';
  const [yearStr, monthStr, dayStr] = isoDate.split('-');
  const date = new Date(Number(yearStr), Number(monthStr) - 1, Number(dayStr));
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function formatHitDate(isoDateOrTimestamp: string | null | undefined): string {
  if (!isoDateOrTimestamp) return '';
  const datePart = isoDateOrTimestamp.slice(0, 10);
  if (!LIMITS.ISO_DATE_PATTERN.test(datePart)) return '';
  const [yearStr, monthStr, dayStr] = datePart.split('-');
  const date = new Date(Number(yearStr), Number(monthStr) - 1, Number(dayStr));
  if (Number.isNaN(date.getTime())) return datePart;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function getGuessStatus(
  guess: Pick<Guess, 'status' | 'crossedOff'> | undefined,
): SquareStatus {
  if (!guess) return 'open';
  if (
    guess.status === 'pending' ||
    guess.status === 'confirmed' ||
    guess.status === 'open' ||
    guess.status === 'replacement_required' ||
    guess.status === 'replacement_pending'
  ) {
    return guess.status;
  }
  return guess.crossedOff ? 'confirmed' : 'open';
}

export function getGuessReviewStatus(
  guess: Pick<Guess, 'reviewStatus'> | undefined,
  boardApproved = false,
): SquareReviewStatus {
  if (
    guess?.reviewStatus === 'pending' ||
    guess?.reviewStatus === 'approved' ||
    guess?.reviewStatus === 'rejected' ||
    guess?.reviewStatus === 'queried' ||
    guess?.reviewStatus === 'tribunal'
  ) {
    return guess.reviewStatus;
  }
  return boardApproved ? 'approved' : 'pending';
}

export interface BoardReviewSummary {
  total: number;
  approved: number;
  rejected: number;
  queried: number;
  tribunal: number;
  pending: number;
  allApproved: boolean;
  progressLabel: string;
}

export function summarizeBoardReview(
  guesses: Guess[],
  boardApproved = false,
): BoardReviewSummary {
  let approved = 0;
  let rejected = 0;
  let queried = 0;
  let tribunal = 0;
  let pending = 0;
  for (const g of guesses) {
    const status = getGuessReviewStatus(g, boardApproved);
    if (status === 'approved') approved += 1;
    else if (status === 'rejected') rejected += 1;
    else if (status === 'queried') queried += 1;
    else if (status === 'tribunal') tribunal += 1;
    else pending += 1;
  }
  const total = guesses.length;
  const parts = [`${approved}/${total} approved`];
  if (queried > 0) parts.push(`${queried} queried`);
  if (rejected > 0) parts.push(`${rejected} rejected`);
  if (tribunal > 0) parts.push(`${tribunal} tribunal`);
  if (pending > 0) parts.push(`${pending} pending`);
  return {
    total,
    approved,
    rejected,
    queried,
    tribunal,
    pending,
    allApproved: total > 0 && approved === total,
    progressLabel: parts.join(' · '),
  };
}

export function hasSelectiveRejectedSquares(
  player: Pick<Player, 'boardStatus' | 'guesses'>,
): boolean {
  if (player.boardStatus !== 'rejected') return false;
  return player.guesses.some((g) => g.reviewStatus === 'rejected');
}

export function getPlayerBoardStatus(
  player: Pick<Player, 'boardStatus' | 'boardLocked'>,
): BoardStatus {
  if (
    player.boardStatus === 'draft' ||
    player.boardStatus === 'locked' ||
    player.boardStatus === 'rejected'
  ) {
    return player.boardStatus;
  }
  return player.boardLocked ? 'locked' : 'draft';
}

export const WALL_REVEAL_BANTER_TEXT =
  '🎉 All boards are locked and approved! Predictions are now revealed on the Group Wall.';

export type BoardStage =
  | 'not_started'
  | 'draft'
  | 'ready_to_submit'
  | 'submitted'
  | 'approved'
  | 'rejected';

export interface PlayerBoardStageInfo {
  stage: BoardStage;
  label: string;
  writtenCount: number;
  squareCount: number;
}

export function isPlayerBoardSubmitted(
  player: Pick<Player, 'boardStatus' | 'boardLocked'>,
): boolean {
  return player.boardLocked === true || player.boardStatus === 'locked';
}

export function isPlayerBoardApproved(
  player: Pick<Player, 'boardStatus' | 'boardLocked' | 'captainApproved'> & {
    guesses?: Guess[];
  },
): boolean {
  if (!isPlayerBoardSubmitted(player) || player.boardStatus === 'rejected') {
    return false;
  }
  if (
    player.guesses &&
    player.guesses.some((g) => g.reviewStatus === 'rejected' || g.reviewStatus === 'queried')
  ) {
    return false;
  }
  return true;
}

export function isPlayerBoardAwaitingReview(
  _player: Pick<Player, 'boardStatus' | 'boardLocked' | 'captainApproved'>,
): boolean {
  return false;
}

export function hasActiveFactCheckFlags(
  player: Pick<Player, 'factCheckFlags'> | null | undefined,
): boolean {
  return Boolean(player?.factCheckFlags && player.factCheckFlags.length > 0);
}

export function getPlayerBoardStage(
  player: Pick<Player, 'boardStatus' | 'boardLocked' | 'captainApproved' | 'guesses' | 'factCheckFlags'>,
  squareCount: number,
): PlayerBoardStageInfo {
  const safeCount = normalizeSquareCount(squareCount);
  const guesses = normalizeGuessesForCount(player.guesses, safeCount);
  const writtenCount = countWritten(guesses);
  const boardStatus = getPlayerBoardStatus(player);

  if (boardStatus === 'rejected') {
    return {
      stage: 'rejected',
      label: 'Rejected · Needs edit',
      writtenCount,
      squareCount: safeCount,
    };
  }
  if (isPlayerBoardSubmitted(player)) {
    if (guesses.some((g) => g.reviewStatus === 'rejected')) {
      return {
        stage: 'rejected',
        label: 'Needs edit',
        writtenCount,
        squareCount: safeCount,
      };
    }
    if (hasActiveFactCheckFlags(player)) {
      return {
        stage: 'approved',
        label: 'Live · Flagged',
        writtenCount,
        squareCount: safeCount,
      };
    }
    return {
      stage: 'approved',
      label: 'Live · Active',
      writtenCount,
      squareCount: safeCount,
    };
  }
  if (writtenCount === 0) {
    return {
      stage: 'not_started',
      label: 'Not started',
      writtenCount,
      squareCount: safeCount,
    };
  }
  if (writtenCount >= safeCount) {
    return {
      stage: 'ready_to_submit',
      label: `${writtenCount}/${safeCount} written · Ready to submit`,
      writtenCount,
      squareCount: safeCount,
    };
  }
  return {
    stage: 'draft',
    label: `Draft · ${writtenCount}/${safeCount} written`,
    writtenCount,
    squareCount: safeCount,
  };
}

export interface RoomWallRevealState {
  totalApprovedPlayers: number;
  lockedCount: number;
  approvedCount: number;
  submittedCount: number;
  allBoardsApproved: boolean;
  revealedEarly: boolean;
  wallRevealed: boolean;
}

export function getRoomWallRevealState(
  room: Pick<Room, 'revealBoardsEarly'>,
  approvedPlayers: Pick<Player, 'boardStatus' | 'boardLocked' | 'captainApproved'>[],
): RoomWallRevealState {
  const totalApprovedPlayers = approvedPlayers.length;
  const approvedCount = approvedPlayers.filter(isPlayerBoardApproved).length;
  const submittedCount = approvedPlayers.filter(isPlayerBoardSubmitted).length;
  const allBoardsApproved = totalApprovedPlayers > 0 && approvedCount === totalApprovedPlayers;
  const revealedEarly = Boolean(room.revealBoardsEarly);
  return {
    totalApprovedPlayers,
    lockedCount: approvedCount,
    approvedCount,
    submittedCount,
    allBoardsApproved,
    revealedEarly,
    wallRevealed: approvedCount > 0 || revealedEarly,
  };
}

export function normalizeSeasonYear(value: unknown): number {
  const num =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim().length > 0
        ? Number(value.trim())
        : Number.NaN;
  if (
    Number.isInteger(num) &&
    num >= LIMITS.SEASON_YEAR_MIN &&
    num <= LIMITS.SEASON_YEAR_MAX
  ) {
    return num;
  }
  return LIMITS.DEFAULT_SEASON_YEAR;
}

export function getDefaultFinishAtForYear(seasonYear?: number): string {
  return `${normalizeSeasonYear(seasonYear)}-12-31T23:59`;
}

export function normalizeFinishAt(value: unknown, seasonYear?: number): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (LIMITS.FINISH_AT_PATTERN.test(trimmed)) {
      return trimmed;
    }
  }
  return getDefaultFinishAtForYear(seasonYear);
}

export function parseFinishAtDate(
  finishAt: string | null | undefined,
  seasonYear?: number,
): Date | null {
  const safe = normalizeFinishAt(finishAt, seasonYear);
  const [datePart, timePart] = safe.split('T');
  if (!datePart || !timePart) return null;
  const [yearStr, monthStr, dayStr] = datePart.split('-');
  const [hourStr, minStr] = timePart.split(':');
  const date = new Date(
    Number(yearStr),
    Number(monthStr) - 1,
    Number(dayStr),
    Number(hourStr),
    Number(minStr),
    0,
    0,
  );
  return Number.isNaN(date.getTime()) ? null : date;
}

export function normalizeOptionalDateTime(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (LIMITS.FINISH_AT_PATTERN.test(trimmed)) {
      return trimmed;
    }
  }
  return null;
}

export function formatOptionalDateTime(value: string | null | undefined): string | null {
  const safe = normalizeOptionalDateTime(value);
  if (!safe) return null;
  const date = parseFinishAtDate(safe);
  if (!date) return safe;
  const dateText = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
  const timeText = safe.slice(11, 16);
  return `${dateText}, ${timeText}`;
}

export function formatFinishAt(
  finishAt: string | null | undefined,
  seasonYear?: number,
): string {
  const year = normalizeSeasonYear(seasonYear);
  const safe = normalizeFinishAt(finishAt, year);
  const date = parseFinishAtDate(safe, year);
  if (!date) return `31 Dec ${year}, 23:59`;
  const dateText = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
  const timeText = safe.slice(11, 16);
  return `${dateText}, ${timeText}`;
}

export function hasFinishAtPassed(
  finishAt: string | null | undefined,
  seasonYear?: number,
): boolean {
  const date = parseFinishAtDate(finishAt, seasonYear);
  if (!date) return false;
  return Date.now() >= date.getTime();
}

export function resolveOriginalCaptainId(
  room: Pick<Room, 'captainId'>,
  players: Pick<Player, 'id' | 'isCoordinator' | 'role'>[],
): string | null {
  if (room.captainId && LIMITS.PLAYER_ID_PATTERN.test(room.captainId)) {
    return room.captainId;
  }
  const coord = players.find((p) => p.isCoordinator || p.role === 'coordinator');
  return coord?.id ?? null;
}

export function isActiveViceCaptain(
  room: Pick<Room, 'viceCaptainId' | 'delegatedToVice'>,
  playerId: string | null | undefined,
): boolean {
  return Boolean(
    playerId &&
      room.delegatedToVice === true &&
      room.viceCaptainId &&
      room.viceCaptainId === playerId,
  );
}

export const DEFAULT_CO_ADMIN_POWERS: CoAdminPowers = {
  approveMembers: true,
  reviewBoards: true,
  adjustDates: true,
};

export function normalizeCoAdminPowers(
  powers: Partial<CoAdminPowers> | null | undefined,
): CoAdminPowers {
  if (!powers || typeof powers !== 'object') {
    return { ...DEFAULT_CO_ADMIN_POWERS };
  }
  return {
    approveMembers: powers.approveMembers !== false,
    reviewBoards: powers.reviewBoards !== false,
    adjustDates: powers.adjustDates !== false,
  };
}

export function getCoAdminPowersForRoom(
  room: Pick<Room, 'coAdminPowers'>,
): CoAdminPowers {
  return normalizeCoAdminPowers(room.coAdminPowers);
}

export function canPerformCoAdminAction(
  room: Pick<Room, 'viceCaptainId' | 'delegatedToVice' | 'coAdminPowers'>,
  playerId: string | null | undefined,
  action: keyof CoAdminPowers,
  isOriginalAdmin: boolean,
): boolean {
  if (isOriginalAdmin) return true;
  if (!isActiveViceCaptain(room, playerId)) return false;
  return getCoAdminPowersForRoom(room)[action];
}

export function getNowIsoTimestamp(): string {
  return new Date().toISOString();
}

export function formatIsoTimestampDate(value: string | null | undefined): string {
  if (!value) return '';
  const datePart = value.slice(0, 10);
  return formatCrossedDate(datePart);
}

export function countCrossedOff(guesses: Guess[]): number {
  return guesses.reduce((sum, g) => sum + (getGuessStatus(g) === 'confirmed' ? 1 : 0), 0);
}

export function countPendingSquares(guesses: Guess[]): number {
  return guesses.reduce((sum, g) => sum + (getGuessStatus(g) === 'pending' ? 1 : 0), 0);
}

export function countWritten(guesses: Guess[]): number {
  return guesses.reduce((sum, g) => sum + (g.text.trim().length > 0 ? 1 : 0), 0);
}

export interface PendingBingoClaim {
  player: Player;
  squareIndex: number;
  guess: Guess;
  claimedAtMs: number;
}

export function collectPendingBingoClaims(players: Player[]): PendingBingoClaim[] {
  const claims: PendingBingoClaim[] = [];
  for (const player of players) {
    player.guesses.forEach((guess, squareIndex) => {
      if (getGuessStatus(guess) !== 'pending') return;
      if (!guess.text.trim()) return;
      const parsedMs = guess.claimedAt ? Date.parse(guess.claimedAt) : Number.NaN;
      claims.push({
        player,
        squareIndex,
        guess,
        claimedAtMs: Number.isFinite(parsedMs) ? parsedMs : 0,
      });
    });
  }
  // Oldest claims first so the Captain works through the queue fairly
  return claims.sort((a, b) => {
    if (a.claimedAtMs !== b.claimedAtMs) return a.claimedAtMs - b.claimedAtMs;
    const nameDiff = a.player.name.localeCompare(b.player.name, undefined, { sensitivity: 'base' });
    if (nameDiff !== 0) return nameDiff;
    return a.squareIndex - b.squareIndex;
  });
}

export interface PendingSquareReplacement {
  player: Player;
  squareIndex: number;
  guess: Guess;
  submittedAtMs: number;
}

export function collectPendingSquareReplacements(
  players: Player[],
): PendingSquareReplacement[] {
  const items: PendingSquareReplacement[] = [];
  for (const player of players) {
    player.guesses.forEach((guess, squareIndex) => {
      if (getGuessStatus(guess) !== 'replacement_pending') return;
      if (!guess.text.trim()) return;
      const parsedMs = guess.claimedAt ? Date.parse(guess.claimedAt) : Number.NaN;
      items.push({
        player,
        squareIndex,
        guess,
        submittedAtMs: Number.isFinite(parsedMs) ? parsedMs : 0,
      });
    });
  }
  return items.sort((a, b) => {
    if (a.submittedAtMs !== b.submittedAtMs) return a.submittedAtMs - b.submittedAtMs;
    const nameDiff = a.player.name.localeCompare(b.player.name, undefined, { sensitivity: 'base' });
    if (nameDiff !== 0) return nameDiff;
    return a.squareIndex - b.squareIndex;
  });
}

export function countReplacementRequired(guesses: Guess[]): number {
  return guesses.reduce(
    (sum, g) => sum + (getGuessStatus(g) === 'replacement_required' ? 1 : 0),
    0,
  );
}

export function countReplacementPending(guesses: Guess[]): number {
  return guesses.reduce(
    (sum, g) => sum + (getGuessStatus(g) === 'replacement_pending' ? 1 : 0),
    0,
  );
}

export interface SelfDuplicateConflict {
  otherIndex: number;
  otherSquareNumber: string;
}

export function normalizeForSelfDuplicate(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function arePredictionsSelfDuplicate(a: string, b: string): boolean {
  const normA = normalizeForSelfDuplicate(a);
  const normB = normalizeForSelfDuplicate(b);
  if (!normA || !normB) return false;
  if (normA === normB) return true;

  const shorter = normA.length <= normB.length ? normA : normB;
  const longer = normA.length <= normB.length ? normB : normA;
  if (shorter.length >= 4 && longer.includes(shorter)) {
    return true;
  }

  const wordsA = new Set(normA.split(' ').filter(Boolean));
  const wordsB = new Set(normB.split(' ').filter(Boolean));
  if (wordsA.size === 0 || wordsB.size === 0) return false;

  let intersection = 0;
  for (const w of wordsA) {
    if (wordsB.has(w)) intersection += 1;
  }
  const union = wordsA.size + wordsB.size - intersection;
  return union > 0 && intersection / union >= 0.65;
}

export function findSelfDuplicateMap(texts: string[]): Record<number, SelfDuplicateConflict> {
  const conflicts: Record<number, SelfDuplicateConflict> = {};
  for (let i = 0; i < texts.length; i += 1) {
    const textI = texts[i] ?? '';
    if (!normalizeForSelfDuplicate(textI)) continue;
    for (let j = i + 1; j < texts.length; j += 1) {
      const textJ = texts[j] ?? '';
      if (!normalizeForSelfDuplicate(textJ)) continue;
      if (arePredictionsSelfDuplicate(textI, textJ)) {
        if (!(i in conflicts)) {
          conflicts[i] = {
            otherIndex: j,
            otherSquareNumber: String(j + 1).padStart(2, '0'),
          };
        }
        if (!(j in conflicts)) {
          conflicts[j] = {
            otherIndex: i,
            otherSquareNumber: String(i + 1).padStart(2, '0'),
          };
        }
      }
    }
  }
  return conflicts;
}

export function findSelfDuplicateAgainstIndex(
  index: number,
  candidateText: string,
  allTexts: string[],
): SelfDuplicateConflict | null {
  if (!normalizeForSelfDuplicate(candidateText)) return null;
  for (let otherIndex = 0; otherIndex < allTexts.length; otherIndex += 1) {
    if (otherIndex === index) continue;
    const otherText = allTexts[otherIndex] ?? '';
    if (arePredictionsSelfDuplicate(candidateText, otherText)) {
      return {
        otherIndex,
        otherSquareNumber: String(otherIndex + 1).padStart(2, '0'),
      };
    }
  }
  return null;
}

export interface NoteSegment {
  type: 'text' | 'link';
  value: string;
}

export function parseNoteSegments(raw: string | null | undefined): NoteSegment[] {
  if (!raw) return [];
  const text = raw.trim();
  if (!text) return [];
  const urlRegex = /(https?:\/\/[^\s]+)/gi;
  const segments: NoteSegment[] = [];
  let lastIndex = 0;
  for (const match of text.matchAll(urlRegex)) {
    const start = match.index ?? 0;
    if (start > lastIndex) {
      segments.push({ type: 'text', value: text.slice(lastIndex, start) });
    }
    let candidate = match[0];
    let trailing = '';
    while (candidate.length > 0 && /[),.;!?]$/.test(candidate)) {
      trailing = candidate[candidate.length - 1] + trailing;
      candidate = candidate.slice(0, -1);
    }
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        segments.push({ type: 'link', value: candidate });
      } else {
        segments.push({ type: 'text', value: candidate });
      }
    } catch {
      segments.push({ type: 'text', value: candidate });
    }
    if (trailing) {
      segments.push({ type: 'text', value: trailing });
    }
    lastIndex = start + match[0].length;
  }
  if (lastIndex < text.length) {
    segments.push({ type: 'text', value: text.slice(lastIndex) });
  }
  return segments;
}

export function sortPlayersForLeaderboard(players: Player[]): Player[] {
  return [...players].sort((a, b) => {
    const scoreDiff = countCrossedOff(b.guesses) - countCrossedOff(a.guesses);
    if (scoreDiff !== 0) return scoreDiff;
    const writtenDiff = countWritten(b.guesses) - countWritten(a.guesses);
    if (writtenDiff !== 0) return writtenDiff;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
}

export function sortPlayersByNewest(players: Player[]): Player[] {
  return [...players].sort((a, b) => {
    const aMs = a.createdAt ? a.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
    const bMs = b.createdAt ? b.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
    if (aMs !== bMs) return aMs - bMs;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
}

const CONFETTI_COLORS = ['#F5D88E', '#E4BD62', '#FFF8E7', '#C99F45', '#F2A3B0', '#8CD4BE'];

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function fireSquareConfetti(originEl?: HTMLElement | null): void {
  if (prefersReducedMotion()) return;
  let origin = { x: 0.5, y: 0.55 };
  if (originEl) {
    const rect = originEl.getBoundingClientRect();
    origin = {
      x: Math.min(0.92, Math.max(0.08, (rect.left + rect.width / 2) / window.innerWidth)),
      y: Math.min(0.88, Math.max(0.12, (rect.top + rect.height / 2) / window.innerHeight)),
    };
  }
  // Radial Hogmanay firework pop
  void confetti({
    particleCount: 30,
    spread: 360,
    startVelocity: 22,
    decay: 0.9,
    gravity: 0.55,
    scalar: 0.72,
    ticks: 130,
    shapes: ['star', 'circle'],
    colors: ['#F5D88E', '#FFF8E7', '#E4BD62'],
    origin,
    disableForReducedMotion: true,
  });
  // Crisp upward confetti spray
  void confetti({
    particleCount: 32,
    spread: 68,
    startVelocity: 28,
    gravity: 0.92,
    scalar: 0.85,
    ticks: 165,
    colors: CONFETTI_COLORS,
    origin,
    disableForReducedMotion: true,
  });
}

export function fireFullCardConfetti(): void {
  if (prefersReducedMotion()) return;
  const burst = (angle: number, x: number) =>
    confetti({
      particleCount: 44,
      angle,
      spread: 58,
      startVelocity: 40,
      colors: CONFETTI_COLORS,
      origin: { x, y: 0.74 },
      disableForReducedMotion: true,
    });
  const skyFirework = (x: number, y: number) =>
    confetti({
      particleCount: 40,
      spread: 360,
      startVelocity: 28,
      decay: 0.91,
      gravity: 0.5,
      scalar: 0.82,
      ticks: 150,
      shapes: ['star', 'circle'],
      colors: ['#F5D88E', '#FFF8E7', '#E4BD62', '#F2A3B0'],
      origin: { x, y },
      disableForReducedMotion: true,
    });
  void burst(60, 0.08);
  void burst(120, 0.92);
  window.setTimeout(() => {
    void skyFirework(0.28, 0.32);
    void skyFirework(0.72, 0.28);
  }, 190);
  window.setTimeout(() => {
    void skyFirework(0.5, 0.24);
  }, 420);
}

export function playStampChime(isFullCard: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = isFullCard ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880];
    const now = ctx.currentTime;
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.06, now + idx * 0.065 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.065 + 0.26);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.28);
    });
    window.setTimeout(() => {
      void ctx.close();
    }, 650);
  } catch {
    // Audio playback is optional and may be blocked before user gesture.
  }
}

export function isValidEmail(email: string): boolean {
  const trimmed = email.trim();
  if (trimmed.length < LIMITS.PLAYER_EMAIL_MIN || trimmed.length > LIMITS.PLAYER_EMAIL_MAX) {
    return false;
  }
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export function isSafePhotoUrl(url: string | null | undefined): url is string {
  if (typeof url !== 'string') return false;
  return (
    url.length >= 28 &&
    url.length <= LIMITS.PHOTO_URL_MAX_LENGTH &&
    LIMITS.PHOTO_URL_PATTERN.test(url)
  );
}

export function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function validateProfileImageFile(file: File): string | null {
  if (!file.type.startsWith('image/')) {
    return 'Please choose an image file (JPG, PNG, or WebP).';
  }
  if (file.size > 25 * 1024 * 1024) {
    return 'That image is too large. Please pick a photo under 25 MB.';
  }
  return null;
}

export function exportCroppedProfileCanvas(
  img: HTMLImageElement,
  crop: { sx: number; sy: number; sw: number; sh: number },
  size = 256,
): string {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Your browser could not process that image.');
  }

  // Fill behind transparent PNGs with deep midnight navy
  ctx.fillStyle = '#121c31';
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, size, size);

  const targetMax = LIMITS.PHOTO_URL_MAX_LENGTH - 4000;
  // Prefer JPEG for broadest compatibility; fall back to WebP if available and smaller
  for (const quality of [0.84, 0.74, 0.64, 0.52, 0.42]) {
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (isSafePhotoUrl(dataUrl) && dataUrl.length <= targetMax) {
      return dataUrl;
    }
  }
  for (const quality of [0.8, 0.68, 0.55, 0.42]) {
    const dataUrl = canvas.toDataURL('image/webp', quality);
    if (isSafePhotoUrl(dataUrl) && dataUrl.length <= targetMax) {
      return dataUrl;
    }
  }

  throw new Error('Could not compress that photo small enough. Try a simpler image.');
}

export async function processProfileImage(file: File): Promise<string> {
  const validationError = validateProfileImageFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read that image. Try another photo.'));
      el.src = objectUrl;
    });

    const srcWidth = img.naturalWidth || img.width;
    const srcHeight = img.naturalHeight || img.height;
    if (!srcWidth || !srcHeight) {
      throw new Error('Could not read that image. Try another photo.');
    }

    const cropSize = Math.min(srcWidth, srcHeight);
    return exportCroppedProfileCanvas(
      img,
      {
        sx: (srcWidth - cropSize) / 2,
        sy: (srcHeight - cropSize) / 2,
        sw: cropSize,
        sh: cropSize,
      },
      256,
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

const RECENT_GROUPS_KEY = 'bingo2027:recentGroups';
const MAX_RECENT_GROUPS = 6;

function coordStorageKey(roomCode: string): string {
  return `bingo2027:coord:${roomCode}`;
}

export function readCoordinatorUnlocked(roomCode: string | null): boolean {
  if (!roomCode || typeof window === 'undefined') return false;
  try {
    if (window.localStorage.getItem(coordStorageKey(roomCode)) === '1') {
      return true;
    }
    return window.sessionStorage.getItem(coordStorageKey(roomCode)) === '1';
  } catch {
    return false;
  }
}

export function writeCoordinatorUnlocked(roomCode: string, unlocked: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (unlocked) {
      window.localStorage.setItem(coordStorageKey(roomCode), '1');
    } else {
      window.localStorage.removeItem(coordStorageKey(roomCode));
      window.sessionStorage.removeItem(coordStorageKey(roomCode));
    }
  } catch {
    // Ignore storage failures in restricted contexts.
  }
}

export function loadRecentGroups(): RecentGroup[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_GROUPS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: RecentGroup[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Partial<RecentGroup>;
      const roomCode = typeof rec.roomCode === 'string' ? rec.roomCode.trim().toUpperCase() : '';
      const roomName = typeof rec.roomName === 'string' ? rec.roomName.trim().slice(0, LIMITS.ROOM_NAME_MAX) : '';
      if (!LIMITS.ROOM_CODE_PATTERN.test(roomCode) || !roomName) continue;
      const rawPlayerId = typeof rec.playerId === 'string' ? rec.playerId.trim() : null;
      const playerId = rawPlayerId && LIMITS.PLAYER_ID_PATTERN.test(rawPlayerId) ? rawPlayerId : null;
      const playerName =
        playerId && typeof rec.playerName === 'string'
          ? rec.playerName.trim().slice(0, LIMITS.PLAYER_NAME_MAX) || null
          : null;
      const isCoordinator = Boolean(rec.isCoordinator);
      const lastVisitedAt =
        typeof rec.lastVisitedAt === 'number' && Number.isFinite(rec.lastVisitedAt)
          ? rec.lastVisitedAt
          : 0;
      valid.push({ roomCode, roomName, playerId, playerName, isCoordinator, lastVisitedAt });
    }
    return valid
      .sort((a, b) => b.lastVisitedAt - a.lastVisitedAt)
      .slice(0, MAX_RECENT_GROUPS);
  } catch {
    return [];
  }
}

export function findRecentGroup(roomCode: string): RecentGroup | null {
  return loadRecentGroups().find((g) => g.roomCode === roomCode) ?? null;
}

function persistRecentGroups(groups: RecentGroup[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      RECENT_GROUPS_KEY,
      JSON.stringify(groups.slice(0, MAX_RECENT_GROUPS)),
    );
  } catch {
    // Ignore storage quota or restricted-context failures.
  }
}

export function upsertRecentGroup(entry: {
  roomCode: string;
  roomName: string;
  playerId?: string | null;
  playerName?: string | null;
  isCoordinator?: boolean;
}): RecentGroup[] {
  const existing = loadRecentGroups();
  const prev = existing.find((g) => g.roomCode === entry.roomCode);
  const nextItem: RecentGroup = {
    roomCode: entry.roomCode,
    roomName: entry.roomName.trim().slice(0, LIMITS.ROOM_NAME_MAX),
    playerId: entry.playerId !== undefined ? entry.playerId : (prev?.playerId ?? null),
    playerName: entry.playerName !== undefined ? entry.playerName : (prev?.playerName ?? null),
    isCoordinator:
      entry.isCoordinator !== undefined
        ? entry.isCoordinator
        : (prev?.isCoordinator ?? false),
    lastVisitedAt: Date.now(),
  };
  const updated = [
    nextItem,
    ...existing.filter((g) => g.roomCode !== entry.roomCode),
  ].slice(0, MAX_RECENT_GROUPS);
  persistRecentGroups(updated);
  return updated;
}

export function clearRecentGroupPlayer(roomCode: string, playerId: string): RecentGroup[] {
  const existing = loadRecentGroups();
  const updated = existing.map((g) =>
    g.roomCode === roomCode && g.playerId === playerId
      ? { ...g, playerId: null, playerName: null }
      : g,
  );
  persistRecentGroups(updated);
  return updated;
}

export function removeRecentGroup(roomCode: string): RecentGroup[] {
  const updated = loadRecentGroups().filter((g) => g.roomCode !== roomCode);
  persistRecentGroups(updated);
  return updated;
}

export function updateRecentGroupPlayerName(
  playerName: string,
  playerIds: string[],
): RecentGroup[] {
  if (playerIds.length === 0) return loadRecentGroups();
  const idSet = new Set(playerIds);
  const cleanName = playerName.trim().slice(0, LIMITS.PLAYER_NAME_MAX);
  const updated = loadRecentGroups().map((g) =>
    g.playerId && idSet.has(g.playerId) ? { ...g, playerName: cleanName } : g,
  );
  persistRecentGroups(updated);
  return updated;
}

const USER_PROFILE_KEY = 'bingo2027:userProfile';

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  captainDigestFrequency: 'threshold_or_weekly',
  playerSubmissionReminders: true,
  playerDisputeAlerts: true,
  playerWeeklySummary: true,
};

const VALID_CAPTAIN_FREQUENCIES = new Set<CaptainDigestFrequency>([
  'threshold_or_weekly',
  'weekly',
  'daily',
  'off',
]);

export function normalizeNotificationPreferences(raw: unknown): NotificationPreferences {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  }
  const rec = raw as Partial<NotificationPreferences>;
  const freq =
    typeof rec.captainDigestFrequency === 'string' &&
    VALID_CAPTAIN_FREQUENCIES.has(rec.captainDigestFrequency as CaptainDigestFrequency)
      ? (rec.captainDigestFrequency as CaptainDigestFrequency)
      : DEFAULT_NOTIFICATION_PREFERENCES.captainDigestFrequency;
  return {
    captainDigestFrequency: freq,
    playerSubmissionReminders:
      typeof rec.playerSubmissionReminders === 'boolean'
        ? rec.playerSubmissionReminders
        : DEFAULT_NOTIFICATION_PREFERENCES.playerSubmissionReminders,
    playerDisputeAlerts:
      typeof rec.playerDisputeAlerts === 'boolean'
        ? rec.playerDisputeAlerts
        : DEFAULT_NOTIFICATION_PREFERENCES.playerDisputeAlerts,
    playerWeeklySummary:
      typeof rec.playerWeeklySummary === 'boolean'
        ? rec.playerWeeklySummary
        : DEFAULT_NOTIFICATION_PREFERENCES.playerWeeklySummary,
  };
}

export async function hashEmailForPreferences(email: string): Promise<string | null> {
  const normalized = email.trim().toLowerCase();
  if (!isValidEmail(normalized)) return null;
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const bytes = new TextEncoder().encode(normalized);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export const EMPTY_USER_PROFILE: UserProfile = {
  userId: null,
  name: '',
  email: '',
  photoUrl: null,
  notifications: { ...DEFAULT_NOTIFICATION_PREFERENCES },
  updatedAt: null,
};

export function loadLocalUserProfile(): UserProfile {
  if (typeof window === 'undefined') return EMPTY_USER_PROFILE;
  try {
    const raw = window.localStorage.getItem(USER_PROFILE_KEY);
    if (!raw) return EMPTY_USER_PROFILE;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return EMPTY_USER_PROFILE;
    const rec = parsed as Partial<UserProfile>;
    const rawUid = typeof rec.userId === 'string' ? rec.userId.trim() : null;
    const userId = rawUid && LIMITS.USER_ID_PATTERN.test(rawUid) ? rawUid : null;
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, LIMITS.PLAYER_NAME_MAX) : '';
    const email =
      typeof rec.email === 'string'
        ? rec.email.trim().toLowerCase().slice(0, LIMITS.PLAYER_EMAIL_MAX)
        : '';
    const photoUrl = isSafePhotoUrl(rec.photoUrl) ? rec.photoUrl : null;
    const notifications = normalizeNotificationPreferences(rec.notifications);
    const updatedAt =
      typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt)
        ? rec.updatedAt
        : null;
    return { userId, name, email, photoUrl, notifications, updatedAt };
  } catch {
    return EMPTY_USER_PROFILE;
  }
}

export function saveLocalUserProfile(input: {
  userId?: string | null;
  name: string;
  email: string;
  photoUrl: string | null;
  notifications?: NotificationPreferences;
  updatedAt?: number | null;
}): UserProfile {
  const existing = input.notifications === undefined ? loadLocalUserProfile() : null;
  const rawUid = typeof input.userId === 'string' ? input.userId.trim() : null;
  const profile: UserProfile = {
    userId: rawUid && LIMITS.USER_ID_PATTERN.test(rawUid) ? rawUid : null,
    name: input.name.trim().slice(0, LIMITS.PLAYER_NAME_MAX),
    email: input.email.trim().toLowerCase().slice(0, LIMITS.PLAYER_EMAIL_MAX),
    photoUrl: isSafePhotoUrl(input.photoUrl) ? input.photoUrl : null,
    notifications: normalizeNotificationPreferences(
      input.notifications !== undefined ? input.notifications : existing?.notifications,
    ),
    updatedAt: input.updatedAt !== undefined ? input.updatedAt : Date.now(),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(USER_PROFILE_KEY, JSON.stringify(profile));
    } catch {
      // Ignore storage quota or restricted-context failures.
    }
  }
  return profile;
}

export function clearLocalUserProfile(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(USER_PROFILE_KEY);
  } catch {
    // Ignore storage failures in restricted contexts.
  }
}

export function isCoordinatorPlayer(player: Pick<Player, 'isCoordinator' | 'role'>): boolean {
  return player.isCoordinator || player.role === 'coordinator';
}

export interface ConfirmedHitRef {
  hitId: string;
  playerName: string;
}

export interface UnseenBingoSummary {
  count: number;
  label: string;
  hitIds: string[];
}

function seenBingoHitsKey(roomCode: string): string {
  return `bingo_seen_hits_${roomCode.trim().toUpperCase()}`;
}

export function collectConfirmedHits(
  players: Player[],
  squareCount?: number,
): ConfirmedHitRef[] {
  const hits: ConfirmedHitRef[] = [];
  const limitCount =
    squareCount !== undefined ? normalizeSquareCount(squareCount) : undefined;
  for (const player of players) {
    const guesses =
      limitCount !== undefined ? player.guesses.slice(0, limitCount) : player.guesses;
    for (const guess of guesses) {
      if (getGuessStatus(guess) !== 'confirmed') continue;
      if (!guess.text.trim()) continue;
      hits.push({
        hitId: `${player.id}:${guess.id}`,
        playerName: player.name.trim() || 'Someone',
      });
    }
  }
  return hits;
}

export function readSeenBingoHits(roomCode: string): string[] {
  if (!roomCode || typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(seenBingoHitsKey(roomCode));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

export function writeSeenBingoHits(roomCode: string, hitIds: string[]): void {
  if (!roomCode || typeof window === 'undefined') return;
  try {
    const unique = Array.from(new Set(hitIds));
    window.localStorage.setItem(seenBingoHitsKey(roomCode), JSON.stringify(unique));
  } catch {
    // Ignore storage quota or restricted-context failures.
  }
}

export function computeUnseenBingoSummary(
  roomCode: string,
  players: Player[],
  squareCount?: number,
): UnseenBingoSummary | null {
  if (!roomCode) return null;
  const currentHits = collectConfirmedHits(players, squareCount);
  if (currentHits.length === 0) return null;
  const seenSet = new Set(readSeenBingoHits(roomCode));
  const unseen = currentHits.filter((hit) => !seenSet.has(hit.hitId));
  if (unseen.length === 0) return null;
  const label =
    unseen.length === 1
      ? `🎉 ${unseen[0].playerName} got a Bingo!`
      : `🎉 ${unseen.length} new Bingos in this group!`;
  return {
    count: unseen.length,
    label,
    hitIds: currentHits.map((hit) => hit.hitId),
  };
}

export interface SeenBanterState {
  lastSeenMs: number;
  seenIds: string[];
}

function seenBanterKey(roomCode: string): string {
  return `bingo_seen_msg_${roomCode.trim().toUpperCase()}`;
}

export function readSeenBanterState(roomCode: string): SeenBanterState {
  if (!roomCode || typeof window === 'undefined') {
    return { lastSeenMs: 0, seenIds: [] };
  }
  try {
    const raw = window.localStorage.getItem(seenBanterKey(roomCode));
    if (!raw) return { lastSeenMs: 0, seenIds: [] };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { lastSeenMs: 0, seenIds: [] };
    }
    const rec = parsed as Partial<SeenBanterState>;
    const lastSeenMs =
      typeof rec.lastSeenMs === 'number' && Number.isFinite(rec.lastSeenMs)
        ? rec.lastSeenMs
        : 0;
    const seenIds = Array.isArray(rec.seenIds)
      ? rec.seenIds.filter((id): id is string => typeof id === 'string').slice(-150)
      : [];
    return { lastSeenMs, seenIds };
  } catch {
    return { lastSeenMs: 0, seenIds: [] };
  }
}

export function writeSeenBanterState(
  roomCode: string,
  messages: Array<{ id: string; createdAt: { toMillis: () => number } | null }>,
): void {
  if (!roomCode || typeof window === 'undefined') return;
  try {
    let maxMs = Date.now();
    for (const msg of messages) {
      const ms = msg.createdAt ? msg.createdAt.toMillis() : 0;
      if (ms > maxMs) maxMs = ms;
    }
    const payload: SeenBanterState = {
      lastSeenMs: maxMs,
      seenIds: messages.map((m) => m.id).slice(-150),
    };
    window.localStorage.setItem(seenBanterKey(roomCode), JSON.stringify(payload));
  } catch {
    // Ignore storage quota or restricted-context failures.
  }
}

export function computeUnreadBanterCount(
  roomCode: string,
  messages: Array<{
    id: string;
    playerId: string | null;
    type: string;
    createdAt: { toMillis: () => number } | null;
  }>,
  currentPlayerId: string | null,
): number {
  if (!roomCode || messages.length === 0) return 0;
  const seen = readSeenBanterState(roomCode);
  const seenSet = new Set(seen.seenIds);
  let unread = 0;
  for (const msg of messages) {
    if (seenSet.has(msg.id)) continue;
    // Do not count the player's own chat/dispute messages as unread
    if (msg.type !== 'system' && currentPlayerId && msg.playerId === currentPlayerId) {
      continue;
    }
    const msgMs = msg.createdAt ? msg.createdAt.toMillis() : 0;
    if (seen.lastSeenMs > 0 && msgMs > 0 && msgMs <= seen.lastSeenMs) {
      continue;
    }
    unread += 1;
  }
  return unread;
}

export function formatRelativeTime(createdAtMs: number | null, nowMs: number = Date.now()): string {
  if (!createdAtMs || !Number.isFinite(createdAtMs)) return 'Just now';
  const diffSec = Math.max(0, Math.floor((nowMs - createdAtMs) / 1000));
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;

  const created = new Date(createdAtMs);
  const now = new Date(nowMs);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (
    created.getFullYear() === yesterday.getFullYear() &&
    created.getMonth() === yesterday.getMonth() &&
    created.getDate() === yesterday.getDate()
  ) {
    return 'Yesterday';
  }
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
  }).format(created);
}

export function buildQuoteSnippet(playerName: string, predictionText: string): string {
  const cleanName = playerName.trim() || 'Player';
  const cleanText = predictionText.trim();
  const full = `${cleanName}: ${cleanText}`;
  if (full.length <= LIMITS.QUOTE_TEXT_MAX) return full;
  return `${full.slice(0, LIMITS.QUOTE_TEXT_MAX - 1).trimEnd()}…`;
}

function localDraftKey(roomCode: string, playerId: string): string {
  return `bingo_draft_${roomCode.trim().toUpperCase()}_${playerId.trim()}`;
}

export function readLocalDraft(
  roomCode: string,
  playerId: string,
  squareCount: number,
): string[] | null {
  if (!roomCode || !playerId || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(localDraftKey(roomCode, playerId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { texts?: unknown }).texts)
        ? (parsed as { texts: unknown[] }).texts
        : null;
    if (!list) return null;
    const safeCount = normalizeSquareCount(squareCount);
    return Array.from({ length: safeCount }, (_, i) => {
      const value = list[i];
      return typeof value === 'string' ? value.slice(0, LIMITS.GUESS_TEXT_MAX) : '';
    });
  } catch {
    return null;
  }
}

export function writeLocalDraft(roomCode: string, playerId: string, texts: string[]): void {
  if (!roomCode || !playerId || typeof window === 'undefined') return;
  try {
    const cleaned = texts.map((t) =>
      typeof t === 'string' ? t.slice(0, LIMITS.GUESS_TEXT_MAX) : '',
    );
    window.localStorage.setItem(
      localDraftKey(roomCode, playerId),
      JSON.stringify({ texts: cleaned, updatedAt: Date.now() }),
    );
  } catch {
    // Ignore storage quota or restricted-context failures.
  }
}

export function clearLocalDraft(roomCode: string, playerId: string): void {
  if (!roomCode || !playerId || typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(localDraftKey(roomCode, playerId));
  } catch {
    // Ignore storage failures in restricted contexts.
  }
}

export function getDisputeKindLabel(kind: DisputeKind): string {
  switch (kind) {
    case 'bingo_claim':
      return 'Bingo Claim';
    case 'granted_bingo_challenge':
      return 'Granted Bingo Challenge';
    case 'card_challenge':
    default:
      return 'Card Challenge';
  }
}

export function getDisputeVoteLabels(kind: DisputeKind): {
  keep: string;
  remove: string;
} {
  if (kind === 'bingo_claim') {
    return { keep: 'Grant', remove: 'Reject' };
  }
  if (kind === 'granted_bingo_challenge') {
    return { keep: 'Uphold', remove: 'Overturn' };
  }
  return { keep: 'Keep', remove: 'Remove' };
}

export function getDisputeOutcomeLabel(outcome: DisputeOutcome | null): string {
  switch (outcome) {
    case 'granted':
      return 'Bingo Granted';
    case 'rejected':
      return 'Claim Rejected';
    case 'kept':
      return 'Kept As Is';
    case 'claim_removed':
      return 'Bingo Claim Removed';
    case 'removed':
      return 'Square Removed (Replacement Required)';
    default:
      return 'Resolved';
  }
}

export function tallyDisputeVotes(
  votes: Record<string, 'keep' | 'remove'> | undefined,
): { keepCount: number; removeCount: number; totalVotes: number } {
  let keepCount = 0;
  let removeCount = 0;
  if (votes && typeof votes === 'object') {
    for (const val of Object.values(votes)) {
      if (val === 'keep') keepCount += 1;
      else if (val === 'remove') removeCount += 1;
    }
  }
  return { keepCount, removeCount, totalVotes: keepCount + removeCount };
}

export function computeTribunalQuorum(
  eligibleVoterCount: number,
  configuredQuorum?: number | null,
): number {
  const voterCap = Math.max(eligibleVoterCount, 1);
  if (
    typeof configuredQuorum === 'number' &&
    Number.isFinite(configuredQuorum) &&
    configuredQuorum >= 1
  ) {
    return Math.min(voterCap, Math.round(configuredQuorum));
  }
  // Default: majority of active voters OR at least 3 votes (capped when group has < 3 players)
  const majority = Math.floor(voterCap / 2) + 1;
  return Math.min(voterCap, Math.max(3, majority));
}

export function formatDeadlineRemaining(
  deadlineIso: string | null | undefined,
  nowMs: number,
): { label: string; expired: boolean } | null {
  if (!deadlineIso) return null;
  const targetMs = Date.parse(deadlineIso);
  if (Number.isNaN(targetMs)) return null;
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) {
    return { label: 'Deadline passed', expired: true };
  }
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) {
    return { label: `${Math.max(1, mins)}m left`, expired: false };
  }
  const hours = Math.floor(mins / 60);
  if (hours < 24) {
    return { label: `${hours}h left`, expired: false };
  }
  const days = Math.floor(hours / 24);
  return { label: `${days}d left`, expired: false };
}

function seenDisputesStorageKey(roomCode: string): string {
  return `bingo_seen_dispute_${roomCode.trim().toUpperCase()}`;
}

export function readSeenDisputeIds(roomCode: string): Set<string> {
  if (!roomCode || typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(seenDisputesStorageKey(roomCode));
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === 'string'));
  } catch {
    return new Set();
  }
}

export function writeSeenDisputeIds(roomCode: string, disputeIds: string[]): void {
  if (!roomCode || typeof window === 'undefined') return;
  try {
    const unique = Array.from(new Set(disputeIds.filter(Boolean))).slice(-150);
    window.localStorage.setItem(seenDisputesStorageKey(roomCode), JSON.stringify(unique));
  } catch {
    // Ignore storage failures in restricted contexts.
  }
}

export function hasUnseenOpenDispute(
  roomCode: string,
  disputes: Dispute[],
  currentPlayerId: string | null | undefined,
): boolean {
  const seen = readSeenDisputeIds(roomCode);
  return disputes.some((d) => {
    if (d.status !== 'open') return false;
    const hasVoted = Boolean(currentPlayerId && d.votes[currentPlayerId]);
    if (hasVoted) return false;
    return !seen.has(d.id);
  });
}

const MIGRATE_QUERY_PARAM = 'migrate';
const MIGRATE_MAX_ENCODED_CHARS = 8192;
const MIGRATE_MAX_VALUE_CHARS = 60_000;

const ALLOWED_EXACT_MIGRATE_KEYS = new Set<string>([
  USER_PROFILE_KEY,
  RECENT_GROUPS_KEY,
]);

const ALLOWED_PATTERN_MIGRATE_KEYS: RegExp[] = [
  /^bingo2027:coord:[A-Z0-9]{4,12}$/,
  /^bingo_draft_[A-Z0-9]{4,12}_[a-zA-Z0-9_-]{8,64}$/,
  /^bingo_seen_hits_[A-Z0-9]{4,12}$/,
  /^bingo_seen_msg_[A-Z0-9]{4,12}$/,
  /^bingo_seen_dispute_[A-Z0-9]{4,12}$/,
  /^bingo_possible_hit_ack_[a-zA-Z0-9_-]{8,96}$/,
];

export function isOldVercelDomain(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hostname.toLowerCase().includes('vercel.app');
}

function isAllowedMigrationStorageKey(key: string): boolean {
  if (!key || key === '__proto__' || key === 'constructor' || key === 'prototype') {
    return false;
  }
  if (ALLOWED_EXACT_MIGRATE_KEYS.has(key)) return true;
  return ALLOWED_PATTERN_MIGRATE_KEYS.some((pattern) => pattern.test(key));
}

function encodeUtf8Base64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeUtf8Base64(encoded: string): string | null {
  try {
    const trimmed = encoded.trim();
    if (!trimmed) return null;
    const standard = trimmed.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (standard.length % 4)) % 4;
    const padded = standard + '='.repeat(padLen);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

function validateMigrationStorageValue(key: string, rawValue: unknown): string | null {
  if (typeof rawValue !== 'string' || rawValue.length === 0 || rawValue.length > MIGRATE_MAX_VALUE_CHARS) {
    return null;
  }
  if (key.startsWith('bingo2027:coord:')) {
    return rawValue === '1' ? '1' : null;
  }
  try {
    const parsed: unknown = JSON.parse(rawValue);
    if (key === USER_PROFILE_KEY) {
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? rawValue : null;
    }
    if (key === RECENT_GROUPS_KEY) {
      return Array.isArray(parsed) ? rawValue : null;
    }
    if (key.startsWith('bingo_draft_')) {
      if (Array.isArray(parsed)) return rawValue;
      if (
        parsed &&
        typeof parsed === 'object' &&
        Array.isArray((parsed as { texts?: unknown }).texts)
      ) {
        return rawValue;
      }
      return null;
    }
    if (key.startsWith('bingo_seen_hits_') || key.startsWith('bingo_seen_dispute_')) {
      return Array.isArray(parsed) ? rawValue : null;
    }
    if (key.startsWith('bingo_seen_msg_') || key.startsWith('bingo_possible_hit_ack_')) {
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? rawValue : null;
    }
    return null;
  } catch {
    return null;
  }
}

export function collectMigrationStorageEntries(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  const orderedKeys: string[] = [];
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && isAllowedMigrationStorageKey(k)) {
        orderedKeys.push(k);
      }
    }
  } catch {
    return {};
  }

  const getKeyPriority = (k: string): number => {
    if (k === USER_PROFILE_KEY) return 0;
    if (k === RECENT_GROUPS_KEY) return 1;
    if (k.startsWith('bingo2027:coord:')) return 2;
    if (k.startsWith('bingo_draft_')) return 3;
    return 4;
  };
  orderedKeys.sort((a, b) => getKeyPriority(a) - getKeyPriority(b));

  const entries: Record<string, string> = {};
  for (const key of orderedKeys) {
    try {
      const val = window.localStorage.getItem(key);
      const valid = validateMigrationStorageValue(key, val);
      if (valid !== null) {
        entries[key] = valid;
      }
    } catch {
      // Skip unreadable keys
    }
  }

  // Keep payload under URL length budget by stripping large inline photoUrl or seen caches only if needed.
  let encoded = encodeUtf8Base64Url(JSON.stringify(entries));
  if (encoded.length > MIGRATE_MAX_ENCODED_CHARS && entries[USER_PROFILE_KEY]) {
    try {
      const parsed = JSON.parse(entries[USER_PROFILE_KEY]) as Partial<UserProfile>;
      if (parsed && typeof parsed.photoUrl === 'string' && parsed.photoUrl.length > 256) {
        const trimmedProfile: UserProfile = {
          ...EMPTY_USER_PROFILE,
          ...parsed,
          notifications: normalizeNotificationPreferences(parsed.notifications),
          photoUrl: null,
        };
        entries[USER_PROFILE_KEY] = JSON.stringify(trimmedProfile);
        encoded = encodeUtf8Base64Url(JSON.stringify(entries));
      }
    } catch {
      // Ignore profile trim errors
    }
  }

  if (encoded.length > MIGRATE_MAX_ENCODED_CHARS) {
    for (const key of Object.keys(entries)) {
      if (key.startsWith('bingo_seen_')) {
        delete entries[key];
      }
    }
    encoded = encodeUtf8Base64Url(JSON.stringify(entries));
  }

  if (encoded.length > MIGRATE_MAX_ENCODED_CHARS) {
    for (const key of Object.keys(entries)) {
      if (key.startsWith('bingo_draft_')) {
        delete entries[key];
      }
    }
  }

  return entries;
}

export function buildVercelMigrationRedirectUrl(): string {
  const entries = collectMigrationStorageEntries();
  const target = new URL(`${CANONICAL_APP_ORIGIN}/`);
  const currentRoute = readRouteFromLocation();
  if (currentRoute.roomCode) {
    target.searchParams.set('room', currentRoute.roomCode);
    if (currentRoute.playerId) {
      target.searchParams.set('player', currentRoute.playerId);
    }
  }
  const encoded = encodeUtf8Base64Url(JSON.stringify(entries));
  target.searchParams.set(MIGRATE_QUERY_PARAM, encoded);
  return target.toString();
}

export function applyMigrationFromUrl(): { restored: boolean } {
  if (typeof window === 'undefined') return { restored: false };
  let url: URL;
  try {
    url = new URL(window.location.href);
  } catch {
    return { restored: false };
  }

  const rawMigrate = url.searchParams.get(MIGRATE_QUERY_PARAM);
  if (rawMigrate === null) {
    return { restored: false };
  }

  // Always strip ?migrate=... cleanly from the address bar.
  url.searchParams.delete(MIGRATE_QUERY_PARAM);
  const cleanedUrl = `${url.pathname || '/'}${url.search}${url.hash}`;
  try {
    window.history.replaceState({}, '', cleanedUrl);
  } catch {
    // Ignore history replaceState errors in restricted contexts.
  }

  const decodedText = decodeUtf8Base64(rawMigrate);
  if (!decodedText) return { restored: false };

  let parsedPayload: unknown;
  try {
    parsedPayload = JSON.parse(decodedText);
  } catch {
    return { restored: false };
  }

  if (!parsedPayload || typeof parsedPayload !== 'object' || Array.isArray(parsedPayload)) {
    return { restored: false };
  }

  const candidateMap =
    'storage' in parsedPayload &&
    (parsedPayload as { storage?: unknown }).storage &&
    typeof (parsedPayload as { storage?: unknown }).storage === 'object' &&
    !Array.isArray((parsedPayload as { storage?: unknown }).storage)
      ? ((parsedPayload as { storage: Record<string, unknown> }).storage)
      : (parsedPayload as Record<string, unknown>);

  let restoredCount = 0;

  for (const [key, rawValue] of Object.entries(candidateMap)) {
    if (!isAllowedMigrationStorageKey(key)) continue;
    const validValue = validateMigrationStorageValue(key, rawValue);
    if (validValue === null) continue;

    try {
      if (key === RECENT_GROUPS_KEY) {
        const existingGroups = loadRecentGroups();
        window.localStorage.setItem(RECENT_GROUPS_KEY, validValue);
        const migratedGroups = loadRecentGroups();
        const mergedByCode = new Map<string, RecentGroup>();
        for (const group of migratedGroups) {
          mergedByCode.set(group.roomCode, group);
        }
        for (const group of existingGroups) {
          if (!mergedByCode.has(group.roomCode)) {
            mergedByCode.set(group.roomCode, group);
          }
        }
        const mergedList = Array.from(mergedByCode.values())
          .sort((a, b) => b.lastVisitedAt - a.lastVisitedAt)
          .slice(0, MAX_RECENT_GROUPS);
        window.localStorage.setItem(RECENT_GROUPS_KEY, JSON.stringify(mergedList));
        restoredCount += 1;
        continue;
      }

      if (key === USER_PROFILE_KEY) {
        const existingProfile = loadLocalUserProfile();
        window.localStorage.setItem(USER_PROFILE_KEY, validValue);
        const migratedProfile = loadLocalUserProfile();
        if (
          !migratedProfile.photoUrl &&
          existingProfile.photoUrl &&
          ((migratedProfile.userId && migratedProfile.userId === existingProfile.userId) ||
            (migratedProfile.email && migratedProfile.email === existingProfile.email))
        ) {
          saveLocalUserProfile({
            ...migratedProfile,
            photoUrl: existingProfile.photoUrl,
          });
        } else {
          saveLocalUserProfile(migratedProfile);
        }
        restoredCount += 1;
        continue;
      }

      window.localStorage.setItem(key, validValue);
      restoredCount += 1;
    } catch {
      // Ignore storage quota or restricted-context failures.
    }
  }

  return { restored: restoredCount > 0 };
}

let startupMigrationEvaluated = false;
let startupMigrationRestored = false;

export function consumeStartupMigration(): boolean {
  if (!startupMigrationEvaluated) {
    startupMigrationEvaluated = true;
    startupMigrationRestored = applyMigrationFromUrl().restored;
  }
  return startupMigrationRestored;
}

export const DEFAULT_POSSIBLE_HIT_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

export interface PossibleHitLocalAck {
  status: 'dismissed' | 'snoozed';
  untilMs?: number;
  updatedAt: number;
}

function possibleHitAckKey(hitId: string): string {
  return `bingo_possible_hit_ack_${hitId.trim()}`;
}

export function normalizeExternalSourceUrl(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > LIMITS.POSSIBLE_HIT_URL_MAX) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function readPossibleHitAck(hitId: string): PossibleHitLocalAck | null {
  if (!hitId || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(possibleHitAckKey(hitId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const rec = parsed as Partial<PossibleHitLocalAck>;
    if (rec.status !== 'dismissed' && rec.status !== 'snoozed') return null;
    const untilMs =
      typeof rec.untilMs === 'number' && Number.isFinite(rec.untilMs) ? rec.untilMs : undefined;
    const updatedAt =
      typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt) ? rec.updatedAt : 0;
    return { status: rec.status, untilMs, updatedAt };
  } catch {
    return null;
  }
}

export function writePossibleHitDismissedLocal(hitId: string): void {
  if (!hitId || typeof window === 'undefined') return;
  try {
    const payload: PossibleHitLocalAck = {
      status: 'dismissed',
      updatedAt: Date.now(),
    };
    window.localStorage.setItem(possibleHitAckKey(hitId), JSON.stringify(payload));
  } catch {
    // Ignore storage quota or restricted-context failures.
  }
}

export function writePossibleHitSnoozedLocal(
  hitId: string,
  durationMs: number = DEFAULT_POSSIBLE_HIT_SNOOZE_MS,
): void {
  if (!hitId || typeof window === 'undefined') return;
  try {
    const now = Date.now();
    const payload: PossibleHitLocalAck = {
      status: 'snoozed',
      untilMs: now + Math.max(60_000, durationMs),
      updatedAt: now,
    };
    window.localStorage.setItem(possibleHitAckKey(hitId), JSON.stringify(payload));
  } catch {
    // Ignore storage quota or restricted-context failures.
  }
}

export function isPossibleHitHiddenLocally(
  hit: Pick<PossibleHit, 'id' | 'status' | 'snoozedUntil'>,
  nowMs: number = Date.now(),
): boolean {
  if (hit.status !== 'pending') return true;
  if (hit.snoozedUntil) {
    const remoteSnoozeMs = Date.parse(hit.snoozedUntil);
    if (Number.isFinite(remoteSnoozeMs) && remoteSnoozeMs > nowMs) {
      return true;
    }
  }
  const ack = readPossibleHitAck(hit.id);
  if (!ack) return false;
  if (ack.status === 'dismissed') return true;
  if (ack.status === 'snoozed' && typeof ack.untilMs === 'number' && ack.untilMs > nowMs) {
    return true;
  }
  return false;
}

