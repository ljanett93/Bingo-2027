import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  BellRing,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Copy,
  Loader2,
  Lock,
  LockOpen,
  Mail,
  MessageSquare,
  Pencil,
  Printer,
  RotateCcw,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  LIMITS,
  type AdminHubItem,
  type AdminHubSummary,
  type BingoWatchScanResponse,
  type CoAdminPowers,
  type Dispute,
  type Player,
  type PlayerStatus,
  type Room,
} from '../types/bingo';
import {
  approvePlayerBoard,
  approveSquareReplacement,
  bulkApprovePendingPlayers,
  bulkApprovePendingReplacements,
  bulkApproveSubmittedBoards,
  bulkConfirmBingoClaims,
  clearSquareFactCheckFlag,
  confirmBingoSquare,
  delegateToViceCaptain,
  finaliseRoomGame,
  queueAndSendViceCaptainEmail,
  reclaimCaptainControl,
  rejectSquareReplacement,
  removePlayer,
  restoreCoordinatorPlayer,
  returnFlaggedBoardSquares,
  returnSquareToOpen,
  sendSubmissionRemindersNow,
  setPlayerStatus,
  setRoomLocked,
  setRoomRevealBoardsEarly,
  syncCaptainPendingAlertToOutbox,
  unconfirmPlayerBoardApproval,
  updateCoAdminPowers,
  updatePlayerProfile,
  updateRoomDates,
  updateRoomSquareCount,
  updateSquareReviewStatus,
  type PossibleHitWithContext,
} from '../lib/bingoService';
import { findUnsubmittedApprovedPlayersWithEmail } from '../lib/emailHelpers';
import { formatFirestoreUserMessage } from '../lib/firebase';
import {
  buildInviteUrl,
  buildPlayerUrl,
  collectPendingBingoClaims,
  collectPendingSquareReplacements,
  copyToClipboard,
  countCrossedOff,
  countWritten,
  fireFullCardConfetti,
  fireSquareConfetti,
  formatFinishAt,
  formatIsoTimestampDate,
  getCoAdminPowersForRoom,
  getGuessReviewStatus,
  getGuessStatus,
  getPlayerBoardStage,
  getRoomWallRevealState,
  hasFinishAtPassed,
  isActiveViceCaptain,
  isCoordinatorPlayer,
  isPlayerBoardApproved,
  isPlayerBoardAwaitingReview,
  isPlayerBoardSubmitted,
  isValidEmail,
  normalizeFinishAt,
  normalizeOptionalDateTime,
  normalizeSeasonYear,
  normalizeSquareCount,
  playStampChime,
  resolveOriginalCaptainId,
  sortPlayersByNewest,
  sortPlayersForLeaderboard,
  summarizeBoardReview,
  type PendingBingoClaim,
  type PendingSquareReplacement,
} from '../lib/utils';
import { NoteText } from './NoteText';
import { PendingTasksStrip } from './PendingTasksStrip';
import { PlayerAvatar } from './PlayerAvatar';
import { PossibleHitsBoard } from './PossibleHitsBoard';
import { RejectBoardModal } from './RejectBoardModal';
import { RoomCodeBadge } from './RoomCodeBadge';

interface CoordinatorDrawerProps {
  open: boolean;
  room: Room;
  unlocked: boolean;
  pendingPlayers: Player[];
  approvedPlayers: Player[];
  rejectedPlayers: Player[];
  disputes?: Dispute[];
  currentPlayerId: string | null;
  currentUserId: string | null;
  currentProfileEmail: string;
  canPromoteCoordinator: boolean;
  adminSummary?: AdminHubSummary;
  adminSummaryLoading?: boolean;
  onRefreshAdminSummary?: () => void;
  onSelectAdminItem?: (item: AdminHubItem) => void;
  onOpenPlayerBoard: (playerId: string) => void;
  onPlayerRemoved?: (playerId: string) => void;
  onOpenTribunalDispute?: (disputeId: string) => void;
  onOpenA3Print?: () => void;
  onStartExportA3: () => void;
  onCelebrate: (message: string) => void;
  suspendEscape?: boolean;
  initialView?: CaptainView;
  initialSelectedBoardId?: string | null;
  onClose: () => void;
  onUnlock: () => void;
  onLockPanel: () => void;
  possibleHits?: PossibleHitWithContext[];
  possibleHitsLoading?: boolean;
  scanningPossibleHits?: boolean;
  lastScanResult?: BingoWatchScanResponse | null;
  onRunPossibleHitsScan?: () => Promise<void>;
  onClaimPossibleHitForPlayer?: (item: PossibleHitWithContext) => Promise<void>;
  onDismissPossibleHit?: (item: PossibleHitWithContext) => Promise<void>;
  onInspectPossibleHitBoard?: (item: PossibleHitWithContext) => void;
}

export type CaptainView = 'menu' | 'review-boards' | 'approvals' | 'dates' | 'vice-captain';
type BulkConfirmKind = 'claims' | 'replacements' | 'boards' | 'approvals';

const QUICK_REJECT_REASONS = [
  'Not specific enough',
  'Already happened in 2026',
] as const;

const QUICK_QUERY_REASONS = [
  'Can you make this more specific?',
  'Already happened in 2026?',
  'Clarify who this is about?',
] as const;

