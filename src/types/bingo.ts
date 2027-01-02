import type { Timestamp } from 'firebase/firestore';

export type PlayerStatus = 'pending' | 'approved' | 'rejected';
export type PlayerRole = 'coordinator' | 'member';
export type SquareStatus =
  | 'open'
  | 'pending'
  | 'confirmed'
  | 'replacement_required'
  | 'replacement_pending';
export type SquareReviewStatus = 'pending' | 'approved' | 'rejected' | 'queried' | 'tribunal';
export type BoardStatus = 'draft' | 'locked' | 'rejected';

export interface CoAdminPowers {
  approveMembers: boolean;
  reviewBoards: boolean;
  adjustDates: boolean;
}
export type BanterMessageType = 'chat' | 'system' | 'dispute';
export type DisputeSource = 'captain_referral' | 'player_dispute';
export type DisputeKind = 'bingo_claim' | 'card_challenge' | 'granted_bingo_challenge';
export type DisputeStatus = 'open' | 'awaiting_captain' | 'resolved';
export type DisputeOutcome = 'granted' | 'rejected' | 'kept' | 'removed' | 'claim_removed';
export type DisputeVoteChoice = 'keep' | 'remove';
export type EmailOutboxType =
  | 'captain_pending_actions'
  | 'vice_captain_assigned'
  | 'card_submission_reminder';
export type EmailOutboxStatus = 'pending' | 'sent' | 'failed';

export interface EmailOutboxPendingCounts {
  playersWaiting: number;
  boardsWaiting: number;
  claimsWaiting: number;
  tiedDisputes: number;
  replacementsWaiting: number;
  total: number;
}

export interface EmailOutboxItem {
  id: string;
  recipientEmail: string;
  recipientName: string;
  type: EmailOutboxType;
  roomCode: string;
  roomName: string;
  subject: string;
  summary: string;
  actionUrl: string;
  status: EmailOutboxStatus;
  digestDate: string;
  pendingCounts?: EmailOutboxPendingCounts;
  createdAt: Timestamp | null;
  sentAt: Timestamp | null;
}

export type CaptainDigestFrequency = 'threshold_or_weekly' | 'weekly' | 'daily' | 'off';

export interface NotificationPreferences {
  captainDigestFrequency: CaptainDigestFrequency;
  playerSubmissionReminders: boolean;
  playerDisputeAlerts: boolean;
  playerWeeklySummary: boolean;
}

export interface UserProfile {
  userId: string | null;
  name: string;
  email: string;
  photoUrl: string | null;
  notifications?: NotificationPreferences;
  updatedAt: number | null;
}

export interface ProfileDraft {
  name: string;
  email: string;
  photoUrl: string | null;
  notifications?: NotificationPreferences;
}

export type AdminHubTarget = 'approvals' | 'review-boards' | 'tribunal';

export interface AdminHubItem {
  id: string;
  roomCode: string;
  roomName: string;
  kind: 'member_approval' | 'board_review' | 'tribunal_dispute';
  title: string;
  subtitle: string;
  target: AdminHubTarget;
  disputeId?: string;
  isEscalated?: boolean;
}

export interface AdminHubGroupSummary {
  roomCode: string;
  roomName: string;
  pendingApprovals: AdminHubItem[];
  submittedBoards: AdminHubItem[];
  openDisputes: AdminHubItem[];
  totalPending: number;
}

export interface AdminHubSummary {
  groups: AdminHubGroupSummary[];
  managedGroupCount: number;
  groupsWithPendingCount: number;
  totalApprovals: number;
  totalBoards: number;
  totalDisputes: number;
  totalPending: number;
}

export type PossibleHitStatus = 'pending' | 'claimed' | 'dismissed';