export function CoordinatorDrawer({
  open,
  room,
  unlocked,
  pendingPlayers,
  approvedPlayers,
  rejectedPlayers,
  disputes = [],
  currentPlayerId,
  currentUserId,
  currentProfileEmail,
  canPromoteCoordinator,
  adminSummary,
  adminSummaryLoading = false,
  onRefreshAdminSummary,
  onSelectAdminItem,
  onOpenPlayerBoard,
  onPlayerRemoved,
  onOpenTribunalDispute: _onOpenTribunalDispute,
  onOpenA3Print,
  onStartExportA3,
  onCelebrate,
  suspendEscape = false,
  initialView = 'menu',
  initialSelectedBoardId = null,
  onClose,
  onUnlock,
  onLockPanel,
  possibleHits = [],
  possibleHitsLoading = false,
  scanningPossibleHits = false,
  lastScanResult = null,
  onRunPossibleHitsScan,
  onClaimPossibleHitForPlayer,
  onDismissPossibleHit,
  onInspectPossibleHitBoard,
}: CoordinatorDrawerProps) {
  const [adminTab, setAdminTab] = useState<'reviews' | 'group-admin'>(() =>
    initialView === 'dates' || initialView === 'vice-captain' ? 'group-admin' : 'reviews',
  );
  const [showGroupSettings, setShowGroupSettings] = useState<boolean>(
    () => initialView === 'dates' || initialView === 'vice-captain',
  );
  const [view, setView] = useState<CaptainView>(initialView);
  const [selectedBoardId, setSelectedBoardId] = useState<string | null>(null);
  const [showAllBoardsDetail, setShowAllBoardsDetail] = useState(false);
  const [showDeclinedRequests, setShowDeclinedRequests] = useState(false);
  const [dateSaveStatus, setDateSaveStatus] = useState<{
    state: 'saving' | 'saved' | 'error';
    label: string;
  } | null>(null);
  const [selectedTribunalSquareIdx, setSelectedTribunalSquareIdx] = useState<number>(0);
  const [squareReviewBusyIdx, setSquareReviewBusyIdx] = useState<number | null>(null);
  const [rejectingSquareIdx, setRejectingSquareIdx] = useState<number | null>(null);
  const [squareRejectNote, setSquareRejectNote] = useState('');
  const [queryingSquareIdx, setQueryingSquareIdx] = useState<number | null>(null);
  const [squareQueryNote, setSquareQueryNote] = useState('');
  const [returningFlaggedBoard, setReturningFlaggedBoard] = useState(false);
  const [copiedPlayerLinkId, setCopiedPlayerLinkId] = useState<string | null>(null);
  const [resendingLinkPlayerId, setResendingLinkPlayerId] = useState<string | null>(null);
  const [resendLinkStatus, setResendLinkStatus] = useState<{
    playerId: string;
    type: 'sent' | 'error';
    message: string;
  } | null>(null);

  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [claimBusyKey, setClaimBusyKey] = useState<string | null>(null);
  const [returningClaimKey, setReturningClaimKey] = useState<string | null>(null);
  const [returnReason, setReturnReason] = useState('');
  const [expandedReviewKey, setExpandedReviewKey] = useState<string | null>(null);
  const [bulkConfirmState, setBulkConfirmState] = useState<{
    kind: BulkConfirmKind;
    count: number;
  } | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNote, setActionNote] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<Player | null>(null);
  const [removeTarget, setRemoveTarget] = useState<Player | null>(null);
  const [removingPlayer, setRemovingPlayer] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  // Room settings & dates state
  const squareCount = normalizeSquareCount(room.squareCount);
  const seasonYear = normalizeSeasonYear(room.seasonYear);
  const normalizedFinishAt = normalizeFinishAt(room.finishAt, seasonYear);
  const normalizedStartAt = normalizeOptionalDateTime(room.startAt) ?? '';
  const normalizedDeadlineAt = normalizeOptionalDateTime(room.submissionDeadlineAt) ?? '';

  const [startAtDraft, setStartAtDraft] = useState<string>(normalizedStartAt);
  const [deadlineAtDraft, setDeadlineAtDraft] = useState<string>(normalizedDeadlineAt);
  const [finishAtDraft, setFinishAtDraft] = useState<string>(normalizedFinishAt);
  const [savingDates, setSavingDates] = useState(false);
  const [sendingReminders, setSendingReminders] = useState(false);
  const [reminderError, setReminderError] = useState<string | null>(null);
  const [reminderSuccess, setReminderSuccess] = useState<string | null>(null);

  const [boardSizeDraft, setBoardSizeDraft] = useState<number>(squareCount);
  const [savingBoardSize, setSavingBoardSize] = useState(false);
  const [confirmTrimOpen, setConfirmTrimOpen] = useState(false);
  const [togglingLock, setTogglingLock] = useState(false);
  const [togglingRevealEarly, setTogglingRevealEarly] = useState(false);
  const [confirmFinaliseOpen, setConfirmFinaliseOpen] = useState(false);
  const [finalisingGame, setFinalisingGame] = useState(false);

  // Co-admin state
  const [selectedViceId, setSelectedViceId] = useState<string>('');
  const [coAdminPowersDraft, setCoAdminPowersDraft] = useState<CoAdminPowers>(() =>
    getCoAdminPowersForRoom(room),
  );
  const [savingPowers, setSavingPowers] = useState(false);
  const [savingDelegation, setSavingDelegation] = useState(false);
  const [notifyingVice, setNotifyingVice] = useState(false);

  // Admin email recovery banner state (for legacy rooms without email on file)
  const [captainEmailDraft, setCaptainEmailDraft] = useState('');
  const [savingCaptainEmail, setSavingCaptainEmail] = useState(false);

  // Replacement state
  const [replacementBusyKey, setReplacementBusyKey] = useState<string | null>(null);
  const [returningReplacementKey, setReturningReplacementKey] = useState<string | null>(null);
  const [replacementReason, setReplacementReason] = useState('');

  const allKnownPlayers = useMemo(
    () => [...approvedPlayers, ...pendingPlayers, ...rejectedPlayers],
    [approvedPlayers, pendingPlayers, rejectedPlayers],
  );
  const originalCaptainId = useMemo(
    () => resolveOriginalCaptainId(room, allKnownPlayers),
    [room, allKnownPlayers],
  );
  const originalCaptainPlayer = useMemo(
    () => allKnownPlayers.find((p) => p.id === originalCaptainId) ?? null,
    [allKnownPlayers, originalCaptainId],
  );
  const activeVicePlayer = useMemo(
    () =>
      room.delegatedToVice && room.viceCaptainId
        ? approvedPlayers.find((p) => p.id === room.viceCaptainId) ?? null
        : null,
    [room.delegatedToVice, room.viceCaptainId, approvedPlayers],
  );
  const viceCandidates = useMemo(
    () =>
      approvedPlayers.filter(
        (p) => p.id !== originalCaptainId && !isCoordinatorPlayer(p),
      ),
    [approvedPlayers, originalCaptainId],
  );
  const isOriginalCaptain = useMemo(() => {
    if (canPromoteCoordinator) return true;
    if (currentPlayerId && originalCaptainId && currentPlayerId === originalCaptainId) {
      return true;
    }
    if (
      currentPlayerId &&
      approvedPlayers.some((p) => p.id === currentPlayerId && isCoordinatorPlayer(p))
    ) {
      return true;
    }
    return false;
  }, [canPromoteCoordinator, currentPlayerId, originalCaptainId, approvedPlayers]);

  const isCurrentCoAdmin =
    !isOriginalCaptain && Boolean(currentPlayerId && isActiveViceCaptain(room, currentPlayerId));
  const activeCoAdminPowers = useMemo(
    () => getCoAdminPowersForRoom(room),
    [room.coAdminPowers],
  );
  const canApproveMembers = !isCurrentCoAdmin || activeCoAdminPowers.approveMembers;
  const canReviewBoards = !isCurrentCoAdmin || activeCoAdminPowers.reviewBoards;
  const canAdjustDates = !isCurrentCoAdmin || activeCoAdminPowers.adjustDates;

  const finishPassed = hasFinishAtPassed(room.finishAt, seasonYear);
  const formattedFinishAt = formatFinishAt(room.finishAt, seasonYear);
  const isGameFinalised = Boolean(room.gameFinalised);

  const lockedBoardCount = useMemo(
    () =>
      allKnownPlayers.filter(
        (p) => p.boardStatus === 'locked' || p.boardLocked === true,
      ).length,
    [allKnownPlayers],
  );
  const hasLockedPlayerBoard = lockedBoardCount > 0;
  const wallReveal = useMemo(
    () => getRoomWallRevealState(room, approvedPlayers),
    [room, approvedPlayers],
  );
  const affectedTrimPlayers = useMemo(() => {
    if (boardSizeDraft >= squareCount) return [];
    return allKnownPlayers.filter((p) =>
      p.guesses
        .slice(boardSizeDraft)
        .some((g) => g.text.trim().length > 0 || getGuessStatus(g) !== 'open'),
    );
  }, [allKnownPlayers, boardSizeDraft, squareCount]);

  const normalizedProfileEmail = currentProfileEmail.trim().toLowerCase();
  const isSelfRow = (player: Player): boolean => {
    if (currentPlayerId && player.id === currentPlayerId) return true;
    if (isCoordinatorPlayer(player)) return true;
    if (currentUserId && player.userId && player.userId === currentUserId) return true;
    if (
      normalizedProfileEmail &&
      player.email &&
      player.email.trim().toLowerCase() === normalizedProfileEmail
    ) {
      return true;
    }
    return false;
  };

  // Split boards into Submitted (awaiting explicit Captain approval), Approved, and Not Submitted Yet
  const pendingSubmittedBoards = useMemo(
    () =>
      sortPlayersByNewest(
        [...approvedPlayers, ...pendingPlayers].filter((p) => isPlayerBoardAwaitingReview(p)),
      ),
    [approvedPlayers, pendingPlayers],
  );
  const approvedBoardsList = useMemo(
    () =>
      sortPlayersForLeaderboard(approvedPlayers.filter((p) => isPlayerBoardApproved(p))),
    [approvedPlayers],
  );
  const rejectedBoardsList = useMemo(
    () =>
      sortPlayersByNewest(
        [...approvedPlayers, ...pendingPlayers].filter((p) => p.boardStatus === 'rejected'),
      ),
    [approvedPlayers, pendingPlayers],
  );
  const unsubmittedBoardsList = useMemo(
    () =>
      sortPlayersForLeaderboard(
        approvedPlayers.filter(
          (p) => !isPlayerBoardSubmitted(p) && p.boardStatus !== 'rejected',
        ),
      ),
    [approvedPlayers],
  );
  const pendingJoinRequests = useMemo(
    () => sortPlayersByNewest(pendingPlayers.filter((p) => !isPlayerBoardSubmitted(p))),
    [pendingPlayers],
  );
  const sortedApproved = useMemo(
    () => sortPlayersForLeaderboard(approvedPlayers),
    [approvedPlayers],
  );
  const sortedRejected = useMemo(
    () => sortPlayersByNewest(rejectedPlayers),
    [rejectedPlayers],
  );
  const allGroupMembers = useMemo(() => {
    const byId = new Map<string, Player>();
    for (const p of [...approvedPlayers, ...pendingPlayers, ...rejectedPlayers]) {
      if (!byId.has(p.id)) byId.set(p.id, p);
    }
    const list = Array.from(byId.values());
    list.sort((a, b) => {
      const aPrimary = isCoordinatorPlayer(a) || a.id === originalCaptainId ? 0 : 1;
      const bPrimary = isCoordinatorPlayer(b) || b.id === originalCaptainId ? 0 : 1;
      if (aPrimary !== bPrimary) return aPrimary - bPrimary;

      const aVice = isActiveViceCaptain(room, a.id) ? 0 : 1;
      const bVice = isActiveViceCaptain(room, b.id) ? 0 : 1;
      if (aVice !== bVice) return aVice - bVice;

      const nameCmp = a.name.trim().localeCompare(b.name.trim(), undefined, { sensitivity: 'base' });
      if (nameCmp !== 0) return nameCmp;

      const aWritten = countWritten(a.guesses);
      const bWritten = countWritten(b.guesses);
      if (bWritten !== aWritten) return bWritten - aWritten;

      const statusOrder = (s: PlayerStatus) => (s === 'approved' ? 0 : s === 'pending' ? 1 : 2);
      const statusCmp = statusOrder(a.status) - statusOrder(b.status);
      if (statusCmp !== 0) return statusCmp;

      return a.id.localeCompare(b.id);
    });
    return list;
  }, [approvedPlayers, pendingPlayers, rejectedPlayers, originalCaptainId, room]);

  const duplicateNameCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of allGroupMembers) {
      const key = p.name.trim().toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [allGroupMembers]);
  const pendingClaims = useMemo(
    () => collectPendingBingoClaims([...approvedPlayers, ...pendingPlayers]),
    [approvedPlayers, pendingPlayers],
  );
  const pendingReplacements = useMemo(
    () => collectPendingSquareReplacements([...approvedPlayers, ...pendingPlayers]),
    [approvedPlayers, pendingPlayers],
  );
  const pendingQueries = useMemo(() => {
    const out: Array<{ player: Player; squareCount: number; firstSquareIdx: number }> = [];
    for (const p of [...approvedPlayers, ...pendingPlayers]) {
      const idxs: number[] = [];
      p.guesses.forEach((g, idx) => {
        if (g.text.trim().length > 0 && getGuessReviewStatus(g, false) === 'queried') {
          idxs.push(idx);
        }
      });
      if (idxs.length > 0) {
        out.push({ player: p, squareCount: idxs.length, firstSquareIdx: idxs[0] });
      }
    }
    return out;
  }, [approvedPlayers, pendingPlayers]);
  const pendingQueriesCount = useMemo(
    () => pendingQueries.reduce((sum, item) => sum + item.squareCount, 0),
    [pendingQueries],
  );
  const pendingRejections = useMemo(() => {
    const out: Array<{
      player: Player;
      wholeBoard: boolean;
      squareCount: number;
      firstSquareIdx: number;
    }> = [];
    for (const p of [...approvedPlayers, ...pendingPlayers]) {
      const idxs: number[] = [];
      p.guesses.forEach((g, idx) => {
        if (g.text.trim().length > 0 && getGuessReviewStatus(g, false) === 'rejected') {
          idxs.push(idx);
        }
      });
      const wholeBoard = p.boardStatus === 'rejected';
      if (wholeBoard || idxs.length > 0) {
        out.push({
          player: p,
          wholeBoard,
          squareCount: idxs.length,
          firstSquareIdx: idxs[0] ?? 0,
        });
      }
    }
    return out;
  }, [approvedPlayers, pendingPlayers]);
  const pendingRejectionsCount = useMemo(
    () =>
      pendingRejections.reduce(
        (sum, item) => sum + (item.squareCount > 0 ? item.squareCount : item.wholeBoard ? 1 : 0),
        0,
      ),
    [pendingRejections],
  );

  const aiFlaggedPlayers = useMemo(() => {
    const out: Array<{ player: Player; flagCount: number; firstSquareIdx: number }> = [];
    for (const p of [...approvedPlayers, ...pendingPlayers]) {
      const flags = p.factCheckFlags ?? [];
      if (flags.length > 0) {
        const idx = p.guesses.findIndex((g) => g.id === flags[0].squareId);
        out.push({ player: p, flagCount: flags.length, firstSquareIdx: idx >= 0 ? idx : 0 });
      }
    }
    return out;
  }, [approvedPlayers, pendingPlayers]);
  const aiFlaggedCount = useMemo(
    () => aiFlaggedPlayers.reduce((sum, item) => sum + item.flagCount, 0),
    [aiFlaggedPlayers],
  );

  const reviewBoardsBadgeCount =
    pendingClaims.length +
    pendingReplacements.length +
    pendingQueriesCount +
    pendingRejectionsCount +
    aiFlaggedCount;
  const approvalsBadgeCount = pendingJoinRequests.length;
  void adminTab;

  const reminderEligiblePlayers = useMemo(
    () => findUnsubmittedApprovedPlayersWithEmail(approvedPlayers),
    [approvedPlayers],
  );

  const activeLeaderPlayer = activeVicePlayer ?? originalCaptainPlayer;
  const activeLeaderMissingEmail =
    Boolean(activeLeaderPlayer) && !isValidEmail(activeLeaderPlayer?.email ?? '');
  const selectedViceCandidate = useMemo(
    () => viceCandidates.find((p) => p.id === selectedViceId) ?? null,
    [viceCandidates, selectedViceId],
  );

  const selectedBoardPlayer = useMemo(
    () =>
      selectedBoardId
        ? pendingSubmittedBoards.find((p) => p.id === selectedBoardId) ??
          rejectedBoardsList.find((p) => p.id === selectedBoardId) ??
          approvedBoardsList.find((p) => p.id === selectedBoardId) ??
          allKnownPlayers.find((p) => p.id === selectedBoardId) ??
          null
        : null,
    [selectedBoardId, pendingSubmittedBoards, rejectedBoardsList, approvedBoardsList, allKnownPlayers],
  );

  // Automated follow-up and digest emails are disabled.
  void disputes;

  useEffect(() => {
    if (open) {
      setView(initialView);
      setAdminTab(
        initialView === 'dates' || initialView === 'vice-captain' ? 'group-admin' : 'reviews',
      );
      setShowGroupSettings(initialView === 'dates' || initialView === 'vice-captain');
      setShowAllBoardsDetail(initialView === 'review-boards' && !initialSelectedBoardId);
      if (initialSelectedBoardId) {
        setSelectedBoardId(initialSelectedBoardId);
        setRejectingSquareIdx(null);
        setSquareRejectNote('');
        setQueryingSquareIdx(null);
        setSquareQueryNote('');
      }
      return;
    }
    setView('menu');
    setAdminTab('reviews');
    setShowGroupSettings(false);
    setShowAllBoardsDetail(false);
    setShowDeclinedRequests(false);
    setDateSaveStatus(null);
    setSelectedBoardId(null);
    setPinInput('');
    setPinError(null);
    setActionError(null);
    setActionNote(null);
    setReminderError(null);
    setReminderSuccess(null);
    setReturningClaimKey(null);
    setReturnReason('');
    setReturningReplacementKey(null);
    setReplacementReason('');
    setExpandedReviewKey(null);
    setBulkConfirmState(null);
    setBulkBusy(false);
    setConfirmTrimOpen(false);
    setRejectTarget(null);
    setConfirmFinaliseOpen(false);
    setStartAtDraft(normalizedStartAt);
    setDeadlineAtDraft(normalizedDeadlineAt);
    setFinishAtDraft(normalizedFinishAt);
    setBoardSizeDraft(squareCount);
    setSelectedViceId(room.delegatedToVice && room.viceCaptainId ? room.viceCaptainId : '');
    setCoAdminPowersDraft(getCoAdminPowersForRoom(room));
    setRejectingSquareIdx(null);
    setSquareRejectNote('');
    setQueryingSquareIdx(null);
    setSquareQueryNote('');
    setResendLinkStatus(null);
    setSquareReviewBusyIdx(null);
    setReturningFlaggedBoard(false);
  }, [
    open,
    initialView,
    initialSelectedBoardId,
    squareCount,
    normalizedStartAt,
    normalizedDeadlineAt,
    normalizedFinishAt,
    room.delegatedToVice,
    room.viceCaptainId,
    room.coAdminPowers,
  ]);

  useEffect(() => {
    setStartAtDraft(normalizedStartAt);
  }, [normalizedStartAt]);

  useEffect(() => {
    setDeadlineAtDraft(normalizedDeadlineAt);
  }, [normalizedDeadlineAt]);

  useEffect(() => {
    setFinishAtDraft(normalizedFinishAt);
  }, [normalizedFinishAt]);

  useEffect(() => {
    setBoardSizeDraft(squareCount);
    setConfirmTrimOpen(false);
  }, [squareCount]);

  useEffect(() => {
    if (selectedBoardPlayer) {
      const flaggedIdx =
        selectedBoardPlayer.factCheckFlags && selectedBoardPlayer.factCheckFlags.length > 0
          ? selectedBoardPlayer.guesses.findIndex(
              (g) =>
                g.id === selectedBoardPlayer.factCheckFlags?.[0]?.squareId &&
                g.text.trim().length > 0,
            )
          : -1;
      const firstFilled = selectedBoardPlayer.guesses.findIndex(
        (g) => g.text.trim().length > 0,
      );
      setSelectedTribunalSquareIdx(
        flaggedIdx >= 0 ? flaggedIdx : firstFilled >= 0 ? firstFilled : 0,
      );
    }
  }, [selectedBoardPlayer?.id]);

  useEffect(() => {
    if (!open || suspendEscape || rejectTarget !== null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (removeTarget !== null) {
          if (!removingPlayer) {
            setRemoveTarget(null);
            setRemoveError(null);
          }
          return;
        }
        if (bulkConfirmState !== null) {
          if (!bulkBusy) setBulkConfirmState(null);
          return;
        }
        if (selectedBoardId) {
          setSelectedBoardId(null);
          return;
        }
        if (view !== 'menu') {
          setView('menu');
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, suspendEscape, rejectTarget, removeTarget, removingPlayer, bulkConfirmState, bulkBusy, selectedBoardId, view, onClose]);

  if (!open) return null;

  const datesDirty =
    startAtDraft !== normalizedStartAt ||
    deadlineAtDraft !== normalizedDeadlineAt ||
    finishAtDraft !== normalizedFinishAt;

  const handlePinSubmit = (e: FormEvent) => {
    e.preventDefault();
    setPinError(null);
    if (!LIMITS.ADMIN_PIN_PATTERN.test(pinInput)) {
      setPinError('Enter the 4-digit Admin PIN.');
      return;
    }
    if (pinInput !== room.adminPin) {
      setPinError('Incorrect PIN. Check with the person who created this group.');
      return;
    }
    setPinInput('');
    onUnlock();
  };

  const handleStatusChange = async (
    player: Player,
    nextStatus: PlayerStatus,
    reasonNote?: string,
  ) => {
    if (nextStatus === 'rejected' && isSelfRow(player)) return;
    setBusyId(player.id);
    setActionError(null);
    setActionNote(null);
    try {
      if (
        nextStatus === 'approved' &&
        isSelfRow(player) &&
        (canPromoteCoordinator || isCoordinatorPlayer(player))
      ) {
        await restoreCoordinatorPlayer(room.code, player.id, true);
      } else {
        await setPlayerStatus(room.code, player.id, nextStatus, {
          playerName: player.name,
          reasonNote,
        });
      }
      if (selectedBoardId === player.id) {
        setSelectedBoardId(null);
      }
      if (nextStatus === 'approved') {
        setActionNote(`Approved ${player.name}.`);
      } else if (nextStatus === 'rejected') {
        setActionNote(`Declined ${player.name}'s request.`);
      } else {
        setActionNote(`Moved ${player.name} back to pending.`);
      }
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmBulkApprove = async () => {
    if (!bulkConfirmState || bulkBusy) return;
    setBulkBusy(true);
    setActionError(null);
    setActionNote(null);
    try {
      if (bulkConfirmState.kind === 'claims') {
        const count = await bulkConfirmBingoClaims(
          room.code,
          pendingClaims.map((c) => ({ player: c.player, squareIndex: c.squareIndex })),
        );
        if (count > 0) {
          fireFullCardConfetti();
          playStampChime(true);
          onCelebrate(`Approved ${count} pending bingo ${count === 1 ? 'claim' : 'claims'}!`);
          setActionNote(`Approved all ${count} pending bingo claims.`);
        }
      } else if (bulkConfirmState.kind === 'replacements') {
        const count = await bulkApprovePendingReplacements(
          room.code,
          pendingReplacements.map((r) => ({ player: r.player, squareIndex: r.squareIndex })),
        );
        if (count > 0) {
          onCelebrate(`Approved ${count} replacement ${count === 1 ? 'prediction' : 'predictions'}!`);
          setActionNote(`Approved all ${count} pending replacements.`);
        }
      } else if (bulkConfirmState.kind === 'approvals') {
        const count = await bulkApprovePendingPlayers(room.code, pendingJoinRequests);
        if (count > 0) {
          setActionNote(`Approved all ${count} join requests.`);
        }
      } else {
        const count = await bulkApproveSubmittedBoards(room.code, pendingSubmittedBoards);
        if (count > 0) {
          fireFullCardConfetti();
          playStampChime(true);
          onCelebrate(`Approved all ${count} submitted boards!`);
          setActionNote(`Approved all ${count} pending submitted boards.`);
        }
      }
      setExpandedReviewKey(null);
      setSelectedBoardId(null);
      setReturningClaimKey(null);
      setReturningReplacementKey(null);
      setBulkConfirmState(null);
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
      setBulkConfirmState(null);
    } finally {
      setBulkBusy(false);
    }
  };

  const handleApproveBoard = async (player: Player) => {
    setBusyId(player.id);
    setActionError(null);
    setActionNote(null);
    try {
      await approvePlayerBoard(room.code, player.id, player.name, player.guesses);
      if (selectedBoardId === player.id) {
        setSelectedBoardId(null);
      }
      onCelebrate(`Approved ${player.name}'s board!`);
      setActionNote(`Approved ${player.name}'s submitted board.`);
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleApproveReviewSquare = async (player: Player, squareIdx: number) => {
    setSquareReviewBusyIdx(squareIdx);
    setActionError(null);
    setActionNote(null);
    try {
      const { autoApprovedBoard, clearedBoardRejection } = await updateSquareReviewStatus(
        room.code,
        player,
        squareIdx,
        'approved',
      );
      if (rejectingSquareIdx === squareIdx) {
        setRejectingSquareIdx(null);
        setSquareRejectNote('');
      }
      if (queryingSquareIdx === squareIdx) {
        setQueryingSquareIdx(null);
        setSquareQueryNote('');
      }
      if (autoApprovedBoard) {
        onCelebrate(`All squares approved — ${player.name}'s board is Approved!`);
        setActionNote(
          clearedBoardRejection
            ? `All squares approved! Removed the Rejected stamp and marked ${player.name}'s board as Approved.`
            : `All squares approved! ${player.name}'s board is now Approved.`,
        );
      } else if (clearedBoardRejection) {
        setActionNote(
          `Marked square ${String(squareIdx + 1).padStart(2, '0')} as Approved and moved ${player.name}'s board back to Submitted · Awaiting review.`,
        );
      } else {
        setActionNote(`Marked square ${String(squareIdx + 1).padStart(2, '0')} as Approved.`);
      }
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setSquareReviewBusyIdx(null);
    }
  };

  const handleClearSquareAiFlag = async (player: Player, squareIdx: number, squareId: string) => {
    setSquareReviewBusyIdx(squareIdx);
    setActionError(null);
    setActionNote(null);
    try {
      await clearSquareFactCheckFlag(room.code, player, squareId);
      setActionNote(`Cleared automated-check flag on square ${String(squareIdx + 1).padStart(2, '0')} for ${player.name}.`);
      onCelebrate(`Cleared flag on square ${String(squareIdx + 1).padStart(2, '0')}!`);
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setSquareReviewBusyIdx(null);
    }
  };

  const handleRejectReviewSquare = async (
    player: Player,
    squareIdx: number,
    note?: string,
  ) => {
    setSquareReviewBusyIdx(squareIdx);
    setActionError(null);
    setActionNote(null);
    try {
      const { clearedBoardRejection, reopenedApprovedBoard } = await updateSquareReviewStatus(
        room.code,
        player,
        squareIdx,
        'rejected',
        note,
      );
      setRejectingSquareIdx(null);
      setSquareRejectNote('');
      if (clearedBoardRejection) {
        setActionNote(
          `Updated square ${String(squareIdx + 1).padStart(2, '0')} to Rejected / Needs Edit and removed the whole-board Rejected stamp.`,
        );
      } else if (reopenedApprovedBoard) {
        setActionNote(
          `Marked square ${String(squareIdx + 1).padStart(2, '0')} as Rejected / Needs Edit. The player can now edit and resubmit this square.`,
        );
      } else {
        setActionNote(
          `Marked square ${String(squareIdx + 1).padStart(2, '0')} as Rejected / Needs Edit. The player can now edit and resubmit this square.`,
        );
      }
      onCelebrate(`Square ${String(squareIdx + 1).padStart(2, '0')} marked Needs Edit for ${player.name}.`);
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setSquareReviewBusyIdx(null);
    }
  };

  const handleQueryReviewSquare = async (
    player: Player,
    squareIdx: number,
    note?: string,
  ) => {
    const cleanNote = note?.trim() ?? '';
    if (!cleanNote) {
      setActionError('Add a short question or note for the player before sending a query.');
      return;
    }
    setSquareReviewBusyIdx(squareIdx);
    setActionError(null);
    setActionNote(null);
    try {
      const { clearedBoardRejection, reopenedApprovedBoard } = await updateSquareReviewStatus(
        room.code,
        player,
        squareIdx,
        'queried',
        cleanNote,
      );
      setQueryingSquareIdx(null);
      setSquareQueryNote('');
      if (clearedBoardRejection) {
        setActionNote(
          `Sent a query on square ${String(squareIdx + 1).padStart(2, '0')} and removed the whole-board Rejected stamp. ${player.name}'s board is now Submitted · Awaiting review.`,
        );
      } else if (reopenedApprovedBoard) {
        setActionNote(
          `Sent a query to ${player.name} on square ${String(squareIdx + 1).padStart(2, '0')} and moved their board back to Submitted · Awaiting review.`,
        );
      } else {
        setActionNote(
          `Sent a query to ${player.name} on square ${String(squareIdx + 1).padStart(2, '0')}. It stays marked "Queried · Awaiting reply" until they respond.`,
        );
      }
      onCelebrate(`Query sent to ${player.name}!`);
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setSquareReviewBusyIdx(null);
    }
  };

  const handleCopyPlayerLink = async (player: Player) => {
    const url = buildPlayerUrl(room.code, player.id);
    const copied = await copyToClipboard(url);
    if (copied) {
      setCopiedPlayerLinkId(player.id);
      onCelebrate(`Copied personal link for ${player.name}!`);
      window.setTimeout(() => {
        setCopiedPlayerLinkId((curr) => (curr === player.id ? null : curr));
      }, 2200);
    } else {
      setActionError(`Could not copy link for ${player.name}. Try copying from their browser address bar.`);
    }
  };

  const handleResendPlayerLink = async (player: Player) => {
    const targetEmail = player.email.trim().toLowerCase();
    if (!isValidEmail(targetEmail)) {
      setResendLinkStatus({
        playerId: player.id,
        type: 'error',
        message: 'No email on file for this player.',
      });
      return;
    }
    if (resendingLinkPlayerId) return;
    setResendingLinkPlayerId(player.id);
    setResendLinkStatus(null);
    try {
      const response = await fetch('/api/send-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: targetEmail,
          name: player.name,
          groups: [
            {
              roomName: room.name,
              roomCode: room.code,
              url: buildPlayerUrl(room.code, player.id),
              playerName: player.name,
              isCoordinator: isCoordinatorPlayer(player) || isActiveViceCaptain(room, player.id),
              stampedCount: countCrossedOff(player.guesses),
              squareCount,
              seasonYear,
            },
          ],
        }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { sent?: boolean; error?: string }
        | null;
      if (!response.ok || !payload?.sent) {
        const message = payload?.error || `Could not send email (HTTP ${response.status}).`;
        setResendLinkStatus({ playerId: player.id, type: 'error', message });
      } else {
        setResendLinkStatus({
          playerId: player.id,
          type: 'sent',
          message: `Sent to ${targetEmail}`,
        });
        onCelebrate(`Personal link emailed to ${player.name}!`);
      }
    } catch {
      setResendLinkStatus({
        playerId: player.id,
        type: 'error',
        message: 'Network error sending email. Please try again.',
      });
    } finally {
      setResendingLinkPlayerId(null);
    }
  };

  const handleFinishReviewReturnFlagged = async (player: Player) => {
    setReturningFlaggedBoard(true);
    setActionError(null);
    setActionNote(null);
    try {
      await returnFlaggedBoardSquares(room.code, player);
      setSelectedBoardId(null);
      setRejectingSquareIdx(null);
      setSquareRejectNote('');
      setActionNote(
        `Sent flagged squares back to ${player.name}. Their approved predictions stay locked in.`,
      );
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setReturningFlaggedBoard(false);
    }
  };

  const handleUnconfirmBoard = async (player: Player) => {
    setBusyId(player.id);
    setActionError(null);
    setActionNote(null);
    try {
      await unconfirmPlayerBoardApproval(room.code, player.id, player.name);
      if (selectedBoardId === player.id) {
        setSelectedBoardId(null);
      }
      setActionNote(
        `Moved ${player.name}'s board back to Submitted · Awaiting review. Other players stay sealed until all boards are approved.`,
      );
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmSquare = async (
    player: Player,
    squareIndex: number,
    buttonEl?: HTMLElement | null,
  ) => {
    const key = `${player.id}:${squareIndex}`;
    setClaimBusyKey(key);
    setActionError(null);
    setActionNote(null);
    try {
      const next = await confirmBingoSquare(room.code, player, squareIndex);
      if (returningClaimKey === key) {
        setReturningClaimKey(null);
        setReturnReason('');
      }
      const totalHit = countCrossedOff(next);
      const isFullCard = totalHit === squareCount;
      fireSquareConfetti(buttonEl ?? null);
      if (isFullCard) {
        window.setTimeout(() => fireFullCardConfetti(), 160);
      }
      playStampChime(isFullCard);
      onCelebrate(
        isFullCard
          ? `Full card! ${player.name} hit all ${squareCount} bingos!`
          : `Bingo confirmed for ${player.name}! (${totalHit}/${squareCount} hit)`,
      );
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setClaimBusyKey(null);
    }
  };

  const handleReturnSquare = async (
    player: Player,
    squareIndex: number,
    reason?: string,
    options?: { skipBanter?: boolean },
  ) => {
    const key = `${player.id}:${squareIndex}`;
    setClaimBusyKey(key);
    setActionError(null);
    setActionNote(null);
    try {
      await returnSquareToOpen(room.code, player, squareIndex, reason, options);
      if (returningClaimKey === key) {
        setReturningClaimKey(null);
        setReturnReason('');
      }
      const msg = options?.skipBanter
        ? `Reverted achieved mark on square ${String(squareIndex + 1).padStart(2, '0')} for ${player.name}.`
        : `Sent square ${String(squareIndex + 1).padStart(2, '0')} back to open for ${player.name}.`;
      setActionNote(msg);
      if (options?.skipBanter) {
        onCelebrate(msg);
      }
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setClaimBusyKey(null);
    }
  };

  const handleApproveReplacement = async (player: Player, squareIndex: number) => {
    const key = `${player.id}:${squareIndex}`;
    setReplacementBusyKey(key);
    setActionError(null);
    setActionNote(null);
    try {
      await approveSquareReplacement(room.code, player, squareIndex);
      if (returningReplacementKey === key) {
        setReturningReplacementKey(null);
        setReplacementReason('');
      }
      onCelebrate(`Replacement approved for ${player.name}!`);
      setActionNote(
        `Approved replacement prediction for ${player.name} (Square ${String(squareIndex + 1).padStart(2, '0')}).`,
      );
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setReplacementBusyKey(null);
    }
  };

  const handleRejectReplacement = async (
    player: Player,
    squareIndex: number,
    reason?: string,
  ) => {
    const key = `${player.id}:${squareIndex}`;
    setReplacementBusyKey(key);
    setActionError(null);
    setActionNote(null);
    try {
      await rejectSquareReplacement(room.code, player, squareIndex, reason);
      if (returningReplacementKey === key) {
        setReturningReplacementKey(null);
        setReplacementReason('');
      }
      setActionNote(
        `Sent square ${String(squareIndex + 1).padStart(2, '0')} back to ${player.name} for another replacement.`,
      );
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setReplacementBusyKey(null);
    }
  };

  const formatSavedClock = () => {
    try {
      return new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date());
    } catch {
      return 'just now';
    }
  };

  const persistSingleDateChange = async (
    field: 'startAt' | 'submissionDeadlineAt' | 'finishAt',
    rawValue: string,
  ) => {
    if (isGameFinalised || !canAdjustDates) return;
    const trimmed = rawValue.trim();
    if (field === 'finishAt') {
      if (!trimmed || !LIMITS.FINISH_AT_PATTERN.test(trimmed)) {
        setDateSaveStatus({ state: 'error', label: 'Choose a valid end date & time.' });
        return;
      }
      if (trimmed === normalizedFinishAt) return;
    } else if (trimmed && !LIMITS.FINISH_AT_PATTERN.test(trimmed)) {
      setDateSaveStatus({
        state: 'error',
        label:
          field === 'startAt'
            ? 'Choose a valid start date & time.'
            : 'Choose a valid deadline date & time.',
      });
      return;
    } else {
      const currentVal = field === 'startAt' ? normalizedStartAt : normalizedDeadlineAt;
      if (trimmed === currentVal) return;
    }

    setSavingDates(true);
    setDateSaveStatus({ state: 'saving', label: 'Saving...' });
    setActionError(null);
    try {
      await updateRoomDates(room.code, {
        [field]: field === 'finishAt' ? trimmed : trimmed || null,
      });
      setDateSaveStatus({
        state: 'saved',
        label: `Updated at ${formatSavedClock()}`,
      });
    } catch (err) {
      const msg = formatFirestoreUserMessage(err);
      setDateSaveStatus({ state: 'error', label: msg });
      setActionError(msg);
    } finally {
      setSavingDates(false);
    }
  };

  const handleSaveDates = async (e: FormEvent) => {
    e.preventDefault();
    if (isGameFinalised || !datesDirty) return;
    setActionError(null);
    setActionNote(null);

    if (startAtDraft && !LIMITS.FINISH_AT_PATTERN.test(startAtDraft)) {
      setDateSaveStatus({ state: 'error', label: 'Choose a valid start date and time.' });
      return;
    }
    if (deadlineAtDraft && !LIMITS.FINISH_AT_PATTERN.test(deadlineAtDraft)) {
      setDateSaveStatus({
        state: 'error',
        label: 'Choose a valid submission deadline date and time.',
      });
      return;
    }
    if (!LIMITS.FINISH_AT_PATTERN.test(finishAtDraft)) {
      setDateSaveStatus({ state: 'error', label: 'Choose a valid end date and time.' });
      return;
    }

    setSavingDates(true);
    setDateSaveStatus({ state: 'saving', label: 'Saving...' });
    try {
      await updateRoomDates(room.code, {
        startAt: startAtDraft || null,
        submissionDeadlineAt: deadlineAtDraft || null,
        finishAt: finishAtDraft,
      });
      setDateSaveStatus({ state: 'saved', label: `Updated at ${formatSavedClock()}` });
      setActionNote('Group dates and times saved.');
    } catch (err) {
      const msg = formatFirestoreUserMessage(err);
      setDateSaveStatus({ state: 'error', label: msg });
      setActionError(msg);
    } finally {
      setSavingDates(false);
    }
  };

  const handleSendRemindersNow = async () => {
    if (sendingReminders) return;
    setReminderError(null);
    setReminderSuccess(null);
    setSendingReminders(true);
    try {
      const result = await sendSubmissionRemindersNow({
        room,
        approvedPlayers,
      });
      if (!result.sent) {
        setReminderError(result.error || 'Could not send reminder emails.');
      } else {
        const msg =
          result.failedCount > 0
            ? `Sent to ${result.sentCount} ${result.sentCount === 1 ? 'player' : 'players'} (${result.failedCount} failed).`
            : `Reminder sent to ${result.sentCount} ${result.sentCount === 1 ? 'player' : 'players'}!`;
        setReminderSuccess(msg);
      }
    } catch (err) {
      setReminderError(
        err instanceof Error ? err.message : 'Failed to send reminder emails.',
      );
    } finally {
      setSendingReminders(false);
    }
  };

  const handleToggleLock = async () => {
    setTogglingLock(true);
    setActionError(null);
    setActionNote(null);
    setConfirmTrimOpen(false);
    try {
      await setRoomLocked(room.code, !room.locked);
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setTogglingLock(false);
    }
  };

  const handleToggleRevealEarly = async () => {
    setTogglingRevealEarly(true);
    setActionError(null);
    setActionNote(null);
    const nextValue = !wallReveal.revealedEarly;
    try {
      await setRoomRevealBoardsEarly(room.code, nextValue);
      setActionNote(
        nextValue
          ? 'Group Wall unlocked early — players can now view everyone’s predictions.'
          : 'Group Wall sealed again until every approved player is locked in.',
      );
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setTogglingRevealEarly(false);
    }
  };

  const applyBoardSizeChange = async (nextCount: number) => {
    setSavingBoardSize(true);
    setActionError(null);
    setActionNote(null);
    try {
      const playersToTrim =
        nextCount < squareCount
          ? allKnownPlayers.filter((p) => p.guesses.length > nextCount)
          : [];
      await updateRoomSquareCount(room.code, nextCount, playersToTrim);
      setConfirmTrimOpen(false);
      setActionNote(`Board size updated to ${nextCount} squares per board.`);
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setSavingBoardSize(false);
    }
  };

  const handleSelectBoardSize = (nextCount: number) => {
    if (savingBoardSize || nextCount === squareCount) return;
    setActionError(null);
    setActionNote(null);
    const hasTextPastNext =
      nextCount < squareCount &&
      allKnownPlayers.some((p) =>
        p.guesses
          .slice(nextCount)
          .some((g) => g.text.trim().length > 0 || getGuessStatus(g) !== 'open'),
      );
    if (hasLockedPlayerBoard || hasTextPastNext || room.locked) {
      setBoardSizeDraft(nextCount);
      setConfirmTrimOpen(true);
      return;
    }
    setBoardSizeDraft(nextCount);
    setConfirmTrimOpen(false);
    void applyBoardSizeChange(nextCount);
  };

  const handleConfirmFinaliseGame = async () => {
    if (!finishPassed || isGameFinalised) return;
    setFinalisingGame(true);
    setActionError(null);
    setActionNote(null);
    try {
      const ranked = sortPlayersForLeaderboard(approvedPlayers);
      const topScore = ranked.length > 0 ? countCrossedOff(ranked[0].guesses) : 0;
      const leaders =
        topScore > 0 ? ranked.filter((p) => countCrossedOff(p.guesses) === topScore) : [];
      const leaderNames = leaders.map((l) => l.name).join(' & ');
      const announcement =
        leaders.length > 1
          ? `🏆 All bingos are in! Official ${seasonYear} Co-Champions: ${leaderNames} (${topScore} ${topScore === 1 ? 'Bingo' : 'Bingos'})!`
          : leaders.length === 1
            ? `🏆 All bingos are in! Official ${seasonYear} Champion: ${leaderNames} (${topScore} ${topScore === 1 ? 'Bingo' : 'Bingos'})!`
            : `🏆 All bingos are in! Final ${seasonYear} standings are now official.`;
      await finaliseRoomGame(room.code, announcement);
      setConfirmFinaliseOpen(false);
      fireFullCardConfetti();
      playStampChime(true);
      onCelebrate(`Official ${seasonYear} Champion crowned!`);
      setActionNote('All bingos confirmed in — the Group Wall now shows the official final standings.');
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setFinalisingGame(false);
    }
  };

  const handleSaveCaptainEmail = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeLeaderPlayer) return;
    const trimmed = captainEmailDraft.trim().toLowerCase();
    if (!isValidEmail(trimmed)) {
      setActionError('Enter a valid email address to receive pending approval digests.');
      return;
    }
    setSavingCaptainEmail(true);
    setActionError(null);
    setActionNote(null);
    try {
      await updatePlayerProfile(room.code, activeLeaderPlayer.id, {
        name: activeLeaderPlayer.name,
        email: trimmed,
        photoUrl: activeLeaderPlayer.photoUrl,
      });
      setCaptainEmailDraft('');
      setActionNote(`Saved ${trimmed} — you'll get one daily summary when items need review.`);
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setSavingCaptainEmail(false);
    }
  };

  const notifyViceCaptainHelper = async (vicePlayer: Player): Promise<string> => {
    if (!isValidEmail(vicePlayer.email)) {
      return `${vicePlayer.name} doesn't have an email saved — give them a nudge in Banter or WhatsApp!`;
    }
    const result = await queueAndSendViceCaptainEmail({
      room,
      viceCaptain: vicePlayer,
      captainName: originalCaptainPlayer?.name || 'Group Admin',
      pendingCount: reviewBoardsBadgeCount + approvalsBadgeCount,
      actionUrl: buildInviteUrl(room.code),
    });
    if (result.sent) {
      return `Sent Co-admin email to ${vicePlayer.name}.`;
    }
    if (result.queued) {
      return `Queued Co-admin email for ${vicePlayer.name} — it'll go out with the next digest.`;
    }
    return `Delegated to ${vicePlayer.name}, but couldn't send the email right now — give them a nudge in Banter!`;
  };

  const handleDelegateVice = async () => {
    if (!selectedViceId) return;
    const candidate = approvedPlayers.find((p) => p.id === selectedViceId);
    if (!candidate) return;
    setSavingDelegation(true);
    setActionError(null);
    setActionNote(null);
    try {
      await delegateToViceCaptain(
        room.code,
        originalCaptainId,
        candidate.id,
        candidate.name,
        coAdminPowersDraft,
      );
      const notifyNote = await notifyViceCaptainHelper(candidate);
      setActionNote(`Delegated Co-admin powers to ${candidate.name}. ${notifyNote}`);
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setSavingDelegation(false);
    }
  };

  const handleSaveCoAdminPowers = async () => {
    if (!activeVicePlayer) return;
    setSavingPowers(true);
    setActionError(null);
    setActionNote(null);
    try {
      await updateCoAdminPowers(room.code, coAdminPowersDraft);
      setActionNote(`Updated Co-admin permissions for ${activeVicePlayer.name}.`);
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setSavingPowers(false);
    }
  };

  const handleNotifyViceAgain = async () => {
    if (!activeVicePlayer || notifyingVice) return;
    setNotifyingVice(true);
    setActionError(null);
    setActionNote(null);
    try {
      const notifyNote = await notifyViceCaptainHelper(activeVicePlayer);
      setActionNote(notifyNote);
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setNotifyingVice(false);
    }
  };

  const handleReclaimCaptain = async () => {
    setSavingDelegation(true);
    setActionError(null);
    setActionNote(null);
    try {
      await reclaimCaptainControl(
        room.code,
        originalCaptainId,
        originalCaptainPlayer?.name,
      );
      setSelectedViceId('');
      setActionNote('Reclaimed Group Admin control.');
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setSavingDelegation(false);
    }
  };

  const handleCopyInvite = async () => {
    const ok = await copyToClipboard(buildInviteUrl(room.code));
    if (ok) {
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 2200);
    }
  };

  void reviewBoardsBadgeCount;
  void approvalsBadgeCount;

  const headerTitle = !unlocked
    ? 'Admin Page'
    : selectedBoardPlayer
      ? selectedBoardPlayer.name
      : isCurrentCoAdmin
        ? 'Co-admin Page'
        : 'Admin Page';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="coordinator-title"
      className="fixed inset-x-0 top-14 bottom-0 z-40 flex items-end sm:items-center justify-center p-0 sm:p-4 print:hidden"
    >
      <button
        type="button"
        aria-label="Close Group Admin panel"
        onClick={onClose}
        className="absolute inset-0 bg-black/65 backdrop-blur-xs"
      />

      <div className="relative w-full sm:max-w-lg max-h-[calc(100dvh-4.25rem)] sm:max-h-[calc(100dvh-6rem)] bg-surface border border-line-strong rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden animate-sheet-up">
        {/* Header */}
        <div className="px-5 sm:px-6 pt-3 sm:pt-5 pb-3.5 border-b border-line shrink-0 space-y-3">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-line-strong mx-auto mb-1"
          />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              {unlocked && selectedBoardPlayer ? (
                <button
                  type="button"
                  onClick={() => {
                    setActionError(null);
                    setActionNote(null);
                    setSelectedBoardId(null);
                  }}
                  className="-ml-1 mb-1 px-1 py-0.5 inline-flex items-center gap-1 text-xs font-medium text-gold-bright hover:underline underline-offset-2 rounded-md"
                >
                  <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Back to Admin Page</span>
                </button>
              ) : (
                <p className="text-xs text-ink-subtle truncate mb-0.5">{room.name}</p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="coordinator-title"
                  className="text-xl sm:text-2xl font-bold text-ink flex items-center gap-2 truncate"
                >
                  {unlocked && !selectedBoardPlayer && (
                    <ShieldCheck className="w-5 h-5 text-gold shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate">{headerTitle}</span>
                </h2>
                {!selectedBoardPlayer && <RoomCodeBadge roomCode={room.code} size="sm" />}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors shrink-0"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          {unlocked && !selectedBoardPlayer && (
            <div
              role="tablist"
              aria-label="Admin view mode"
              className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-canvas/85 border border-line"
            >
              <button
                type="button"
                role="tab"
                aria-selected={!showGroupSettings}
                onClick={() => {
                  setActionError(null);
                  setActionNote(null);
                  setShowGroupSettings(false);
                }}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                  !showGroupSettings
                    ? 'bg-gold text-gold-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Group Admin</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={showGroupSettings}
                onClick={() => {
                  setActionError(null);
                  setActionNote(null);
                  setShowGroupSettings(true);
                }}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                  showGroupSettings
                    ? 'bg-gold text-gold-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Settings className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Group Settings</span>
              </button>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5">
          {!unlocked ? (
            <form onSubmit={handlePinSubmit} className="space-y-5" noValidate>
              <p className="text-sm text-ink-muted leading-relaxed">
                Enter this group&apos;s 4-digit Admin PIN to review boards, approve members, and
                manage group dates.
              </p>
              <div>
                <label
                  htmlFor="coordinator-pin"
                  className="block text-sm font-medium text-ink mb-1.5"
                >
                  4-Digit Admin PIN
                </label>
                <input
                  id="coordinator-pin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  autoFocus
                  maxLength={4}
                  value={pinInput}
                  onChange={(e) => {
                    setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4));
                    if (pinError) setPinError(null);
                  }}
                  placeholder="••••"
                  className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-canvas border border-line-strong font-mono text-lg tracking-[0.45em] font-tabular text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold"
                />
              </div>

              {pinError && (
                <p
                  role="alert"
                  className="text-sm text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3.5 py-2.5"
                >
                  {pinError}
                </p>
              )}

              <button
                type="submit"
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover transition-colors whitespace-nowrap"
              >
                Unlock Group Admin Panel
              </button>
            </form>
          ) : (
            <div className="space-y-5">
              {actionError && (
                <p
                  role="alert"
                  className="text-sm text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3.5 py-2.5"
                >
                  {actionError}
                </p>
              )}

              {actionNote && (
                <p
                  role="status"
                  className="text-sm text-pine-ink bg-pine-soft border border-pine-line rounded-xl px-3.5 py-2.5 flex items-start justify-between gap-3"
                >
                  <span className="leading-snug">{actionNote}</span>
                  <button
                    type="button"
                    onClick={() => setActionNote(null)}
                    aria-label="Dismiss note"
                    className="text-pine-ink/80 hover:text-pine-ink shrink-0"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </p>
              )}

              {/* SINGLE UNIFIED ADMIN PAGE */}
              {!selectedBoardPlayer && !showGroupSettings && (
                <>
                  {/* Compact strip — ONLY shown when there are active queries, rejections, AI flags, or flagged claims */}
                  {(pendingQueriesCount > 0 || pendingRejectionsCount > 0 || aiFlaggedCount > 0 || pendingClaims.length > 0) && (
                    <section
                      aria-label="Active queries, rejections, AI flags, and flagged claims"
                      className="rounded-2xl bg-canvas/75 border border-line p-2.5"
                    >
                      <div className="flex flex-wrap gap-1.5">
                        {aiFlaggedCount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              const first = aiFlaggedPlayers[0];
                              if (!first) return;
                              setActionError(null);
                              setActionNote(null);
                              setSelectedTribunalSquareIdx(first.firstSquareIdx);
                              setRejectingSquareIdx(null);
                              setSquareRejectNote('');
                              setQueryingSquareIdx(null);
                              setSquareQueryNote('');
                              setSelectedBoardId(first.player.id);
                            }}
                            className="flex-1 min-w-[110px] min-h-[38px] px-2.5 py-1.5 rounded-xl bg-surface/85 border border-amber-400/75 hover:border-amber-400 transition-colors flex items-center justify-between gap-1.5"
                          >
                            <span className="flex items-center gap-1 min-w-0">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                              <span className="text-[11px] font-medium text-amber-ink truncate">AI Flagged</span>
                            </span>
                            <span className="text-xs font-bold font-tabular text-amber-ink shrink-0">
                              {aiFlaggedCount}
                            </span>
                          </button>
                        )}

                        {pendingQueriesCount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              const first = pendingQueries[0];
                              if (!first) return;
                              setActionError(null);
                              setActionNote(null);
                              setSelectedTribunalSquareIdx(first.firstSquareIdx);
                              setRejectingSquareIdx(null);
                              setSquareRejectNote('');
                              setQueryingSquareIdx(null);
                              setSquareQueryNote('');
                              setSelectedBoardId(first.player.id);
                            }}
                            className="flex-1 min-w-[110px] min-h-[38px] px-2.5 py-1.5 rounded-xl bg-surface/85 border border-amber-line/70 hover:border-amber-line transition-colors flex items-center justify-between gap-1.5"
                          >
                            <span className="flex items-center gap-1 min-w-0">
                              <MessageSquare className="w-3.5 h-3.5 text-amber-ink shrink-0" aria-hidden="true" />
                              <span className="text-[11px] font-medium text-ink-muted truncate">Queries</span>
                            </span>
                            <span className="text-xs font-bold font-tabular text-amber-ink shrink-0">
                              {pendingQueriesCount}
                            </span>
                          </button>
                        )}

                        {pendingRejectionsCount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              const first = pendingRejections[0];
                              if (!first) return;
                              setActionError(null);
                              setActionNote(null);
                              setSelectedTribunalSquareIdx(first.firstSquareIdx);
                              setRejectingSquareIdx(null);
                              setSquareRejectNote('');
                              setQueryingSquareIdx(null);
                              setSquareQueryNote('');
                              setSelectedBoardId(first.player.id);
                            }}
                            className="flex-1 min-w-[110px] min-h-[38px] px-2.5 py-1.5 rounded-xl bg-surface/85 border border-rose-line/70 hover:border-rose-line transition-colors flex items-center justify-between gap-1.5"
                          >
                            <span className="flex items-center gap-1 min-w-0">
                              <Ban className="w-3.5 h-3.5 text-rose-accent shrink-0" aria-hidden="true" />
                              <span className="text-[11px] font-medium text-ink-muted truncate">Rejections</span>
                            </span>
                            <span className="text-xs font-bold font-tabular text-rose-accent shrink-0">
                              {pendingRejectionsCount}
                            </span>
                          </button>
                        )}

                        {pendingClaims.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setShowAllBoardsDetail(true)}
                            className="flex-1 min-w-[110px] min-h-[38px] px-2.5 py-1.5 rounded-xl bg-surface/85 border border-gold/55 hover:border-gold transition-colors flex items-center justify-between gap-1.5"
                          >
                            <span className="flex items-center gap-1 min-w-0">
                              <Sparkles className="w-3.5 h-3.5 text-gold-bright shrink-0" aria-hidden="true" />
                              <span className="text-[11px] font-medium text-ink-muted truncate">Claims</span>
                            </span>
                            <span className="text-xs font-bold font-tabular text-gold-bright shrink-0">
                              {pendingClaims.length}
                            </span>
                          </button>
                        )}
                      </div>
                    </section>
                  )}

                  {adminSummary &&
                    adminSummary.managedGroupCount > 1 &&
                    onRefreshAdminSummary &&
                    onSelectAdminItem && (
                      <PendingTasksStrip
                        summary={adminSummary}
                        loading={adminSummaryLoading}
                        currentRoomCode={room.code}
                        onRefresh={onRefreshAdminSummary}
                        onSelectItem={onSelectAdminItem}
                      />
                    )}

                  {canReviewBoards &&
                    onRunPossibleHitsScan &&
                    onClaimPossibleHitForPlayer &&
                    onDismissPossibleHit && (
                      <PossibleHitsBoard
                        items={possibleHits}
                        loading={possibleHitsLoading}
                        scanning={scanningPossibleHits}
                        lastScanResult={lastScanResult}
                        managedRoomCodes={
                          adminSummary && adminSummary.groups.length > 0
                            ? adminSummary.groups.map((g) => g.roomCode)
                            : [room.code]
                        }
                        currentRoomCode={room.code}
                        onRunScan={onRunPossibleHitsScan}
                        onClaimForPlayer={onClaimPossibleHitForPlayer}
                        onDismissHit={onDismissPossibleHit}
                        onInspectBoard={(item) => {
                          if (item.room.code === room.code) {
                            setActionError(null);
                            setActionNote(null);
                            setSelectedTribunalSquareIdx(item.squareIndex);
                            setRejectingSquareIdx(null);
                            setSquareRejectNote('');
                            setQueryingSquareIdx(null);
                            setSquareQueryNote('');
                            setSelectedBoardId(item.player.id);
                          } else {
                            onInspectPossibleHitBoard?.(item);
                          }
                        }}
                      />
                    )}

                  {/* Primary Admin email is optional — never nag or require email to run a group. */}
                  {void activeLeaderMissingEmail}
                  {void handleSaveCaptainEmail}
                  {void captainEmailDraft}
                  {void savingCaptainEmail}
                  {void syncCaptainPendingAlertToOutbox}
                  {void reminderEligiblePlayers}

                  {/* Legacy pending join requests — only shown if an older room still has unapproved records */}
                  {canApproveMembers && pendingJoinRequests.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-subtle font-tabular flex items-center gap-1.5">
                          <UserPlus className="w-3.5 h-3.5 text-pine-ink shrink-0" aria-hidden="true" />
                          <span>Legacy Pending Joins ({pendingJoinRequests.length})</span>
                        </h3>
                        {pendingJoinRequests.length >= 2 && (
                          <button
                            type="button"
                            disabled={bulkBusy}
                            onClick={() =>
                              setBulkConfirmState({
                                kind: 'approvals',
                                count: pendingJoinRequests.length,
                              })
                            }
                            className="min-h-[28px] px-2 py-1 rounded-lg bg-gold text-gold-ink text-[11px] font-semibold hover:bg-gold-hover disabled:opacity-60 inline-flex items-center gap-1 font-tabular"
                          >
                            <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>Activate All</span>
                          </button>
                        )}
                      </div>
                      <ul className="space-y-1.5">
                        {pendingJoinRequests.map((player) => {
                          const isBusy = busyId === player.id;
                          return (
                            <li
                              key={player.id}
                              className="rounded-xl bg-surface-muted/55 border border-line px-3 py-2 flex items-center justify-between gap-2"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <PlayerAvatar name={player.name} photoUrl={player.photoUrl} size="xs" />
                                <p className="text-xs font-semibold text-ink truncate">{player.name}</p>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleStatusChange(player, 'approved')}
                                  className="min-h-[30px] px-2.5 py-1 rounded-lg bg-gold text-gold-ink text-[11px] font-semibold hover:bg-gold-hover disabled:opacity-60 inline-flex items-center gap-1 shrink-0"
                                >
                                  {isBusy ? (
                                    <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                                  ) : (
                                    <Check className="w-3 h-3" aria-hidden="true" />
                                  )}
                                  <span>Activate</span>
                                </button>
                                {!isCoordinatorPlayer(player) && player.id !== originalCaptainId && (
                                  <button
                                    type="button"
                                    disabled={isBusy || removingPlayer}
                                    onClick={() => {
                                      setRemoveError(null);
                                      setRemoveTarget(player);
                                    }}
                                    aria-label={`Remove ${player.name}`}
                                    title={`Remove ${player.name}`}
                                    className="min-h-[30px] min-w-[30px] px-2 py-1 rounded-lg bg-surface-muted border border-line text-ink-subtle hover:text-rose-accent hover:border-rose-line hover:bg-rose-bg/50 disabled:opacity-45 transition-colors inline-flex items-center justify-center shrink-0"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                  {void showDeclinedRequests}
                  {void setShowDeclinedRequests}
                  {void sortedRejected}

                  {/* Active Queries & Rejections — only rendered when there are active items */}
                  {canReviewBoards &&
                    (pendingQueries.length > 0 ||
                      pendingRejections.length > 0 ||
                      rejectedBoardsList.length > 0 ||
                      pendingClaims.length > 0 ||
                      pendingReplacements.length > 0) && (
                    <div className="pt-4 border-t border-line space-y-2.5">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-subtle font-tabular flex items-center gap-1.5">
                        <ClipboardCheck className="w-3.5 h-3.5 text-gold shrink-0" aria-hidden="true" />
                        <span>Active Queries &amp; Rejections ({pendingQueries.length + pendingRejections.length})</span>
                      </h3>
                      {(pendingQueries.length > 0 || rejectedBoardsList.length > 0) && (
                        <ul className="space-y-2">
                          {pendingQueries.map((item) => (
                            <li key={`query:${item.player.id}`}>
                              <button
                                type="button"
                                onClick={() => {
                                  setActionError(null);
                                  setActionNote(null);
                                  setSelectedTribunalSquareIdx(item.firstSquareIdx);
                                  setRejectingSquareIdx(null);
                                  setSquareRejectNote('');
                                  setQueryingSquareIdx(null);
                                  setSquareQueryNote('');
                                  setSelectedBoardId(item.player.id);
                                }}
                                className="w-full px-3.5 py-3 rounded-2xl bg-amber-bg/45 border border-amber-line/80 hover:border-gold/70 hover:bg-amber-bg/65 transition-colors flex items-center gap-3 text-left"
                              >
                                <PlayerAvatar name={item.player.name} photoUrl={item.player.photoUrl} size="sm" />
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <p className="text-sm font-semibold text-ink truncate">
                                      {item.player.name}
                                    </p>
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-bg border border-amber-line text-[10px] font-semibold text-amber-ink leading-none">
                                      <MessageSquare className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                      <span>
                                        {item.squareCount} {item.squareCount === 1 ? 'query' : 'queries'}
                                      </span>
                                    </span>
                                  </div>
                                  <p className="text-xs text-ink-subtle font-tabular mt-0.5">
                                    Tap to view reply, clear flag, or reject
                                  </p>
                                </div>
                                <ChevronRight className="w-4 h-4 text-ink-subtle shrink-0" aria-hidden="true" />
                              </button>
                            </li>
                          ))}
                          {rejectedBoardsList.map((player) => {
                            const writtenCount = countWritten(player.guesses);
                            const boardSummary = summarizeBoardReview(player.guesses, false);
                            const hasSquareStatuses =
                              boardSummary.approved > 0 ||
                              boardSummary.queried > 0 ||
                              boardSummary.rejected > 0 ||
                              boardSummary.tribunal > 0;
                            return (
                              <li key={player.id}>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActionError(null);
                                    setActionNote(null);
                                    setSelectedTribunalSquareIdx(0);
                                    setRejectingSquareIdx(null);
                                    setSquareRejectNote('');
                                    setQueryingSquareIdx(null);
                                    setSquareQueryNote('');
                                    setSelectedBoardId(player.id);
                                  }}
                                  className="w-full px-3.5 py-3 rounded-2xl bg-rose-bg/35 border border-rose-line/80 hover:border-gold/70 hover:bg-rose-bg/55 transition-colors flex items-center gap-3 text-left"
                                >
                                  <PlayerAvatar name={player.name} photoUrl={player.photoUrl} size="sm" />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <p className="text-sm font-semibold text-ink truncate">
                                        {player.name}
                                      </p>
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-rose-bg border border-rose-line text-[10px] font-semibold text-rose-accent leading-none">
                                        <Ban className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                        <span>Rejected · Tap to amend</span>
                                      </span>
                                    </div>
                                    <p className="text-xs text-ink-subtle font-tabular mt-0.5">
                                      {hasSquareStatuses
                                        ? boardSummary.progressLabel
                                        : `${writtenCount}/${squareCount} squares · Tap to inspect & update`}
                                    </p>
                                  </div>
                                  <ChevronRight className="w-4 h-4 text-ink-subtle shrink-0" aria-hidden="true" />
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}

                      {(pendingClaims.length > 0 || pendingReplacements.length > 0) && (
                        <button
                          type="button"
                          onClick={() => setShowAllBoardsDetail((prev) => !prev)}
                          className="w-full min-h-[38px] px-3 py-2 rounded-xl bg-canvas/70 border border-line hover:border-gold/50 text-xs font-medium text-ink-muted hover:text-gold-bright transition-colors flex items-center justify-between gap-2"
                        >
                          <span>
                            {`Legacy flagged claims (${pendingClaims.length + pendingReplacements.length})`}
                          </span>
                          <ChevronDown
                            className={`w-4 h-4 shrink-0 transition-transform ${showAllBoardsDetail ? 'rotate-180 text-gold-bright' : ''}`}
                            aria-hidden="true"
                          />
                        </button>
                      )}
                    </div>
                  )}

                  {/* All Members — View progress, recover links & remove duplicates */}
                  <div className="pt-4 border-t border-line">
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-subtle font-tabular">
                        Members · All Profiles ({allGroupMembers.length})
                      </h3>
                      {!currentPlayerId && originalCaptainPlayer && (
                        <button
                          type="button"
                          onClick={() => {
                            onOpenPlayerBoard(originalCaptainPlayer.id);
                            onClose();
                          }}
                          className="text-xs font-medium text-gold-bright hover:underline underline-offset-2"
                        >
                          Open my board
                        </button>
                      )}
                    </div>
                    {allGroupMembers.length === 0 ? (
                      <p className="text-xs text-ink-subtle py-1">No members in this group yet.</p>
                    ) : (
                      <ul className="rounded-2xl bg-canvas/60 border border-line divide-y divide-line/80 overflow-hidden">
                        {allGroupMembers.map((player) => {
                          const isCoord = isCoordinatorPlayer(player);
                          const isPrimaryAdmin = isCoord || player.id === originalCaptainId;
                          const isVice = isActiveViceCaptain(room, player.id);
                          const stageInfo = getPlayerBoardStage(player, squareCount);
                          const writtenCount = stageInfo.writtenCount;
                          const isDuplicateName =
                            (duplicateNameCounts.get(player.name.trim().toLowerCase()) ?? 0) > 1;
                          const hasEmail = isValidEmail(player.email);
                          const isCopied = copiedPlayerLinkId === player.id;
                          const isResending = resendingLinkPlayerId === player.id;
                          const isBusy = busyId === player.id;
                          const rowStatus =
                            resendLinkStatus?.playerId === player.id ? resendLinkStatus : null;
                          const canInspectBoard =
                            canReviewBoards &&
                            player.status !== 'rejected' &&
                            (stageInfo.stage === 'approved' ||
                              stageInfo.stage === 'submitted' ||
                              stageInfo.stage === 'rejected');
                          return (
                            <li
                              key={player.id}
                              className="px-3.5 py-2.5 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <button
                                  type="button"
                                  disabled={!canInspectBoard}
                                  onClick={() => {
                                    if (!canInspectBoard) return;
                                    setActionError(null);
                                    setActionNote(null);
                                    setSelectedTribunalSquareIdx(0);
                                    setRejectingSquareIdx(null);
                                    setSquareRejectNote('');
                                    setQueryingSquareIdx(null);
                                    setSquareQueryNote('');
                                    setSelectedBoardId(player.id);
                                  }}
                                  className="min-w-0 flex-1 flex items-center gap-2.5 text-left rounded-xl transition-colors enabled:hover:text-gold-bright disabled:cursor-default"
                                >
                                  <PlayerAvatar
                                    name={player.name}
                                    photoUrl={player.photoUrl}
                                    size="xs"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="text-sm font-medium text-ink truncate">
                                        {player.name}
                                      </span>
                                      {isPrimaryAdmin && (
                                        <span className="text-[10px] font-semibold text-gold-bright whitespace-nowrap shrink-0">
                                          Admin
                                        </span>
                                      )}
                                      {!isPrimaryAdmin && isVice && (
                                        <span className="text-[10px] font-semibold text-pine-ink whitespace-nowrap shrink-0">
                                          Co-admin
                                        </span>
                                      )}
                                      {isDuplicateName && (
                                        <span className="px-1.5 py-0.5 rounded bg-amber-bg border border-amber-line text-[9px] font-semibold text-amber-ink leading-none whitespace-nowrap shrink-0">
                                          Duplicate
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-1.5 flex-wrap mt-0.5 text-[11px] font-tabular">
                                      <span
                                        className={
                                          writtenCount === 0
                                            ? 'text-ink-subtle font-medium'
                                            : 'text-ink-muted font-medium'
                                        }
                                      >
                                        {writtenCount}/{squareCount} written
                                      </span>
                                      <span className="text-ink-subtle/60" aria-hidden="true">·</span>
                                      {player.status === 'rejected' ? (
                                        <span className="text-rose-accent font-semibold">
                                          Removed/Declined
                                        </span>
                                      ) : player.status === 'pending' ? (
                                        <span className="text-amber-ink font-semibold">
                                          Pending join
                                        </span>
                                      ) : stageInfo.stage === 'approved' || stageInfo.stage === 'submitted' ? (
                                        stageInfo.label === 'Live · Flagged' ? (
                                          <span className="text-amber-ink font-semibold">
                                            Live · Flagged ({player.factCheckFlags?.length ?? 0})
                                          </span>
                                        ) : (
                                          <span className="text-gold-bright font-semibold">
                                            Live · Active
                                          </span>
                                        )
                                      ) : stageInfo.stage === 'ready_to_submit' ? (
                                        <span className="text-pine-ink font-semibold">
                                          Ready to submit
                                        </span>
                                      ) : stageInfo.stage === 'rejected' ? (
                                        <span className="text-rose-accent font-semibold">
                                          Needs tweak
                                        </span>
                                      ) : stageInfo.stage === 'draft' ? (
                                        <span className="text-ink-muted font-medium">
                                          Draft
                                        </span>
                                      ) : (
                                        <span className="text-ink-subtle font-medium">
                                          Not started
                                        </span>
                                      )}
                                      {stageInfo.stage !== 'approved' &&
                                        stageInfo.stage !== 'submitted' &&
                                        (player.factCheckFlags?.length ?? 0) > 0 && (
                                          <>
                                            <span className="text-ink-subtle/60" aria-hidden="true">·</span>
                                            <span className="text-amber-ink font-semibold">
                                              {player.factCheckFlags?.length} AI flagged
                                            </span>
                                          </>
                                        )}
                                    </div>
                                  </div>
                                </button>

                                {!isPrimaryAdmin && (
                                  <button
                                    type="button"
                                    disabled={removingPlayer || isBusy}
                                    onClick={() => {
                                      setActionError(null);
                                      setRemoveError(null);
                                      setRemoveTarget(player);
                                    }}
                                    aria-label={`Remove ${player.name} (${writtenCount}/${squareCount} written)`}
                                    title={`Remove ${player.name} (${writtenCount}/${squareCount} written)`}
                                    className="min-h-[34px] px-2.5 py-1.5 rounded-xl bg-rose-bg/70 border border-rose-line/80 text-rose-accent hover:bg-rose-bg hover:border-rose-accent/80 disabled:opacity-45 transition-colors inline-flex items-center gap-1 text-[11px] font-semibold shrink-0 whitespace-nowrap"
                                  >
                                    <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    <span>Remove</span>
                                  </button>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 pl-8">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={() => void handleCopyPlayerLink(player)}
                                    className="min-h-[28px] px-2 py-1 rounded-lg bg-surface-muted border border-line hover:border-gold/60 text-[11px] font-medium text-ink-muted hover:text-gold-bright transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                                  >
                                    {isCopied ? (
                                      <>
                                        <Check className="w-3 h-3 text-pine-ink shrink-0" aria-hidden="true" />
                                        <span className="text-pine-ink">Copied</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3 h-3 shrink-0" aria-hidden="true" />
                                        <span>Copy Link</span>
                                      </>
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={!hasEmail || isResending}
                                    title={
                                      hasEmail
                                        ? `Email personal link to ${player.email}`
                                        : 'No email saved on file'
                                    }
                                    onClick={() => void handleResendPlayerLink(player)}
                                    className="min-h-[28px] px-2 py-1 rounded-lg bg-surface-muted border border-line hover:border-gold/60 text-[11px] font-medium text-ink-muted hover:text-gold-bright disabled:opacity-45 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                                  >
                                    {isResending ? (
                                      <>
                                        <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
                                        <span>Sending...</span>
                                      </>
                                    ) : (
                                      <>
                                        <Mail className="w-3 h-3 shrink-0" aria-hidden="true" />
                                        <span>Resend Link</span>
                                      </>
                                    )}
                                  </button>
                                  {player.status !== 'approved' && canApproveMembers && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleStatusChange(player, 'approved')}
                                      className="min-h-[28px] px-2 py-1 rounded-lg bg-gold text-gold-ink text-[11px] font-semibold hover:bg-gold-hover disabled:opacity-60 inline-flex items-center gap-1 whitespace-nowrap"
                                    >
                                      {isBusy ? (
                                        <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
                                      ) : (
                                        <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                                      )}
                                      <span>Activate</span>
                                    </button>
                                  )}
                                </div>
                                {rowStatus && (
                                  <span
                                    role={rowStatus.type === 'error' ? 'alert' : 'status'}
                                    className={`text-[10px] font-medium truncate max-w-[180px] ${
                                      rowStatus.type === 'sent'
                                        ? 'text-pine-ink'
                                        : 'text-rose-accent'
                                    }`}
                                  >
                                    {rowStatus.message}
                                  </span>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </>
              )}

              {/* INDIVIDUAL PLAYER CARD — Query / Reject / Clear Flag */}
              {selectedBoardPlayer && (() => {
                const isBusy = busyId === selectedBoardPlayer.id || returningFlaggedBoard;
                const isSelf = isSelfRow(selectedBoardPlayer);
                const isBoardRejected = selectedBoardPlayer.boardStatus === 'rejected';
                const isBoardAlreadyApproved =
                  !isBoardRejected && isPlayerBoardApproved(selectedBoardPlayer);
                const reviewSummary = summarizeBoardReview(
                  selectedBoardPlayer.guesses,
                  isBoardAlreadyApproved,
                );
                const selectedGuess = selectedBoardPlayer.guesses[selectedTribunalSquareIdx];
                const selectedHasText = Boolean(selectedGuess && selectedGuess.text.trim().length > 0);
                const selectedSquareStatus = selectedGuess
                  ? getGuessReviewStatus(selectedGuess, isBoardAlreadyApproved)
                  : 'pending';
                const isSelectedSqBusy = squareReviewBusyIdx === selectedTribunalSquareIdx;
                return (
                  <div className="space-y-4">
                    <div className="flex items-center gap-3">
                      <PlayerAvatar
                        name={selectedBoardPlayer.name}
                        photoUrl={selectedBoardPlayer.photoUrl}
                        size="md"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold text-ink truncate">
                            {selectedBoardPlayer.name}
                            {isSelf && <span className="font-normal text-gold-bright"> (You)</span>}
                          </p>
                          {isBoardRejected ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-rose-bg border border-rose-line text-[10px] font-semibold text-rose-accent whitespace-nowrap">
                              <Ban className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                              <span>Rejected · Amending squares clears stamp</span>
                            </span>
                          ) : reviewSummary.rejected > 0 ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-rose-bg border border-rose-line text-[10px] font-semibold text-rose-accent whitespace-nowrap">
                              <AlertTriangle className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                              <span>
                                {reviewSummary.rejected} {reviewSummary.rejected === 1 ? 'square needs edit' : 'squares need edit'}
                              </span>
                            </span>
                          ) : (selectedBoardPlayer.factCheckFlags?.length ?? 0) > 0 ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-bg border border-amber-400/75 text-[10px] font-semibold text-amber-ink whitespace-nowrap">
                              <AlertTriangle className="w-2.5 h-2.5 shrink-0 text-amber-400" aria-hidden="true" />
                              <span>
                                Live · Flagged ({selectedBoardPlayer.factCheckFlags?.length})
                              </span>
                            </span>
                          ) : isBoardAlreadyApproved ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-gold-soft border border-gold/55 text-[10px] font-semibold text-gold-bright whitespace-nowrap">
                              <Check className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                              <span>Approved</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-bg border border-amber-line text-[10px] font-semibold text-amber-ink whitespace-nowrap">
                              <Clock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                              <span>Submitted · Awaiting review</span>
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-ink-subtle font-tabular mt-0.5">
                          {reviewSummary.progressLabel}
                        </p>
                      </div>
                    </div>

                    <ul className="rounded-2xl bg-canvas/75 border border-line divide-y divide-line overflow-hidden">
                      {selectedBoardPlayer.guesses.map((guess, idx) => {
                        const flag = selectedBoardPlayer.factCheckFlags?.find(
                          (f) => f.squareId === guess.id,
                        );
                        const isSelected = selectedTribunalSquareIdx === idx;
                        const hasText = guess.text.trim().length > 0;
                        const sqReviewStatus = getGuessReviewStatus(guess, isBoardAlreadyApproved);
                        return (
                          <li key={guess.id}>
                            <button
                              type="button"
                              disabled={!hasText}
                                onClick={() => {
                                  setSelectedTribunalSquareIdx(idx);
                                  if (rejectingSquareIdx !== null && rejectingSquareIdx !== idx) {
                                    setRejectingSquareIdx(null);
                                    setSquareRejectNote('');
                                  }
                                  if (queryingSquareIdx !== null && queryingSquareIdx !== idx) {
                                    setQueryingSquareIdx(null);
                                    setSquareQueryNote('');
                                  }
                                }}
                                className={`w-full px-3.5 py-3 flex items-start gap-2.5 text-left transition-colors ${
                                  isSelected && hasText
                                    ? 'bg-gold-soft/35 ring-1 ring-inset ring-gold/60'
                                    : hasText
                                      ? 'hover:bg-surface-muted/50'
                                      : ''
                                }`}
                              >
                                <span className="font-mono text-xs font-semibold text-gold-bright font-tabular shrink-0 mt-0.5">
                                  {String(idx + 1).padStart(2, '0')}
                                </span>
                                <div className="min-w-0 flex-1 space-y-1.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className={`text-sm leading-snug break-words flex-1 min-w-0 ${hasText ? 'text-ink' : 'text-ink-subtle italic'}`}>
                                      {hasText ? guess.text : 'Blank square'}
                                    </p>
                                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                                      {getGuessStatus(guess) === 'confirmed' && (
                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-gold-soft border border-gold/65 text-[10px] font-semibold text-gold-bright whitespace-nowrap">
                                          <Sparkles className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                          <span>Achieved</span>
                                        </span>
                                      )}
                                      {sqReviewStatus === 'approved' && (
                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-pine-soft/85 border border-pine-line text-[10px] font-semibold text-pine-ink whitespace-nowrap">
                                          <Check className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                          <span>Approved</span>
                                        </span>
                                      )}
                                      {sqReviewStatus === 'queried' && (
                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-bg border border-amber-line text-[10px] font-semibold text-amber-ink whitespace-nowrap">
                                          <MessageSquare className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                          <span>Queried · Awaiting reply</span>
                                        </span>
                                      )}
                                      {sqReviewStatus === 'rejected' && (
                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-rose-bg border border-rose-line text-[10px] font-semibold text-rose-accent whitespace-nowrap">
                                          <Ban className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                          <span>Needs Edit</span>
                                        </span>
                                      )}
                                      {sqReviewStatus === 'tribunal' && (
                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-bg border border-amber-line text-[10px] font-semibold text-amber-ink whitespace-nowrap">
                                          <span>Flagged (legacy)</span>
                                        </span>
                                      )}
                                      {flag && (
                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-bg border border-amber-400/75 text-[10px] font-semibold text-amber-ink whitespace-nowrap">
                                          <AlertTriangle className="w-2.5 h-2.5 shrink-0 text-amber-400" aria-hidden="true" />
                                          <span>AI Flag</span>
                                        </span>
                                      )}
                                      {sqReviewStatus === 'pending' && hasText && !flag && (
                                        <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-surface-muted border border-line text-[10px] font-medium text-ink-subtle whitespace-nowrap">
                                          Pending
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  {sqReviewStatus === 'queried' && guess.reviewNote && (
                                    <p className="text-[11px] text-amber-ink leading-snug break-words">
                                      Admin query: {guess.reviewNote}
                                    </p>
                                  )}
                                  {sqReviewStatus === 'rejected' && guess.reviewNote && (
                                    <p className="text-[11px] text-rose-accent leading-snug break-words">
                                      Note: {guess.reviewNote}
                                    </p>
                                  )}
                                  {guess.playerReply && (
                                    <p className="text-[11px] text-pine-ink bg-pine-soft/45 border border-pine-line/70 rounded-lg px-2 py-1 leading-snug break-words">
                                      Player reply: {guess.playerReply}
                                    </p>
                                  )}
                                  {flag && (
                                    <p className="text-[11px] text-amber-ink flex items-start gap-1 leading-snug">
                                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                                      <span>{flag.reason}</span>
                                    </p>
                                  )}
                                  {isSelected && hasText && (
                                    <p className="text-[10px] font-semibold uppercase tracking-wide text-gold-bright">
                                      Selected
                                    </p>
                                  )}
                                </div>
                              </button>
                            </li>
                          );
                        })}
                      </ul>

                      <p className="text-xs text-ink-subtle">
                        Tap any square to amend its decision anytime — Approve, Query Player, or Reject.
                      </p>

                      {/* Per-Square Action Bar — Always Editable for Admin / Co-admin */}
                      {selectedHasText && (
                        <div className="rounded-2xl bg-surface-muted/65 border border-line-strong p-3 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-ink font-tabular">
                              Square {String(selectedTribunalSquareIdx + 1).padStart(2, '0')} selected
                            </p>
                            <span className="text-[11px] font-medium text-ink-subtle capitalize">
                              Current: {selectedSquareStatus === 'tribunal' ? 'Flagged' : selectedSquareStatus}
                            </span>
                          </div>
                          {selectedGuess && getGuessStatus(selectedGuess) === 'confirmed' && (
                            <button
                              type="button"
                              disabled={
                                isBusy ||
                                claimBusyKey === `${selectedBoardPlayer.id}:${selectedTribunalSquareIdx}`
                              }
                              onClick={() =>
                                void handleReturnSquare(
                                  selectedBoardPlayer,
                                  selectedTribunalSquareIdx,
                                  undefined,
                                  { skipBanter: true },
                                )
                              }
                              className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-gold-soft/80 border border-gold/60 text-gold-bright text-xs font-semibold hover:bg-gold hover:text-gold-ink disabled:opacity-55 transition-colors inline-flex items-center justify-center gap-1.5"
                            >
                              {claimBusyKey ===
                              `${selectedBoardPlayer.id}:${selectedTribunalSquareIdx}` ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                              ) : (
                                <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              )}
                              <span>Undo Achieved (Mark Unhit)</span>
                            </button>
                          )}

                          {(() => {
                            const selectedAiFlag = selectedGuess
                              ? selectedBoardPlayer.factCheckFlags?.find(
                                  (f) => f.squareId === selectedGuess.id,
                                )
                              : undefined;
                            return (
                              <>
                                {selectedAiFlag && (
                                  <button
                                    type="button"
                                    disabled={isBusy || isSelectedSqBusy}
                                    onClick={() =>
                                      void handleClearSquareAiFlag(
                                        selectedBoardPlayer,
                                        selectedTribunalSquareIdx,
                                        selectedAiFlag.squareId,
                                      )
                                    }
                                    className="w-full min-h-[36px] px-3 py-1.5 rounded-xl bg-amber-bg border border-amber-400/75 text-amber-ink text-xs font-semibold hover:bg-amber-bg/75 disabled:opacity-55 transition-colors inline-flex items-center justify-center gap-1.5"
                                  >
                                    {isSelectedSqBusy ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                                    ) : (
                                      <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    )}
                                    <span>Clear AI Flag</span>
                                  </button>
                                )}
                                <div className="grid grid-cols-3 gap-2">
                                  <button
                                    type="button"
                                    disabled={
                                      isBusy ||
                                      isSelectedSqBusy ||
                                      (selectedSquareStatus === 'approved' && !selectedAiFlag)
                                    }
                                    onClick={() =>
                                      void handleApproveReviewSquare(
                                        selectedBoardPlayer,
                                        selectedTribunalSquareIdx,
                                      )
                                    }
                                    className="min-h-[40px] px-2.5 py-2 rounded-xl bg-pine-soft/90 border border-pine-line text-pine-ink text-xs font-semibold hover:bg-pine-soft disabled:opacity-50 transition-colors inline-flex items-center justify-center gap-1.5"
                                  >
                                    {isSelectedSqBusy ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                                    ) : (
                                      <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    )}
                                    <span>
                                      {selectedSquareStatus === 'queried' ||
                                      selectedSquareStatus === 'rejected' ||
                                      Boolean(selectedAiFlag)
                                        ? 'Clear Flag'
                                        : 'OK / Clear'}
                                    </span>
                                  </button>
                            <button
                              type="button"
                              disabled={isBusy || isSelectedSqBusy || isSelf}
                              onClick={() => {
                                setRejectingSquareIdx(null);
                                setSquareRejectNote('');
                                setQueryingSquareIdx(
                                  queryingSquareIdx === selectedTribunalSquareIdx
                                    ? null
                                    : selectedTribunalSquareIdx,
                                );
                                setSquareQueryNote(
                                  selectedSquareStatus === 'queried'
                                    ? selectedGuess?.reviewNote ?? ''
                                    : '',
                                );
                              }}
                              className="min-h-[40px] px-2.5 py-2 rounded-xl bg-amber-bg border border-amber-line text-amber-ink text-xs font-semibold hover:bg-amber-bg/80 disabled:opacity-50 transition-colors inline-flex items-center justify-center gap-1.5"
                            >
                              <MessageSquare className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>Query Player</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy || isSelectedSqBusy}
                              onClick={() => {
                                setQueryingSquareIdx(null);
                                setSquareQueryNote('');
                                setRejectingSquareIdx(
                                  rejectingSquareIdx === selectedTribunalSquareIdx
                                    ? null
                                    : selectedTribunalSquareIdx,
                                );
                                setSquareRejectNote(
                                  selectedSquareStatus === 'rejected'
                                    ? selectedGuess?.reviewNote ?? ''
                                    : '',
                                );
                              }}
                              className="min-h-[40px] px-2.5 py-2 rounded-xl bg-rose-bg border border-rose-line text-rose-accent text-xs font-semibold hover:bg-rose-bg/80 disabled:opacity-50 transition-colors inline-flex items-center justify-center gap-1.5"
                            >
                              <Ban className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>Reject</span>
                            </button>
                          </div>
                              </>
                            );
                          })()}

                          {selectedSquareStatus !== 'rejected' && (
                            <button
                              type="button"
                              disabled={isBusy || isSelectedSqBusy}
                              onClick={() =>
                                void handleRejectReviewSquare(
                                  selectedBoardPlayer,
                                  selectedTribunalSquareIdx,
                                  'Unlocked by Admin for edit',
                                )
                              }
                              className="w-full min-h-[36px] px-3 py-1.5 rounded-xl bg-canvas border border-line-strong text-ink-muted hover:text-gold-bright hover:border-gold/60 disabled:opacity-50 transition-colors inline-flex items-center justify-center gap-1.5 text-xs font-semibold"
                            >
                              <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>Unlock Square for Edit</span>
                            </button>
                          )}

                          {queryingSquareIdx === selectedTribunalSquareIdx && (
                            <div className="pt-2 border-t border-line space-y-2">
                              <p className="text-[11px] font-medium text-amber-ink">
                                Send a direct clarification request to {selectedBoardPlayer.name} (no group vote).
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                {QUICK_QUERY_REASONS.map((preset) => (
                                  <button
                                    key={preset}
                                    type="button"
                                    onClick={() => setSquareQueryNote(preset)}
                                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                                      squareQueryNote === preset
                                        ? 'bg-amber-bg border-amber-line text-amber-ink'
                                        : 'bg-canvas border-line text-ink-muted hover:text-ink'
                                    }`}
                                  >
                                    {preset}
                                  </button>
                                ))}
                              </div>
                              <input
                                type="text"
                                maxLength={LIMITS.CAPTAIN_NOTE_MAX}
                                value={squareQueryNote}
                                onChange={(e) => setSquareQueryNote(e.target.value)}
                                placeholder="Ask for clarification on this square..."
                                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-canvas border border-line-strong text-xs text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold"
                              />
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setQueryingSquareIdx(null);
                                    setSquareQueryNote('');
                                  }}
                                  className="px-3 py-1.5 rounded-lg text-xs text-ink-muted hover:text-ink"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={isSelectedSqBusy || !squareQueryNote.trim()}
                                  onClick={() =>
                                    void handleQueryReviewSquare(
                                      selectedBoardPlayer,
                                      selectedTribunalSquareIdx,
                                      squareQueryNote,
                                    )
                                  }
                                  className="px-3 py-1.5 rounded-lg bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-55 inline-flex items-center gap-1"
                                >
                                  {isSelectedSqBusy && (
                                    <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
                                  )}
                                  <span>Send Query</span>
                                </button>
                              </div>
                            </div>
                          )}

                          {rejectingSquareIdx === selectedTribunalSquareIdx && (
                            <div className="pt-2 border-t border-line space-y-2">
                              <div className="flex flex-wrap gap-1.5">
                                {QUICK_REJECT_REASONS.map((preset) => (
                                  <button
                                    key={preset}
                                    type="button"
                                    onClick={() => setSquareRejectNote(preset)}
                                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                                      squareRejectNote === preset
                                        ? 'bg-rose-bg border-rose-line text-rose-accent'
                                        : 'bg-canvas border-line text-ink-muted hover:text-ink'
                                    }`}
                                  >
                                    {preset}
                                  </button>
                                ))}
                              </div>
                              <input
                                type="text"
                                maxLength={LIMITS.CAPTAIN_NOTE_MAX}
                                value={squareRejectNote}
                                onChange={(e) => setSquareRejectNote(e.target.value)}
                                placeholder="Optional short note for this square..."
                                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-canvas border border-line-strong text-xs text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold"
                              />
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRejectingSquareIdx(null);
                                    setSquareRejectNote('');
                                  }}
                                  className="px-3 py-1.5 rounded-lg text-xs text-ink-muted hover:text-ink"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={isSelectedSqBusy}
                                  onClick={() =>
                                    void handleRejectReviewSquare(
                                      selectedBoardPlayer,
                                      selectedTribunalSquareIdx,
                                      squareRejectNote,
                                    )
                                  }
                                  className="px-3 py-1.5 rounded-lg bg-rose-accent text-canvas text-xs font-semibold hover:opacity-90 disabled:opacity-55 inline-flex items-center gap-1"
                                >
                                  {isSelectedSqBusy && (
                                    <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
                                  )}
                                  <span>Mark Square Rejected</span>
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                    {/* Board-level completion actions */}
                    <div className="space-y-2 pt-1">
                      {isBoardAlreadyApproved ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleUnconfirmBoard(selectedBoardPlayer)}
                          className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-bg border border-amber-line text-amber-ink text-sm font-semibold hover:bg-amber-bg/80 disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2"
                        >
                          {isBusy ? (
                            <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                          ) : (
                            <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
                          )}
                          <span>Unconfirm Approval</span>
                        </button>
                      ) : (
                        <>
                          {reviewSummary.rejected > 0 && !isBoardRejected && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handleFinishReviewReturnFlagged(selectedBoardPlayer)
                              }
                              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-bg border border-rose-line text-rose-accent text-sm font-semibold hover:bg-rose-accent hover:text-canvas disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2"
                            >
                              {returningFlaggedBoard ? (
                                <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                              ) : (
                                <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
                              )}
                              <span>
                                Finish Review &amp; Return Flagged{' '}
                                {reviewSummary.rejected === 1 ? 'Square' : 'Squares'} (
                                {reviewSummary.rejected})
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleApproveBoard(selectedBoardPlayer)}
                            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2"
                          >
                            {busyId === selectedBoardPlayer.id ? (
                              <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                            ) : (
                              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                            )}
                            <span>Approve All {squareCount}</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* EXTRA REVIEW DETAILS (Claims, Replacements, Escalated Ties, Approved & Draft Boards) */}
              {!selectedBoardPlayer && showAllBoardsDetail && canReviewBoards && (
                <div className="space-y-6">
                  {/* Pending Submitted Boards */}
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <h3 className="text-sm font-semibold text-ink font-tabular">
                        Submitted · Awaiting review ({pendingSubmittedBoards.length})
                      </h3>
                      {pendingSubmittedBoards.length > 0 && (
                        <button
                          type="button"
                          disabled={bulkBusy}
                          onClick={() =>
                            setBulkConfirmState({
                              kind: 'boards',
                              count: pendingSubmittedBoards.length,
                            })
                          }
                          className="min-h-[34px] px-3 py-1 rounded-lg bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap font-tabular"
                        >
                          <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Approve All ({pendingSubmittedBoards.length})</span>
                        </button>
                      )}
                    </div>
                    {pendingSubmittedBoards.length === 0 ? (
                      <p className="text-sm text-ink-subtle py-2">
                        No submitted bingo cards waiting for review right now.
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {pendingSubmittedBoards.map((player) => {
                          const writtenCount = countWritten(player.guesses);
                          const flagCount = player.factCheckFlags?.length ?? 0;
                          const boardSummary = summarizeBoardReview(player.guesses, false);
                          const hasStartedReview =
                            boardSummary.approved > 0 ||
                            boardSummary.queried > 0 ||
                            boardSummary.rejected > 0 ||
                            boardSummary.tribunal > 0;
                          return (
                            <li key={player.id}>
                              <button
                                type="button"
                                onClick={() => {
                                  setActionError(null);
                                  setActionNote(null);
                                  setSelectedTribunalSquareIdx(0);
                                  setRejectingSquareIdx(null);
                                  setSquareRejectNote('');
                                  setQueryingSquareIdx(null);
                                  setSquareQueryNote('');
                                  setSelectedBoardId(player.id);
                                }}
                                className="w-full px-3.5 py-3 rounded-2xl bg-surface-muted/55 border border-amber-line/60 hover:border-gold/70 hover:bg-surface-muted/90 transition-colors flex items-center gap-3 text-left"
                              >
                                <PlayerAvatar
                                  name={player.name}
                                  photoUrl={player.photoUrl}
                                  size="sm"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <p className="text-sm font-semibold text-ink truncate">
                                      {player.name}
                                    </p>
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-bg border border-amber-line text-[10px] font-semibold text-amber-ink leading-none">
                                      <Clock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                      <span>Submitted · Awaiting review</span>
                                    </span>
                                    {flagCount > 0 && (
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-bg border border-amber-line text-[10px] font-semibold text-amber-ink leading-none">
                                        <AlertTriangle className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                        <span>{flagCount} flagged</span>
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs text-ink-subtle font-tabular mt-0.5">
                                    {hasStartedReview
                                      ? boardSummary.progressLabel
                                      : `${writtenCount}/${squareCount} squares · Tap to review`}
                                  </p>
                                </div>
                                <ChevronRight className="w-4 h-4 text-ink-subtle shrink-0" aria-hidden="true" />
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>

                  {/* Approved Boards (tap to inspect or unconfirm approval) */}
                  {approvedBoardsList.length > 0 && (
                    <div className="pt-5 border-t border-line space-y-2.5">
                      <h3 className="text-sm font-semibold text-ink font-tabular">
                        Approved Boards ({approvedBoardsList.length})
                      </h3>
                      <ul className="space-y-2">
                        {approvedBoardsList.map((player) => {
                          const isBusy = busyId === player.id;
                          return (
                            <li
                              key={player.id}
                              className="rounded-2xl bg-canvas/60 border border-line px-3.5 py-2.5 flex items-center justify-between gap-2.5"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setActionError(null);
                                  setActionNote(null);
                                  setSelectedBoardId(player.id);
                                }}
                                className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                              >
                                <PlayerAvatar
                                  name={player.name}
                                  photoUrl={player.photoUrl}
                                  size="sm"
                                />
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <p className="text-sm font-semibold text-ink truncate">
                                      {player.name}
                                    </p>
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-gold-soft border border-gold/55 text-[10px] font-semibold text-gold-bright leading-none">
                                      <Check className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                      <span>Approved</span>
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-ink-subtle font-tabular mt-0.5">
                                    Tap to inspect full card
                                  </p>
                                </div>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleUnconfirmBoard(player)}
                                className="min-h-[34px] px-2.5 py-1 rounded-lg bg-surface-muted border border-amber-line text-amber-ink text-[11px] font-semibold hover:bg-amber-bg disabled:opacity-55 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                              >
                                {isBusy ? (
                                  <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
                                ) : (
                                  <RotateCcw className="w-3 h-3 shrink-0" aria-hidden="true" />
                                )}
                                <span>Unconfirm</span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}

                  {/* Not Submitted Yet — exact 4-stage progress */}
                  {unsubmittedBoardsList.length > 0 && (
                    <div className="pt-5 border-t border-line space-y-2.5">
                      <h3 className="text-sm font-semibold text-ink font-tabular">
                        Not Submitted Yet ({unsubmittedBoardsList.length})
                      </h3>
                      <ul className="rounded-2xl bg-canvas/50 border border-line divide-y divide-line/80 overflow-hidden">
                        {unsubmittedBoardsList.map((player) => {
                          const stageInfo = getPlayerBoardStage(player, squareCount);
                          return (
                            <li
                              key={player.id}
                              className="px-3.5 py-2.5 flex items-center justify-between gap-2.5"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <PlayerAvatar
                                  name={player.name}
                                  photoUrl={player.photoUrl}
                                  size="xs"
                                />
                                <span className="text-sm font-medium text-ink truncate">
                                  {player.name}
                                </span>
                              </div>
                              {stageInfo.stage === 'ready_to_submit' ? (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-pine-soft/80 border border-pine-line text-[10px] font-semibold text-pine-ink whitespace-nowrap shrink-0 font-tabular">
                                  {stageInfo.label}
                                </span>
                              ) : stageInfo.stage === 'rejected' ? (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-rose-bg border border-rose-line text-[10px] font-semibold text-rose-accent whitespace-nowrap shrink-0">
                                  {stageInfo.label}
                                </span>
                              ) : stageInfo.stage === 'draft' ? (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-surface-muted border border-line-strong text-[10px] font-medium text-ink-muted whitespace-nowrap shrink-0 font-tabular">
                                  {stageInfo.label}
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-surface-muted/60 border border-line text-[10px] font-medium text-ink-subtle whitespace-nowrap shrink-0">
                                  {stageInfo.label}
                                </span>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}

                  {/* Pending Bingo Claims */}
                  {pendingClaims.length > 0 && (
                    <div className="pt-5 border-t border-line space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-ink font-tabular flex items-center gap-2">
                          <Sparkles className="w-4 h-4 text-gold shrink-0" aria-hidden="true" />
                          <span>Pending Bingo Claims ({pendingClaims.length})</span>
                        </h3>
                        {pendingClaims.length >= 2 && (
                          <button
                            type="button"
                            disabled={bulkBusy}
                            onClick={() =>
                              setBulkConfirmState({
                                kind: 'claims',
                                count: pendingClaims.length,
                              })
                            }
                            className="min-h-[32px] px-2.5 py-1 rounded-lg bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-60 inline-flex items-center gap-1 font-tabular"
                          >
                            <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>Approve All ({pendingClaims.length})</span>
                          </button>
                        )}
                      </div>
                      <ul className="space-y-2.5">
                        {pendingClaims.map((claim: PendingBingoClaim) => {
                          const claimKey = `${claim.player.id}:${claim.squareIndex}`;
                          const reviewKey = `claim:${claimKey}`;
                          const isExpanded = expandedReviewKey === reviewKey;
                          const isBusy = claimBusyKey === claimKey;
                          const isReturning = returningClaimKey === claimKey;
                          const claimedDate = formatIsoTimestampDate(claim.guess.claimedAt);
                          return (
                            <li
                              key={claimKey}
                              className={`rounded-2xl bg-amber-bg/75 border overflow-hidden ${
                                isExpanded ? 'border-gold/75' : 'border-amber-line/85'
                              }`}
                            >
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                onClick={() => {
                                  setExpandedReviewKey((prev) =>
                                    prev === reviewKey ? null : reviewKey,
                                  );
                                  if (returningClaimKey === claimKey) {
                                    setReturningClaimKey(null);
                                    setReturnReason('');
                                  }
                                }}
                                className="w-full px-3.5 py-3 flex items-center gap-3 text-left"
                              >
                                <PlayerAvatar
                                  name={claim.player.name}
                                  photoUrl={claim.player.photoUrl}
                                  size="sm"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <p className="text-sm font-semibold text-ink truncate">
                                      {claim.player.name}
                                    </p>
                                    <span className="text-[11px] font-tabular text-amber-ink/90 whitespace-nowrap shrink-0">
                                      Sq {String(claim.squareIndex + 1).padStart(2, '0')}
                                      {claimedDate ? ` · ${claimedDate}` : ''}
                                    </span>
                                  </div>
                                  <p className={`mt-0.5 text-xs text-ink/90 break-words ${isExpanded ? 'font-medium' : 'truncate'}`}>
                                    {claim.guess.text}
                                  </p>
                                </div>
                                <ChevronDown
                                  className={`w-4 h-4 text-amber-ink/80 shrink-0 transition-transform ${
                                    isExpanded ? 'rotate-180 text-gold-bright' : ''
                                  }`}
                                  aria-hidden="true"
                                />
                              </button>
                              {isExpanded && (
                                <div className="px-3.5 pb-3.5 pt-2 border-t border-amber-line/45 space-y-2.5">
                                  {claim.guess.proofNote && (
                                    <p className="rounded-lg bg-canvas/75 border border-line px-2.5 py-1.5 text-xs text-ink-muted">
                                      <span className="font-medium text-ink-subtle">Proof: </span>
                                      <NoteText text={claim.guess.proofNote} />
                                    </p>
                                  )}
                                  {isReturning ? (
                                    <form
                                      onSubmit={(e) => {
                                        e.preventDefault();
                                        void handleReturnSquare(
                                          claim.player,
                                          claim.squareIndex,
                                          returnReason,
                                        );
                                      }}
                                      className="space-y-2"
                                    >
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {QUICK_REJECT_REASONS.map((preset) => (
                                          <button
                                            key={preset}
                                            type="button"
                                            onClick={() => setReturnReason(preset)}
                                            className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
                                              returnReason.trim() === preset
                                                ? 'bg-rose-bg border-rose-accent text-rose-accent'
                                                : 'bg-canvas border-line-strong text-ink-muted hover:text-ink'
                                            }`}
                                          >
                                            {preset}
                                          </button>
                                        ))}
                                      </div>
                                      <input
                                        type="text"
                                        autoFocus
                                        maxLength={LIMITS.CAPTAIN_NOTE_MAX}
                                        value={returnReason}
                                        onChange={(e) =>
                                          setReturnReason(
                                            e.target.value.slice(0, LIMITS.CAPTAIN_NOTE_MAX),
                                          )
                                        }
                                        placeholder="Optional short reason note..."
                                        className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-canvas border border-line-strong text-xs text-ink focus:outline-none focus:border-gold"
                                      />
                                      <div className="flex justify-end gap-2">
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => {
                                            setReturningClaimKey(null);
                                            setReturnReason('');
                                          }}
                                          className="min-h-[34px] px-3 py-1 rounded-lg text-xs text-ink-muted hover:text-ink"
                                        >
                                          Cancel
                                        </button>
                                        <button
                                          type="submit"
                                          disabled={isBusy}
                                          className="min-h-[34px] px-3.5 py-1 rounded-lg bg-rose-bg border border-rose-line text-rose-accent text-xs font-semibold hover:bg-rose-accent hover:text-canvas disabled:opacity-60"
                                        >
                                          Confirm Reject
                                        </button>
                                      </div>
                                    </form>
                                  ) : (
                                    <div className="flex flex-wrap items-center gap-2">
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={(e) =>
                                          void handleConfirmSquare(
                                            claim.player,
                                            claim.squareIndex,
                                            e.currentTarget,
                                          )
                                        }
                                        className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
                                      >
                                        {isBusy ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                        ) : (
                                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                        )}
                                        <span>Approve</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => {
                                          setReturningClaimKey(claimKey);
                                          setReturnReason('');
                                        }}
                                        className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl bg-surface-muted border border-rose-line/70 text-rose-accent text-xs font-semibold hover:bg-rose-bg disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
                                      >
                                        <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>Reject</span>
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}

                  {/* Pending Square Replacements */}
                  {pendingReplacements.length > 0 && (
                    <div className="pt-5 border-t border-line space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-ink font-tabular flex items-center gap-2">
                          <RotateCcw className="w-4 h-4 text-amber-ink shrink-0" aria-hidden="true" />
                          <span>Pending Replacements ({pendingReplacements.length})</span>
                        </h3>
                        {pendingReplacements.length >= 2 && (
                          <button
                            type="button"
                            disabled={bulkBusy}
                            onClick={() =>
                              setBulkConfirmState({
                                kind: 'replacements',
                                count: pendingReplacements.length,
                              })
                            }
                            className="min-h-[32px] px-2.5 py-1 rounded-lg bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-60 inline-flex items-center gap-1 font-tabular"
                          >
                            <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>Approve All ({pendingReplacements.length})</span>
                          </button>
                        )}
                      </div>
                      <ul className="space-y-2.5">
                        {pendingReplacements.map((item: PendingSquareReplacement) => {
                          const itemKey = `${item.player.id}:${item.squareIndex}`;
                          const reviewKey = `replacement:${itemKey}`;
                          const isExpanded = expandedReviewKey === reviewKey;
                          const isBusy =
                            replacementBusyKey === itemKey || claimBusyKey === itemKey;
                          const isReturning = returningReplacementKey === itemKey;
                          return (
                            <li
                              key={itemKey}
                              className={`rounded-2xl bg-amber-bg/75 border overflow-hidden ${
                                isExpanded ? 'border-gold/75' : 'border-amber-line/90'
                              }`}
                            >
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                onClick={() => {
                                  setExpandedReviewKey((prev) =>
                                    prev === reviewKey ? null : reviewKey,
                                  );
                                  if (returningReplacementKey === itemKey) {
                                    setReturningReplacementKey(null);
                                    setReplacementReason('');
                                  }
                                }}
                                className="w-full px-3.5 py-3 flex items-center gap-3 text-left"
                              >
                                <PlayerAvatar
                                  name={item.player.name}
                                  photoUrl={item.player.photoUrl}
                                  size="sm"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <p className="text-sm font-semibold text-ink truncate">
                                      {item.player.name}
                                    </p>
                                    <span className="text-[11px] font-tabular text-amber-ink/90 whitespace-nowrap shrink-0">
                                      Sq {String(item.squareIndex + 1).padStart(2, '0')} · Replace
                                    </span>
                                  </div>
                                  <p className={`mt-0.5 text-xs text-ink/90 break-words ${isExpanded ? 'font-medium' : 'truncate'}`}>
                                    {item.guess.text}
                                  </p>
                                </div>
                                <ChevronDown
                                  className={`w-4 h-4 text-amber-ink/80 shrink-0 transition-transform ${
                                    isExpanded ? 'rotate-180 text-gold-bright' : ''
                                  }`}
                                  aria-hidden="true"
                                />
                              </button>
                              {isExpanded && (
                                <div className="px-3.5 pb-3.5 pt-2 border-t border-amber-line/45 space-y-2.5">
                                  {isReturning ? (
                                    <form
                                      onSubmit={(e) => {
                                        e.preventDefault();
                                        void handleRejectReplacement(
                                          item.player,
                                          item.squareIndex,
                                          replacementReason,
                                        );
                                      }}
                                      className="space-y-2"
                                    >
                                      <input
                                        type="text"
                                        autoFocus
                                        maxLength={LIMITS.CAPTAIN_NOTE_MAX}
                                        value={replacementReason}
                                        onChange={(e) =>
                                          setReplacementReason(
                                            e.target.value.slice(0, LIMITS.CAPTAIN_NOTE_MAX),
                                          )
                                        }
                                        placeholder="Optional short reason note..."
                                        className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-canvas border border-line-strong text-xs text-ink focus:outline-none focus:border-gold"
                                      />
                                      <div className="flex justify-end gap-2">
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => {
                                            setReturningReplacementKey(null);
                                            setReplacementReason('');
                                          }}
                                          className="min-h-[34px] px-3 py-1 rounded-lg text-xs text-ink-muted hover:text-ink"
                                        >
                                          Cancel
                                        </button>
                                        <button
                                          type="submit"
                                          disabled={isBusy}
                                          className="min-h-[34px] px-3.5 py-1 rounded-lg bg-rose-bg border border-rose-line text-rose-accent text-xs font-semibold hover:bg-rose-accent hover:text-canvas disabled:opacity-60"
                                        >
                                          Confirm Reject
                                        </button>
                                      </div>
                                    </form>
                                  ) : (
                                    <div className="flex flex-wrap items-center gap-2">
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() =>
                                          void handleApproveReplacement(item.player, item.squareIndex)
                                        }
                                        className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
                                      >
                                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>Approve</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => {
                                          setReturningReplacementKey(itemKey);
                                          setReplacementReason('');
                                        }}
                                        className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl bg-surface-muted border border-rose-line/70 text-rose-accent text-xs font-semibold hover:bg-rose-bg disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
                                      >
                                        <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>Reject</span>
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}

                </div>
              )}

              {/* GROUP SETTINGS VIEW (switched via top segmented toggle) */}
              {!selectedBoardPlayer && showGroupSettings && (
                <div className="space-y-6">
                  {/* A3 Printout Export */}
                  <div className="rounded-2xl bg-canvas/75 border border-gold/40 p-4 space-y-3">
                    <div className="flex items-start gap-3">
                      <div className="w-9 h-9 rounded-xl bg-gold-soft border border-gold/50 flex items-center justify-center text-gold-bright shrink-0">
                        <Printer className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-ink">A3 Printout</h3>
                        <p className="text-xs text-ink-subtle mt-0.5 leading-snug">
                          Open a clean print preview formatted for A3 paper (12mm margins) with all approved players&apos; boards, room code, and dates.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={approvedPlayers.length === 0}
                        onClick={() => (onOpenA3Print ? onOpenA3Print() : onStartExportA3())}
                        className="flex-1 min-h-[42px] px-4 py-2 rounded-xl bg-gold text-gold-ink text-xs sm:text-sm font-semibold hover:bg-gold-hover disabled:opacity-45 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
                      >
                        <Printer className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>A3 Printout</span>
                      </button>
                      <button
                        type="button"
                        disabled={approvedPlayers.length === 0}
                        onClick={onStartExportA3}
                        className="min-h-[42px] px-3.5 py-2 rounded-xl bg-surface-muted border border-line-strong text-xs font-semibold text-ink hover:border-gold/60 disabled:opacity-45 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        <span>Export PDF</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyInvite}
                        className="min-h-[42px] px-3.5 py-2 rounded-xl bg-surface-muted border border-line-strong text-xs font-semibold text-ink hover:border-gold/60 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        {copiedInvite ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-pine-ink shrink-0" aria-hidden="true" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 text-gold-bright shrink-0" aria-hidden="true" />
                            <span>Copy Invite</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Game Dates (Live-Saving Anytime) */}
                  <div className="pt-4 border-t border-line space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-subtle flex items-center gap-1.5">
                        <CalendarClock className="w-3.5 h-3.5 text-gold shrink-0" aria-hidden="true" />
                        <span>Game Dates</span>
                      </h3>
                      {dateSaveStatus && (
                        <span
                          role={dateSaveStatus.state === 'error' ? 'alert' : 'status'}
                          className={`text-[11px] font-medium font-tabular inline-flex items-center gap-1 ${
                            dateSaveStatus.state === 'saved'
                              ? 'text-pine-ink'
                              : dateSaveStatus.state === 'error'
                                ? 'text-rose-accent'
                                : 'text-ink-subtle'
                          }`}
                        >
                          {dateSaveStatus.state === 'saving' && (
                            <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
                          )}
                          {dateSaveStatus.state === 'saved' && (
                            <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                          )}
                          <span>{dateSaveStatus.label}</span>
                        </span>
                      )}
                    </div>

                    {!canAdjustDates ? (
                      <p className="text-xs text-ink-subtle rounded-xl bg-canvas/55 border border-line px-3.5 py-2.5">
                        Editing game dates is not delegated to you by the Group Admin.
                      </p>
                    ) : (
                      <form onSubmit={(e) => void handleSaveDates(e)} className="space-y-3.5">
                        <div>
                          <label
                            htmlFor="captain-start-at"
                            className="block text-sm font-medium text-ink mb-1.5"
                          >
                            Start Date &amp; Time <span className="text-ink-subtle font-normal">(optional)</span>
                          </label>
                          <input
                            id="captain-start-at"
                            type="datetime-local"
                            disabled={isGameFinalised}
                            value={startAtDraft}
                            onChange={(e) => {
                              const next = e.target.value;
                              setStartAtDraft(next);
                              if (!next || LIMITS.FINISH_AT_PATTERN.test(next)) {
                                void persistSingleDateChange('startAt', next);
                              }
                            }}
                            onBlur={(e) => void persistSingleDateChange('startAt', e.target.value)}
                            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-canvas border border-line-strong text-sm font-tabular text-ink focus:outline-none focus:border-gold disabled:opacity-50"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="captain-submission-deadline"
                            className="block text-sm font-medium text-ink mb-1.5"
                          >
                            Submission Deadline <span className="text-ink-subtle font-normal">(optional)</span>
                          </label>
                          <input
                            id="captain-submission-deadline"
                            type="datetime-local"
                            disabled={isGameFinalised}
                            value={deadlineAtDraft}
                            onChange={(e) => {
                              const next = e.target.value;
                              setDeadlineAtDraft(next);
                              if (!next || LIMITS.FINISH_AT_PATTERN.test(next)) {
                                void persistSingleDateChange('submissionDeadlineAt', next);
                              }
                            }}
                            onBlur={(e) =>
                              void persistSingleDateChange('submissionDeadlineAt', e.target.value)
                            }
                            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-canvas border border-line-strong text-sm font-tabular text-ink focus:outline-none focus:border-gold disabled:opacity-50"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="captain-finish-at"
                            className="block text-sm font-medium text-ink mb-1.5"
                          >
                            End Date &amp; Time
                          </label>
                          <input
                            id="captain-finish-at"
                            type="datetime-local"
                            disabled={isGameFinalised}
                            value={finishAtDraft}
                            onChange={(e) => {
                              const next = e.target.value;
                              setFinishAtDraft(next);
                              if (LIMITS.FINISH_AT_PATTERN.test(next)) {
                                void persistSingleDateChange('finishAt', next);
                              }
                            }}
                            onBlur={(e) => void persistSingleDateChange('finishAt', e.target.value)}
                            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-canvas border border-line-strong text-sm font-tabular text-ink focus:outline-none focus:border-gold disabled:opacity-50"
                          />
                        </div>
                        <p className="text-[11px] text-ink-subtle">
                          Changes save automatically to Firestore when you pick a date or time.
                        </p>
                      </form>
                    )}
                  </div>

                  {/* Card Count (Editable Anytime with Confirmation) */}
                  <div className="pt-5 border-t border-line space-y-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
                          Card Count (Squares per Player)
                        </h3>
                        <p className="text-[11px] text-ink-subtle mt-0.5 leading-snug">
                          Adjust anytime (default 6). Existing cards stay intact when expanding; reducing or changing locked cards asks for confirmation.
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-gold-bright font-tabular whitespace-nowrap shrink-0">
                        {squareCount} squares
                      </span>
                    </div>
                    <div className="grid grid-cols-8 gap-1.5">
                      {Array.from(
                        { length: LIMITS.SQUARE_COUNT_MAX - LIMITS.SQUARE_COUNT_MIN + 1 },
                        (_, i) => LIMITS.SQUARE_COUNT_MIN + i,
                      ).map((count) => {
                        const selected = boardSizeDraft === count;
                        return (
                          <button
                            key={count}
                            type="button"
                            disabled={savingBoardSize}
                            onClick={() => handleSelectBoardSize(count)}
                            className={`min-h-[38px] rounded-xl border text-xs font-semibold font-tabular transition-colors disabled:opacity-45 ${
                              selected
                                ? 'bg-gold text-gold-ink border-gold'
                                : 'bg-canvas border-line-strong text-ink-muted hover:text-ink hover:border-gold/50'
                            }`}
                          >
                            {count}
                          </button>
                        );
                      })}
                    </div>
                    {confirmTrimOpen && boardSizeDraft !== squareCount && (
                      <div
                        role="alert"
                        className="rounded-xl bg-amber-bg border border-amber-line p-3 space-y-2.5 text-xs text-amber-ink"
                      >
                        <p className="leading-snug">
                          {boardSizeDraft < squareCount && affectedTrimPlayers.length > 0
                            ? `Reducing from ${squareCount} to ${boardSizeDraft} will trim squares past #${boardSizeDraft} for ${affectedTrimPlayers.length} ${affectedTrimPlayers.length === 1 ? 'player' : 'players'}.`
                            : `Change card count from ${squareCount} to ${boardSizeDraft} squares?`}
                          {lockedBoardCount > 0
                            ? ` ${lockedBoardCount} ${lockedBoardCount === 1 ? 'player already has a' : 'players already have'} submitted or locked ${lockedBoardCount === 1 ? 'card' : 'cards'} — existing predictions up to #${Math.min(squareCount, boardSizeDraft)} will be preserved.`
                            : room.locked
                              ? ' Predictions are currently locked; updating this applies to every board in the group.'
                              : ''}
                        </p>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            disabled={savingBoardSize}
                            onClick={() => {
                              setConfirmTrimOpen(false);
                              setBoardSizeDraft(squareCount);
                            }}
                            className="min-h-[34px] px-3 py-1 rounded-lg bg-surface-muted text-ink font-medium disabled:opacity-50"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={savingBoardSize}
                            onClick={() => void applyBoardSizeChange(boardSizeDraft)}
                            className={`min-h-[34px] px-3.5 py-1 rounded-lg font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 ${
                              boardSizeDraft < squareCount && affectedTrimPlayers.length > 0
                                ? 'bg-rose-accent text-canvas'
                                : 'bg-gold text-gold-ink'
                            }`}
                          >
                            {savingBoardSize && (
                              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                            )}
                            <span>Confirm ({boardSizeDraft})</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Manual-only email policy note */}
                  <div className="pt-5 border-t border-line">
                    <div className="flex items-start gap-2.5 rounded-2xl bg-canvas/60 border border-line px-3.5 py-3">
                      <Mail className="w-4 h-4 text-gold shrink-0 mt-0.5" aria-hidden="true" />
                      <p className="text-xs text-ink-subtle leading-relaxed">
                        Automated reminder and follow-up emails are turned off. Use{' '}
                        <span className="font-medium text-ink-muted">Copy Link</span> or{' '}
                        <span className="font-medium text-ink-muted">Resend Link</span> next to
                        any player above for manual recovery—available to both Admins and Co-admins
                        even if the primary Admin is locked out.
                      </p>
                    </div>
                  </div>
                  {void BellRing}

                  {/* Crown Winner */}
                  <div className="pt-5 border-t border-line space-y-2.5">
                    {isGameFinalised ? (
                      <div className="rounded-xl bg-gold-soft/55 border border-gold/65 px-3.5 py-2.5 flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-gold-bright">
                        <Trophy className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>All bingos confirmed in — official {seasonYear} Champion crowned.</span>
                      </div>
                    ) : confirmFinaliseOpen ? (
                      <div
                        role="alert"
                        className="rounded-xl bg-amber-bg/95 border border-amber-line p-3.5 space-y-2.5 text-xs sm:text-sm text-amber-ink"
                      >
                        <p className="leading-snug flex items-start gap-2">
                          <Trophy className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                          <span>
                            Confirm all bingos are in and crown the {seasonYear} Champion?
                          </span>
                        </p>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            disabled={finalisingGame}
                            onClick={() => setConfirmFinaliseOpen(false)}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-surface-muted border border-line-strong text-ink text-xs font-medium"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={finalisingGame}
                            onClick={() => void handleConfirmFinaliseGame()}
                            className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-gold text-gold-ink text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            {finalisingGame && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                            <span>Crown Winner</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <button
                          type="button"
                          disabled={!finishPassed || approvedPlayers.length === 0}
                          onClick={() => setConfirmFinaliseOpen(true)}
                          className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-gold text-gold-ink text-xs sm:text-sm font-semibold hover:bg-gold-hover disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2"
                        >
                          <Trophy className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>Crown {seasonYear} Winner</span>
                        </button>
                        {!finishPassed && (
                          <p className="text-[11px] text-ink-subtle font-tabular">
                            Enabled once finish ({formattedFinishAt}) has passed.
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Compact Room Controls */}
                  <div className="pt-5 border-t border-line space-y-4">
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                          {room.locked ? (
                            <Lock className="w-4 h-4 text-rose-accent shrink-0" aria-hidden="true" />
                          ) : (
                            <LockOpen className="w-4 h-4 text-gold shrink-0" aria-hidden="true" />
                          )}
                          <span>Lock Predictions</span>
                        </div>
                        <p className="text-xs text-ink-subtle mt-0.5 leading-snug">
                          {room.locked
                            ? 'Prediction text is frozen for all players.'
                            : 'Players can edit draft predictions.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={room.locked}
                        aria-label="Lock predictions"
                        disabled={togglingLock}
                        onClick={handleToggleLock}
                        className={`relative mt-0.5 inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors disabled:opacity-60 ${
                          room.locked
                            ? 'bg-rose-accent border-rose-accent'
                            : 'bg-surface-muted border-line-strong'
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 rounded-full bg-canvas shadow-xs transition-transform ${
                            room.locked ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    {!wallReveal.allBoardsApproved && (
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="text-ink-subtle font-tabular">
                          {wallReveal.revealedEarly
                            ? `Wall unlocked early (${wallReveal.approvedCount}/${wallReveal.totalApprovedPlayers} approved)`
                            : `Wall sealed (${wallReveal.approvedCount}/${wallReveal.totalApprovedPlayers} approved)`}
                        </span>
                        <button
                          type="button"
                          disabled={togglingRevealEarly}
                          onClick={() => void handleToggleRevealEarly()}
                          className="font-semibold text-gold-bright hover:underline underline-offset-2 whitespace-nowrap disabled:opacity-50"
                        >
                          {wallReveal.revealedEarly ? 'Seal Wall' : 'Reveal Wall Early'}
                        </button>
                      </div>
                    )}

                  </div>

                  {/* Role Delegation (Admin / Co-admin) */}
                  <div className="pt-5 border-t border-line space-y-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-subtle flex items-center gap-1.5">
                      <UserCheck className="w-3.5 h-3.5 text-gold shrink-0" aria-hidden="true" />
                      <span>Role Delegation</span>
                    </h3>
                    <div className="flex items-start gap-2.5">
                      <p className="text-sm text-ink-muted leading-relaxed">
                      {activeVicePlayer
                        ? `${activeVicePlayer.name} currently holds delegated Co-admin access.`
                        : 'Delegate specific Admin duties to any approved player. You can reclaim control anytime.'}
                    </p>
                  </div>

                  {isOriginalCaptain && (
                    <div className="rounded-2xl bg-canvas/70 border border-line p-3.5 space-y-2.5">
                      <p className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
                        Co-admin Powers
                      </p>
                      {(
                        [
                          {
                            key: 'approveMembers' as const,
                            label: 'Approve new members & recover links',
                            desc: 'Let in pending joiners and copy or resend personal links',
                          },
                          {
                            key: 'reviewBoards' as const,
                            label: 'Query & reject squares or cards',
                            desc: 'Send direct clarification queries or reject with a reason',
                          },
                          {
                            key: 'adjustDates' as const,
                            label: 'Adjust group dates & times',
                            desc: 'Update start dates, deadlines, and group settings',
                          },
                        ] as const
                      ).map((item) => (
                        <label
                          key={item.key}
                          className="flex items-start gap-2.5 cursor-pointer select-none"
                        >
                          <input
                            type="checkbox"
                            checked={coAdminPowersDraft[item.key]}
                            onChange={(e) =>
                              setCoAdminPowersDraft((prev) => ({
                                ...prev,
                                [item.key]: e.target.checked,
                              }))
                            }
                            className="mt-0.5 h-4 w-4 rounded border-line-strong accent-gold shrink-0"
                          />
                          <div className="min-w-0">
                            <span className="text-xs sm:text-sm font-medium text-ink block leading-snug">
                              {item.label}
                            </span>
                            <span className="text-[11px] text-ink-subtle block leading-snug">
                              {item.desc}
                            </span>
                          </div>
                        </label>
                      ))}
                      {activeVicePlayer && (
                        <button
                          type="button"
                          disabled={savingPowers}
                          onClick={() => void handleSaveCoAdminPowers()}
                          className="w-full min-h-[38px] px-3.5 py-1.5 rounded-xl bg-surface-muted border border-line-strong text-xs font-semibold text-ink hover:border-gold/60 disabled:opacity-55 inline-flex items-center justify-center gap-1.5 mt-1"
                        >
                          {savingPowers && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                          )}
                          <span>Save Co-admin Powers</span>
                        </button>
                      )}
                    </div>
                  )}

                  {activeVicePlayer && isOriginalCaptain && (
                    <div className="space-y-2">
                      <button
                        type="button"
                        disabled={savingDelegation}
                        onClick={() => void handleReclaimCaptain()}
                        className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-gold/15 border border-gold/60 text-gold-bright text-sm font-semibold hover:bg-gold hover:text-gold-ink disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2"
                      >
                        {savingDelegation ? (
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                        ) : (
                          <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                        )}
                        <span>Reclaim Admin Control</span>
                      </button>
                      <button
                        type="button"
                        disabled={notifyingVice}
                        onClick={() => void handleNotifyViceAgain()}
                        className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-surface-muted border border-line-strong text-ink text-sm font-semibold hover:border-gold/60 disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2"
                      >
                        {notifyingVice ? (
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                        ) : (
                          <Mail className="w-4 h-4 shrink-0" aria-hidden="true" />
                        )}
                        <span>Notify Co-admin</span>
                      </button>
                    </div>
                  )}

                  {isOriginalCaptain && (
                    <div className="space-y-2.5 pt-2">
                      <label
                        htmlFor="vice-captain-select"
                        className="block text-sm font-medium text-ink"
                      >
                        Assign Co-admin
                      </label>
                      <select
                        id="vice-captain-select"
                        disabled={savingDelegation || viceCandidates.length === 0}
                        value={selectedViceId}
                        onChange={(e) => setSelectedViceId(e.target.value)}
                        className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-canvas border border-line-strong text-sm text-ink focus:outline-none focus:border-gold disabled:opacity-50"
                      >
                        <option value="">
                          {viceCandidates.length === 0
                            ? 'Approve another player first...'
                            : 'Choose an approved player...'}
                        </option>
                        {viceCandidates.map((candidate) => (
                          <option key={candidate.id} value={candidate.id}>
                            {candidate.name}
                            {room.delegatedToVice && room.viceCaptainId === candidate.id
                              ? ' (Current Co-admin)'
                              : ''}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={
                          savingDelegation ||
                          !selectedViceId ||
                          (room.delegatedToVice && room.viceCaptainId === selectedViceId)
                        }
                        onClick={() => void handleDelegateVice()}
                        className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover disabled:opacity-45 transition-colors inline-flex items-center justify-center gap-2"
                      >
                        {savingDelegation && (
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                        )}
                        <span>Delegate Co-admin</span>
                      </button>
                      {selectedViceCandidate && (
                        <p className="text-xs text-ink-subtle leading-snug">
                          {isValidEmail(selectedViceCandidate.email)
                            ? `We'll send ${selectedViceCandidate.name} an email once you delegate.`
                            : `No email saved for ${selectedViceCandidate.name} — give them a nudge in Banter or WhatsApp!`}
                        </p>
                      )}
                    </div>
                  )}

                  {!isOriginalCaptain && activeVicePlayer && (
                    <p className="text-xs text-ink-subtle leading-relaxed">
                      You have active Co-admin access. The original Group Admin can adjust your
                      powers or reclaim control at any time.
                    </p>
                  )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer when unlocked */}
        {unlocked && (
          <div className="px-5 sm:px-6 py-3.5 border-t border-line bg-canvas/70 flex items-center justify-between gap-4 shrink-0">
            <button
              type="button"
              onClick={onLockPanel}
              className="text-xs sm:text-sm font-medium text-ink-muted hover:text-ink transition-colors whitespace-nowrap"
            >
              Lock Panel
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-surface-muted border border-line-strong text-ink text-xs sm:text-sm font-medium hover:border-gold/50 transition-colors whitespace-nowrap"
            >
              Done
            </button>
          </div>
        )}
      </div>

      <RejectBoardModal
        open={rejectTarget !== null}
        room={room}
        player={rejectTarget}
        onClose={() => setRejectTarget(null)}
        onRejected={(rejectedPlayer) => {
          setSelectedBoardId(null);
          setActionNote(
            room.locked
              ? `Rejected ${rejectedPlayer.name}'s board. Turn off Lock Predictions so they can edit.`
              : `Rejected ${rejectedPlayer.name}'s board and sent it back for edits.`,
          );
        }}
      />

      {bulkConfirmState &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-approve-title"
            className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center p-0 sm:p-4 print:hidden"
          >
            <button
              type="button"
              aria-label="Cancel bulk approve"
              disabled={bulkBusy}
              onClick={() => setBulkConfirmState(null)}
              className="absolute inset-0 bg-black/75 backdrop-blur-xs"
            />
            <div className="relative w-full sm:max-w-sm bg-surface border border-line-strong rounded-t-3xl sm:rounded-2xl overflow-hidden animate-sheet-up">
              <div className="px-5 pt-4 pb-3 border-b border-line flex items-center justify-between gap-3">
                <h2
                  id="bulk-approve-title"
                  className="text-lg font-bold text-ink flex items-center gap-2"
                >
                  <Check className="w-5 h-5 text-gold shrink-0" aria-hidden="true" />
                  <span>Approve All ({bulkConfirmState.count})?</span>
                </h2>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => setBulkConfirmState(null)}
                  aria-label="Close"
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-surface-muted disabled:opacity-45"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <div className="px-5 py-4 text-sm text-ink-muted leading-relaxed">
                Approve all {bulkConfirmState.count} pending items in one tap? You can still
                amend individual squares anytime in Admin.
              </div>
              <div className="px-5 py-3.5 border-t border-line bg-canvas/70 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => setBulkConfirmState(null)}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-surface-muted border border-line-strong text-ink text-xs sm:text-sm font-medium hover:border-gold/50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleConfirmBulkApprove()}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-gold text-gold-ink text-xs sm:text-sm font-semibold hover:bg-gold-hover disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  {bulkBusy ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                      <span>Approving...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Approve All ({bulkConfirmState.count})</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {removeTarget &&
        typeof document !== 'undefined' &&
        (() => {
          const target = removeTarget;
          const writtenCount = countWritten(target.guesses);
          const confirmedClaims = countCrossedOff(target.guesses);
          const pendingClaimsCount = target.guesses.filter(
            (g) => getGuessStatus(g) === 'pending' || getGuessStatus(g) === 'replacement_pending',
          ).length;
          const totalClaims = confirmedClaims + pendingClaimsCount;
          const isTargetCoAdmin = isActiveViceCaptain(room, target.id);
          const isBoardLive = Boolean(target.boardLocked);
          const hasSameNameSibling =
            (duplicateNameCounts.get(target.name.trim().toLowerCase()) ?? 0) > 1;
          const handleConfirmRemove = async () => {
            setRemovingPlayer(true);
            setRemoveError(null);
            try {
              await removePlayer(room.code, target.id, {
                clearViceCaptain: isTargetCoAdmin,
              });
              onPlayerRemoved?.(target.id);
              if (selectedBoardId === target.id) setSelectedBoardId(null);
              if (selectedViceId === target.id) setSelectedViceId('');
              if (resendLinkStatus?.playerId === target.id) setResendLinkStatus(null);
              setRemoveTarget(null);
              onRefreshAdminSummary?.();
              onCelebrate(`Removed ${target.name} from ${room.name}.`);
            } catch (err) {
              setRemoveError(formatFirestoreUserMessage(err));
            } finally {
              setRemovingPlayer(false);
            }
          };
          return createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="remove-member-title"
              className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center p-0 sm:p-4 print:hidden"
            >
              <button
                type="button"
                aria-label="Cancel remove member"
                disabled={removingPlayer}
                onClick={() => {
                  setRemoveTarget(null);
                  setRemoveError(null);
                }}
                className="absolute inset-0 bg-black/75 backdrop-blur-xs"
              />
              <div className="relative w-full sm:max-w-sm bg-surface border border-line-strong rounded-t-3xl sm:rounded-2xl overflow-hidden animate-sheet-up">
                <div className="px-5 pt-4 pb-3 border-b border-line flex items-start justify-between gap-3">
                  <h2
                    id="remove-member-title"
                    className="text-base sm:text-lg font-bold text-ink leading-snug flex items-start gap-2 min-w-0"
                  >
                    <Trash2 className="w-5 h-5 text-rose-accent shrink-0 mt-0.5" aria-hidden="true" />
                    <span className="break-words">
                      Remove {target.name} ({writtenCount}/{squareCount} written) from {room.name}?
                    </span>
                  </h2>
                  <button
                    type="button"
                    disabled={removingPlayer}
                    onClick={() => {
                      setRemoveTarget(null);
                      setRemoveError(null);
                    }}
                    aria-label="Close"
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-surface-muted disabled:opacity-45 shrink-0"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="px-5 py-4 space-y-3">
                  <div className="flex items-center gap-2.5 rounded-xl bg-canvas/75 border border-line px-3 py-2.5">
                    <PlayerAvatar name={target.name} photoUrl={target.photoUrl} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-sm font-semibold text-ink truncate">{target.name}</p>
                        {isTargetCoAdmin && (
                          <span className="text-[10px] font-semibold text-pine-ink whitespace-nowrap">
                            Co-admin
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-ink-subtle font-tabular mt-0.5">
                        {writtenCount === 0 && totalClaims === 0
                          ? `0/${squareCount} written · Not started`
                          : `${writtenCount}/${squareCount} written · ${isBoardLive ? 'Live' : 'Draft'}${
                              totalClaims > 0
                                ? ` · ${totalClaims} ${totalClaims === 1 ? 'claim' : 'claims'}`
                                : ''
                            }`}
                      </p>
                    </div>
                  </div>

                  <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                    This permanently deletes this specific profile and its board from{' '}
                    <span className="font-semibold text-ink">{room.name}</span>.
                    {hasSameNameSibling
                      ? ` Your other ${target.name} profile will not be affected.`
                      : ''}
                    {isTargetCoAdmin ? ' Their Co-admin access will also be cleared.' : ''}
                  </p>

                  {removeError && (
                    <p
                      role="alert"
                      className="text-xs text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3 py-2"
                    >
                      {removeError}
                    </p>
                  )}
                </div>

                <div className="px-5 py-3.5 border-t border-line bg-canvas/70 flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    disabled={removingPlayer}
                    onClick={() => {
                      setRemoveTarget(null);
                      setRemoveError(null);
                    }}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-surface-muted border border-line-strong text-ink text-xs sm:text-sm font-medium hover:border-gold/50 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={removingPlayer}
                    onClick={() => void handleConfirmRemove()}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-rose-accent text-canvas text-xs sm:text-sm font-semibold hover:opacity-90 disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    {removingPlayer ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                        <span>Deleting...</span>
                      </>
                    ) : (
                      <>
                        <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>Delete Member</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          );
        })()}
    </div>
  );
}