export interface PossibleHit {
  id: string;
  roomCode: string;
  roomName: string;
  playerId: string;
  playerName: string;
  squareId: string;
  predictionText: string;
  headline: string;
  sourceUrl: string;
  sourceTitle: string | null;
  checkedAt: string;
  status: PossibleHitStatus;
  snoozedUntil?: string | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface BingoWatchScanResponse {
  ok: boolean;
  scannedRooms: number;
  distinctPredictions: number;
  cacheHits: number;
  webChecksRun: number;
  matchesFound: number;
  hitsCreatedOrUpdated: number;
  checkedAt: string;
  error?: string;
}

export interface Guess {
  id: string;
  text: string;
  crossedOff: boolean;
  crossedDate: string | null;
  status?: SquareStatus;
  claimedAt?: string | null;
  confirmedAt?: string | null;
  proofNote?: string | null;
  captainNote?: string | null;
  reviewStatus?: SquareReviewStatus;
  reviewNote?: string | null;
  playerReply?: string | null;
}

export interface Room {
  code: string;
  name: string;
  createdAt: Timestamp | null;
  adminPin: string;
  locked: boolean;
  creatorUserId: string | null;
  squareCount: number;
  revealBoardsEarly?: boolean;
  wallRevealPosted?: boolean;
  captainId?: string | null;
  viceCaptainId?: string | null;
  delegatedToVice?: boolean;
  coAdminPowers?: CoAdminPowers;
  finishAt?: string | null;
  startAt?: string | null;
  submissionDeadlineAt?: string | null;
  gameFinalised?: boolean;
  gameFinalisedAt?: Timestamp | null;
  seasonYear?: number;
  tribunalQuorum?: number | null;
}

export interface FactCheckFlag {
  squareId: string;
  text: string;
  reason: string;
}

export interface LiveSquareWarning {
  possiblyAlreadyHappened: boolean;
  reason: string | null;
  similarToTeammate: boolean;
}

export interface Player {
  id: string;
  name: string;
  email: string;
  status: PlayerStatus;
  role: PlayerRole;
  createdAt: Timestamp | null;
  guesses: Guess[];
  photoUrl: string | null;
  isCoordinator: boolean;
  userId: string | null;
  boardLocked: boolean;
  boardStatus?: BoardStatus;
  captainApproved?: boolean;
  captainApprovedAt?: Timestamp | null;
  rejectionReason?: string | null;
  rejectedAt?: Timestamp | null;
  factCheckFlags?: FactCheckFlag[];
}

export interface BanterMessage {
  id: string;
  type: BanterMessageType;
  authorName: string;
  authorAvatar: string | null;
  playerId: string | null;
  text: string;
  quoteText: string | null;
  replyToId?: string | null;
  replyToAuthor?: string | null;
  createdAt: Timestamp | null;
}

export interface BanterDraftQuote {
  playerName: string;
  predictionText: string;
  quoteText: string;
  isConfirmed: boolean;
}

export interface Dispute {
  id: string;
  source: DisputeSource;
  kind: DisputeKind;
  status: DisputeStatus;
  outcome: DisputeOutcome | null;
  raisedByPlayerId: string | null;
  raisedByName: string;
  raisedByAvatar: string | null;
  targetPlayerId: string;
  targetPlayerName: string;
  squareIndex: number;
  squareId: string;
  predictionText: string;
  reason: string;
  votes: Record<string, DisputeVoteChoice>;
  resolutionNote: string | null;
  resolvedByName: string | null;
  deadlineAt?: string | null;
  quorumVotes?: number | null;
  createdAt: Timestamp | null;
  resolvedAt: Timestamp | null;
}

export interface DisputeMessage {
  id: string;
  authorName: string;
  authorAvatar: string | null;
  playerId: string | null;
  text: string;
  createdAt: Timestamp | null;
}

export type ActiveTab = 'board' | 'wall' | 'banter' | 'tribunal';

export interface AppRoute {
  roomCode: string | null;
  playerId: string | null;
}

export interface RecentGroup {
  roomCode: string;
  roomName: string;
  playerId: string | null;
  playerName: string | null;
  isCoordinator: boolean;
  lastVisitedAt: number;
}

// Validation limits synced verbatim with firebase-blueprint.json and firestore.rules
export const LIMITS = {
  USER_ID_MIN: 1,
  USER_ID_MAX: 128,
  USER_ID_PATTERN: /^[a-zA-Z0-9_-]{1,128}$/,
  ROOM_CODE_MIN: 4,
  ROOM_CODE_MAX: 12,
  ROOM_CODE_PATTERN: /^[A-Z0-9]{4,12}$/,
  PLAYER_ID_MIN: 8,
  PLAYER_ID_MAX: 64,
  PLAYER_ID_PATTERN: /^[a-zA-Z0-9_-]{8,64}$/,
  ROOM_NAME_MAX: 80,
  ADMIN_PIN_LENGTH: 4,
  ADMIN_PIN_PATTERN: /^[0-9]{4}$/,
  PLAYER_NAME_MAX: 80,
  PLAYER_EMAIL_MIN: 3,
  PLAYER_EMAIL_MAX: 160,
  GUESS_COUNT: 6,
  SQUARE_COUNT_MIN: 3,
  SQUARE_COUNT_MAX: 10,
  SQUARE_COUNT_DEFAULT: 6,
  GUESS_TEXT_MAX: 140,
  ISO_DATE_PATTERN: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
  DEFAULT_SEASON_YEAR: 2027,
  SEASON_YEAR_MIN: 2025,
  SEASON_YEAR_MAX: 2100,
  FINISH_AT_PATTERN: /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$/,
  DEFAULT_FINISH_AT: '2027-12-31T23:59',
  ISO_TIMESTAMP_MIN: 10,
  ISO_TIMESTAMP_MAX: 32,
  ISO_TIMESTAMP_PATTERN: /^[0-9]{4}-[0-9]{2}-[0-9]{2}(T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,3})?Z)?$/,
  PROOF_NOTE_MAX: 280,
  CAPTAIN_NOTE_MAX: 240,
  FACT_CHECK_MAX_FLAGS: 10,
  FACT_CHECK_REASON_MAX: 240,
  REJECTION_REASON_MAX: 280,
  MESSAGE_ID_MIN: 8,
  MESSAGE_ID_MAX: 64,
  MESSAGE_TEXT_MAX: 280,
  DISPUTE_REASON_MAX: 280,
  DISPUTE_RESOLUTION_NOTE_MAX: 240,
  MAX_DISPUTES_QUERY: 100,
  QUOTE_TEXT_MAX: 220,
  MAX_MESSAGES_QUERY: 100,
  EMAIL_OUTBOX_SUBJECT_MAX: 160,
  EMAIL_OUTBOX_SUMMARY_MAX: 400,
  EMAIL_OUTBOX_URL_MAX: 512,
  MAX_EMAIL_OUTBOX_QUERY: 100,
  PHOTO_URL_MAX_LENGTH: 60000,
  PHOTO_URL_PATTERN: /^data:image\/(jpeg|webp);base64,[A-Za-z0-9+/=]+$/,
  MAX_PLAYERS_QUERY: 100,
  POSSIBLE_HIT_ID_MIN: 8,
  POSSIBLE_HIT_ID_MAX: 96,
  POSSIBLE_HIT_HEADLINE_MAX: 200,
  POSSIBLE_HIT_SOURCE_TITLE_MAX: 120,
  POSSIBLE_HIT_URL_MAX: 512,
  MAX_POSSIBLE_HITS_QUERY: 100,
} as const;

export const SQUARE_IDS = [
  'sq-1',
  'sq-2',
  'sq-3',
  'sq-4',
  'sq-5',
  'sq-6',
  'sq-7',
  'sq-8',
  'sq-9',
  'sq-10',
] as const;

export const REQUIRED_ENV_VARS = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
] as const;
