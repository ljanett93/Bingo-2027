import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Ban,
  CalendarClock,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Gavel,
  Loader2,
  Lock,
  LockOpen,
  Mail,
  Pencil,
  Printer,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  UserCheck,
  X,
} from 'lucide-react';
import { LIMITS, type Dispute, type Player, type PlayerStatus, type Room } from '../types/bingo';
import {
  approveSquareReplacement,
  bulkApprovePendingPlayers,
  bulkApprovePendingReplacements,
  bulkConfirmBingoClaims,
  confirmBingoSquare,
  createDispute,
  delegateToViceCaptain,
  finaliseRoomGame,
  forceSquareReplacement,
  queueAndSendViceCaptainEmail,
  reclaimCaptainControl,
  rejectPlayerBoard,
  rejectSquareReplacement,
  removePlayer,
  resolveEscalatedDispute,
  restoreCoordinatorPlayer,
  returnSquareToOpen,
  setPlayerBoardLocked,
  setPlayerStatus,
  setRoomLocked,
  setRoomRevealBoardsEarly,
  syncCaptainPendingAlertToOutbox,
  updatePlayerProfile,
  updateRoomFinishAt,
  updateRoomSquareCount,
} from '../lib/bingoService';
import { formatFirestoreUserMessage } from '../lib/firebase';
import {
  buildInviteUrl,
  collectPendingBingoClaims,
  collectPendingSquareReplacements,
  copyToClipboard,
  countCrossedOff,
  countPendingSquares,
  countWritten,
  fireFullCardConfetti,
  fireSquareConfetti,
  formatCrossedDate,
  formatFinishAt,
  formatIsoTimestampDate,
  getDisputeKindLabel,
  getDisputeOutcomeLabel,
  getGuessStatus,
  getPlayerBoardStatus,
  getRoomWallRevealState,
  hasFinishAtPassed,
  isActiveViceCaptain,
  isCoordinatorPlayer,
  isValidEmail,
  normalizeFinishAt,
  normalizeSeasonYear,
  normalizeSquareCount,
  playStampChime,
  resolveOriginalCaptainId,
  sortPlayersByNewest,
  sortPlayersForLeaderboard,
  tallyDisputeVotes,
  type PendingBingoClaim,
  type PendingSquareReplacement,
} from '../lib/utils';
import { NoteText } from './NoteText';
import { PlayerAvatar } from './PlayerAvatar';
import { RejectBoardModal } from './RejectBoardModal';
import { RejectedBoardStamp } from './RejectedBoardStamp';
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
  onOpenPlayerBoard: (playerId: string) => void;
  onOpenTribunalDispute?: (disputeId: string) => void;
  onStartExportA3: () => void;
  onCelebrate: (message: string) => void;
  suspendEscape?: boolean;
  onClose: () => void;
  onUnlock: () => void;
  onLockPanel: () => void;
}

const QUICK_REJECT_REASONS = [
  'Not specific enough',
  'Already happened in 2026',
] as const;

type BulkConfirmKind = 'claims' | 'replacements' | 'boards';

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
  onOpenPlayerBoard,
  onOpenTribunalDispute,
  onStartExportA3,
  onCelebrate,
  suspendEscape = false,
  onClose,
  onUnlock,
  onLockPanel,
}: CoordinatorDrawerProps) {
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [claimBusyKey, setClaimBusyKey] = useState<string | null>(null);
  const [returningClaimKey, setReturningClaimKey] = useState<string | null>(null);
  const [returnReason, setReturnReason] = useState('');
  const [expandedReviewKey, setExpandedReviewKey] = useState<string | null>(null);
  const [expandedSquaresId, setExpandedSquaresId] = useState<string | null>(null);
  const [rejectingBoardId, setRejectingBoardId] = useState<string | null>(null);
  const [boardRejectReason, setBoardRejectReason] = useState('');
  const [bulkConfirmState, setBulkConfirmState] = useState<{
    kind: BulkConfirmKind;
    count: number;
  } | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [togglingLock, setTogglingLock] = useState(false);
  const [togglingRevealEarly, setTogglingRevealEarly] = useState(false);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNote, setActionNote] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const squareCount = normalizeSquareCount(room.squareCount);
  const [boardSizeDraft, setBoardSizeDraft] = useState<number>(squareCount);
  const [savingBoardSize, setSavingBoardSize] = useState(false);
  const [confirmTrimOpen, setConfirmTrimOpen] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<Player | null>(null);

  const normalizedFinishAt = normalizeFinishAt(room.finishAt);
  const [finishAtDraft, setFinishAtDraft] = useState<string>(normalizedFinishAt);
  const [savingFinishAt, setSavingFinishAt] = useState(false);
  const [confirmFinaliseOpen, setConfirmFinaliseOpen] = useState(false);
  const [finalisingGame, setFinalisingGame] = useState(false);
  const [selectedViceId, setSelectedViceId] = useState<string>('');
  const [savingDelegation, setSavingDelegation] = useState(false);
  const [notifyingVice, setNotifyingVice] = useState(false);
  const [captainEmailDraft, setCaptainEmailDraft] = useState('');
  const [savingCaptainEmail, setSavingCaptainEmail] = useState(false);
  const [escalatedBusyId, setEscalatedBusyId] = useState<string | null>(null);
  const [replacementBusyKey, setReplacementBusyKey] = useState<string | null>(null);
  const [returningReplacementKey, setReturningReplacementKey] = useState<string | null>(null);
  const [replacementReason, setReplacementReason] = useState('');
  const [confirmForceReplaceKey, setConfirmForceReplaceKey] = useState<string | null>(null);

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
  const finishPassed = hasFinishAtPassed(room.finishAt);
  const seasonYear = normalizeSeasonYear(room.seasonYear);
  const formattedFinishAt = formatFinishAt(room.finishAt, seasonYear);
  const isGameFinalised = Boolean(room.gameFinalised);
  const hasLockedPlayerBoard = useMemo(
    () =>
      allKnownPlayers.some(
        (p) => p.boardStatus === 'locked' || p.boardLocked === true,
      ),
    [allKnownPlayers],
  );
  const boardSizeLocked = room.locked || hasLockedPlayerBoard;
  const wallReveal = useMemo(
    () => getRoomWallRevealState(room, approvedPlayers),
    [room, approvedPlayers],
  );
  const affectedTrimPlayers = useMemo(() => {
    if (boardSizeDraft >= squareCount) return [];
    return allKnownPlayers.filter((p) =>
      p.guesses.slice(boardSizeDraft).some((g) => g.text.trim().length > 0 || getGuessStatus(g) !== 'open'),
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

  const sortedPending = useMemo(
    () => sortPlayersByNewest(pendingPlayers),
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
  const pendingClaims = useMemo(
    () => collectPendingBingoClaims([...approvedPlayers, ...pendingPlayers]),
    [approvedPlayers, pendingPlayers],
  );
  const pendingReplacements = useMemo(
    () => collectPendingSquareReplacements([...approvedPlayers, ...pendingPlayers]),
    [approvedPlayers, pendingPlayers],
  );
  const escalatedDisputes = useMemo(
    () => disputes.filter((d) => d.status === 'awaiting_captain'),
    [disputes],
  );
  const activeLeaderPlayer = activeVicePlayer ?? originalCaptainPlayer;
  const activeLeaderMissingEmail =
    Boolean(activeLeaderPlayer) && !isValidEmail(activeLeaderPlayer?.email ?? '');
  const selectedViceCandidate = useMemo(
    () => viceCandidates.find((p) => p.id === selectedViceId) ?? null,
    [viceCandidates, selectedViceId],
  );
  const totalPendingAttentionCount =
    pendingPlayers.length +
    pendingClaims.length +
    pendingReplacements.length +
    escalatedDisputes.length;

  useEffect(() => {
    if (!open || !unlocked || totalPendingAttentionCount === 0) return;
    void syncCaptainPendingAlertToOutbox(room, allKnownPlayers, disputes);
  }, [open, unlocked, totalPendingAttentionCount, room, allKnownPlayers, disputes]);

  useEffect(() => {
    if (!open) {
      setPinInput('');
      setPinError(null);
      setActionError(null);
      setActionNote(null);
      setConfirmRemoveId(null);
      setEditingId(null);
      setReturningClaimKey(null);
      setReturnReason('');
      setReturningReplacementKey(null);
      setReplacementReason('');
      setExpandedReviewKey(null);
      setExpandedSquaresId(null);
      setRejectingBoardId(null);
      setBoardRejectReason('');
      setBulkConfirmState(null);
      setBulkBusy(false);
      setConfirmForceReplaceKey(null);
      setConfirmTrimOpen(false);
      setRejectTarget(null);
      setBoardSizeDraft(squareCount);
      setFinishAtDraft(normalizedFinishAt);
      setConfirmFinaliseOpen(false);
      setSelectedViceId(room.delegatedToVice && room.viceCaptainId ? room.viceCaptainId : '');
    }
  }, [open, squareCount, normalizedFinishAt, room.delegatedToVice, room.viceCaptainId]);

  useEffect(() => {
    setBoardSizeDraft(squareCount);
    setConfirmTrimOpen(false);
  }, [squareCount, boardSizeLocked]);

  useEffect(() => {
    setFinishAtDraft(normalizedFinishAt);
  }, [normalizedFinishAt]);

  useEffect(() => {
    if (!open || suspendEscape || rejectTarget !== null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (bulkConfirmState !== null) {
          if (!bulkBusy) setBulkConfirmState(null);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, suspendEscape, rejectTarget, bulkConfirmState, bulkBusy, onClose]);

  if (!open) return null;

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
    setConfirmRemoveId(null);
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
      if (rejectingBoardId === player.id) {
        setRejectingBoardId(null);
        setBoardRejectReason('');
      }
      if (expandedReviewKey === `board:${player.id}`) {
        setExpandedReviewKey(null);
      }
      if (nextStatus === 'approved') {
        setActionNote(`Approved ${player.name}.`);
      } else if (nextStatus === 'rejected') {
        setActionNote(`Sent ${player.name}'s request back.`);
      }
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectPendingBoardInline = async (player: Player, reasonNote: string) => {
    if (isSelfRow(player)) return;
    const cleanReason = reasonNote.trim();
    setBusyId(player.id);
    setActionError(null);
    setActionNote(null);
    try {
      if (player.boardLocked) {
        await rejectPlayerBoard(
          room.code,
          player.id,
          cleanReason || 'Please review your predictions and resubmit.',
          player.name,
        );
        setActionNote(
          room.locked
            ? `Rejected ${player.name}'s board. Turn off Lock Predictions so they can edit.`
            : `Rejected ${player.name}'s board and sent it back for edits.`,
        );
      } else {
        await setPlayerStatus(room.code, player.id, 'rejected', {
          playerName: player.name,
          reasonNote: cleanReason || undefined,
        });
        setActionNote(`Sent ${player.name}'s request back.`);
      }
      setRejectingBoardId(null);
      setBoardRejectReason('');
      setExpandedReviewKey(null);
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const startEditing = (player: Player) => {
    setActionError(null);
    setConfirmRemoveId(null);
    setEditingId(player.id);
    setEditName(player.name);
    setEditEmail(player.email);
  };

  const handleSaveEdit = async (e: FormEvent, player: Player) => {
    e.preventDefault();
    setActionError(null);
    const trimmedName = editName.trim();
    const trimmedEmail = editEmail.trim();
    if (!trimmedName) {
      setActionError('Name cannot be empty.');
      return;
    }
    if (trimmedEmail && !isValidEmail(trimmedEmail)) {
      setActionError('Enter a valid email address, or leave it blank.');
      return;
    }
    setBusyId(player.id);
    try {
      await updatePlayerProfile(room.code, player.id, {
        name: trimmedName,
        email: trimmedEmail,
        photoUrl: player.photoUrl,
      });
      setEditingId(null);
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (player: Player) => {
    if (isCoordinatorPlayer(player)) return;
    setBusyId(player.id);
    setActionError(null);
    try {
      await removePlayer(room.code, player.id);
      setConfirmRemoveId(null);
      if (editingId === player.id) setEditingId(null);
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setBusyId(null);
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
      setActionNote(
        nextCount < squareCount
          ? `Board size updated to ${nextCount} squares per board.`
          : `Board size updated to ${nextCount} squares — players can now fill in the extra ${
              nextCount - squareCount === 1 ? 'square' : 'squares'
            }.`,
      );
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setSavingBoardSize(false);
    }
  };

  const handleSelectBoardSize = (nextCount: number) => {
    if (boardSizeLocked || savingBoardSize || nextCount === squareCount) return;
    setActionError(null);
    setActionNote(null);
    if (nextCount < squareCount) {
      const hasTextPastNext = allKnownPlayers.some((p) =>
        p.guesses
          .slice(nextCount)
          .some((g) => g.text.trim().length > 0 || getGuessStatus(g) !== 'open'),
      );
      if (hasTextPastNext) {
        setBoardSizeDraft(nextCount);
        setConfirmTrimOpen(true);
        return;
      }
    }
    setBoardSizeDraft(nextCount);
    setConfirmTrimOpen(false);
    void applyBoardSizeChange(nextCount);
  };

  const handleSaveBoardSizeClick = () => {
    if (boardSizeLocked || savingBoardSize || boardSizeDraft === squareCount) return;
    if (boardSizeDraft < squareCount && affectedTrimPlayers.length > 0) {
      setConfirmTrimOpen(true);
      return;
    }
    void applyBoardSizeChange(boardSizeDraft);
  };

  const handleUnlockBoard = async (player: Player) => {
    setBusyId(player.id);
    setActionError(null);
    setActionNote(null);
    setConfirmRemoveId(null);
    try {
      await setPlayerBoardLocked(room.code, player.id, false);
      setActionNote(
        room.locked
          ? `Unlocked ${player.name}'s board. Turn off Lock Predictions below so they can edit.`
          : `Unlocked ${player.name}'s board — they can now edit their predictions again.`,
      );
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyInvite = async () => {
    const ok = await copyToClipboard(buildInviteUrl(room.code));
    if (ok) {
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 2200);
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
  ) => {
    const key = `${player.id}:${squareIndex}`;
    setClaimBusyKey(key);
    setActionError(null);
    setActionNote(null);
    try {
      await returnSquareToOpen(room.code, player, squareIndex, reason);
      if (returningClaimKey === key) {
        setReturningClaimKey(null);
        setReturnReason('');
      }
      setActionNote(`Sent square ${String(squareIndex + 1).padStart(2, '0')} back to open for ${player.name}.`);
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setClaimBusyKey(null);
    }
  };

  const handleReferToTribunal = async (
    player: Player,
    squareIndex: number,
    guessText: string,
    kind: 'bingo_claim' | 'card_challenge' = 'bingo_claim',
    reasonText?: string,
  ) => {
    const key = `${player.id}:${squareIndex}`;
    setClaimBusyKey(key);
    setActionError(null);
    setActionNote(null);
    try {
      const actor =
        allKnownPlayers.find((p) => p.id === currentPlayerId) ??
        (activeVicePlayer && isActiveViceCaptain(room, currentPlayerId)
          ? activeVicePlayer
          : originalCaptainPlayer);
      const squareId = player.guesses[squareIndex]?.id ?? `sq-${squareIndex + 1}`;
      const disputeId = await createDispute(room.code, {
        source: 'captain_referral',
        kind,
        raisedByPlayerId: actor?.id ?? null,
        raisedByName: actor?.name || 'Group Captain',
        raisedByAvatar: actor?.photoUrl ?? null,
        targetPlayerId: player.id,
        targetPlayerName: player.name,
        squareIndex,
        squareId,
        predictionText: guessText.trim(),
        reason:
          reasonText ??
          (kind === 'card_challenge'
            ? 'Referred by Group Captain for a group Tribunal vote.'
            : 'Referred by Group Captain for a group Tribunal vote.'),
      });
      setExpandedReviewKey(null);
      setActionNote(
        `Sent ${player.name}'s ${kind === 'card_challenge' ? 'prediction' : 'claim'} to the Disputes Tribunal for a group vote.`,
      );
      if (onOpenTribunalDispute) {
        onOpenTribunalDispute(disputeId);
        onClose();
      }
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setClaimBusyKey(null);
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
      } else {
        const count = await bulkApprovePendingPlayers(room.code, sortedPending);
        if (count > 0) {
          setActionNote(`Approved all ${count} pending board requests.`);
        }
      }
      setExpandedReviewKey(null);
      setReturningClaimKey(null);
      setReturningReplacementKey(null);
      setRejectingBoardId(null);
      setBulkConfirmState(null);
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
      setBulkConfirmState(null);
    } finally {
      setBulkBusy(false);
    }
  };

  const handleResolveEscalated = async (dispute: Dispute, decision: 'keep' | 'remove') => {
    setEscalatedBusyId(dispute.id);
    setActionError(null);
    setActionNote(null);
    try {
      const actor =
        allKnownPlayers.find((p) => p.id === currentPlayerId) ??
        (activeVicePlayer && isActiveViceCaptain(room, currentPlayerId)
          ? activeVicePlayer
          : originalCaptainPlayer);
      const outcome = await resolveEscalatedDispute(
        room.code,
        dispute,
        decision,
        actor?.name || 'Group Captain',
      );
      const label = getDisputeOutcomeLabel(outcome);
      setActionNote(`Escalated dispute resolved: ${label}.`);
      onCelebrate(`Captain tie-breaker: ${label}.`);
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setEscalatedBusyId(null);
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

  const handleForceReplaceSquare = async (player: Player, squareIndex: number) => {
    const key = `${player.id}:${squareIndex}`;
    setClaimBusyKey(key);
    setActionError(null);
    setActionNote(null);
    try {
      await forceSquareReplacement(
        room.code,
        player,
        squareIndex,
        `Removed by Group Captain — please submit a replacement ${seasonYear} prediction.`,
      );
      setConfirmForceReplaceKey(null);
      setActionNote(
        `Cleared square ${String(squareIndex + 1).padStart(2, '0')} for ${player.name} — their other squares stay locked.`,
      );
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setClaimBusyKey(null);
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
      return `${vicePlayer.name} doesn't have an email saved — give them a nudge in Banter or WhatsApp so they know they're in charge!`;
    }
    const result = await queueAndSendViceCaptainEmail({
      room,
      viceCaptain: vicePlayer,
      captainName: originalCaptainPlayer?.name || 'Group Captain',
      pendingCount: totalPendingAttentionCount,
      actionUrl: buildInviteUrl(room.code),
    });
    if (result.sent) {
      return `Sent Vice Captain email to ${vicePlayer.name} (${vicePlayer.email}).`;
    }
    if (result.queued) {
      return `Queued Vice Captain email for ${vicePlayer.name} (${vicePlayer.email}) — it'll go out with the next digest.`;
    }
    return `Delegated to ${vicePlayer.name}, but couldn't send the email right now — give them a quick nudge in Banter!`;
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
      );
      const notifyNote = await notifyViceCaptainHelper(candidate);
      setActionNote(
        `Delegated Captain control to ${candidate.name} (Vice Captain). ${notifyNote}`,
      );
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setSavingDelegation(false);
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
      setActionNote('Reclaimed Group Captain control.');
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setSavingDelegation(false);
    }
  };

  const handleSaveFinishAt = async () => {
    if (isGameFinalised || !finishAtDraft || finishAtDraft === normalizedFinishAt) return;
    setSavingFinishAt(true);
    setActionError(null);
    setActionNote(null);
    try {
      const saved = await updateRoomFinishAt(room.code, finishAtDraft);
      setActionNote(`Agreed finish updated to ${formatFinishAt(saved)}.`);
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setSavingFinishAt(false);
    }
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

  const renderInlineEditor = (player: Player) => {
    const isBusy = busyId === player.id;
    return (
      <form
        onSubmit={(e) => void handleSaveEdit(e, player)}
        className="w-full space-y-2.5 pt-1"
        noValidate
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            type="text"
            aria-label="Edit player name"
            required
            autoFocus
            maxLength={LIMITS.PLAYER_NAME_MAX}
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            placeholder="Name"
            className="min-h-[40px] px-3 py-2 rounded-xl bg-canvas border border-line-strong text-sm text-ink focus:outline-none focus:border-gold"
          />
          <input
            type="email"
            aria-label="Edit player email"
            maxLength={LIMITS.PLAYER_EMAIL_MAX}
            value={editEmail}
            onChange={(e) => setEditEmail(e.target.value)}
            placeholder="Email (optional)"
            className="min-h-[40px] px-3 py-2 rounded-xl bg-canvas border border-line-strong text-sm text-ink focus:outline-none focus:border-gold"
          />
        </div>
        <div className="flex items-center gap-2">
          <button
            type="submit"
            disabled={isBusy}
            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
            <span>Save</span>
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              setEditingId(null);
              setActionError(null);
            }}
            className="min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium text-ink-muted hover:text-ink hover:bg-surface-muted whitespace-nowrap"
          >
            Cancel
          </button>
        </div>
      </form>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="coordinator-title"
      className="fixed inset-x-0 top-14 bottom-0 z-40 flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Close Group Captain panel"
        onClick={onClose}
        className="absolute inset-0 bg-black/65 backdrop-blur-xs"
      />

      {/* Sheet / Modal */}
      <div className="relative w-full sm:max-w-lg max-h-[calc(100dvh-4.25rem)] sm:max-h-[calc(100dvh-6rem)] bg-surface border border-line-strong rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden animate-sheet-up">
        {/* Header */}
        <div className="px-5 sm:px-6 pt-3 sm:pt-5 pb-4 border-b border-line shrink-0">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-line-strong mx-auto mb-3"
          />
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs text-ink-subtle truncate mb-1">
                {room.name}
              </p>
              <h2
                id="coordinator-title"
                className="text-xl sm:text-2xl font-bold text-ink flex items-center gap-2"
              >
                {unlocked && (
                  <ShieldCheck className="w-5 h-5 text-gold shrink-0" aria-hidden="true" />
                )}
                <span>Group Captain</span>
              </h2>
              <div className="mt-2">
                <RoomCodeBadge roomCode={room.code} size="sm" />
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5">
          {!unlocked ? (
            <form onSubmit={handlePinSubmit} className="space-y-5" noValidate>
              <p className="text-sm text-ink-muted leading-relaxed">
                Enter this group&apos;s 4-digit Admin PIN to approve requests, manage players,
                and lock predictions.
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
                Unlock Group Captain Panel
              </button>
            </form>
          ) : (
            <div className="space-y-7">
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

              {activeLeaderMissingEmail && activeLeaderPlayer && (
                <form
                  onSubmit={(e) => void handleSaveCaptainEmail(e)}
                  className="rounded-2xl bg-amber-bg/80 border border-amber-line p-3.5 space-y-2.5"
                  noValidate
                >
                  <div className="flex items-start gap-2.5">
                    <Mail className="w-4 h-4 text-amber-ink shrink-0 mt-0.5" aria-hidden="true" />
                    <p className="text-xs sm:text-sm text-amber-ink leading-snug">
                      Add your email to get one daily summary when players, boards, or bingo claims
                      need {activeVicePlayer ? 'Vice Captain' : 'Captain'} review.
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="email"
                      required
                      maxLength={LIMITS.PLAYER_EMAIL_MAX}
                      value={captainEmailDraft}
                      onChange={(e) => setCaptainEmailDraft(e.target.value)}
                      placeholder="you@example.com"
                      aria-label="Captain email address for daily digests"
                      className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl bg-canvas border border-line-strong text-xs sm:text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold"
                    />
                    <button
                      type="submit"
                      disabled={savingCaptainEmail || !captainEmailDraft.trim()}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-55 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      {savingCaptainEmail && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                      )}
                      <span>Save Email</span>
                    </button>
                  </div>
                </form>
              )}

              {/* Escalated 50/50 Tribunal Disputes */}
              {escalatedDisputes.length > 0 && (
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <h3 className="text-base font-semibold text-ink font-tabular flex items-center gap-2">
                      <Gavel className="w-4 h-4 text-amber-ink shrink-0" aria-hidden="true" />
                      <span>Escalated Tribunal Ties ({escalatedDisputes.length})</span>
                    </h3>
                  </div>
                  <ul className="space-y-3">
                    {escalatedDisputes.map((dispute) => {
                      const isBusy = escalatedBusyId === dispute.id;
                      const { keepCount, removeCount } = tallyDisputeVotes(dispute.votes);
                      const removeLabel =
                        dispute.kind === 'granted_bingo_challenge'
                          ? 'Remove Claim'
                          : 'Delete & Force Replacement';
                      return (
                        <li
                          key={dispute.id}
                          className="rounded-2xl bg-amber-bg/70 border border-amber-line p-3.5 sm:p-4 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-canvas/80 border border-amber-line/80 text-[10px] font-semibold text-amber-ink uppercase tracking-wide">
                              50/50 Split ({keepCount}–{removeCount}) · {getDisputeKindLabel(dispute.kind)}
                            </span>
                            {onOpenTribunalDispute && (
                              <button
                                type="button"
                                onClick={() => {
                                  onOpenTribunalDispute(dispute.id);
                                  onClose();
                                }}
                                className="text-[11px] font-semibold text-gold-bright hover:underline underline-offset-2 whitespace-nowrap"
                              >
                                View thread
                              </button>
                            )}
                          </div>
                          <div className="space-y-1">
                            <p className="text-xs text-ink-subtle">
                              {dispute.targetPlayerName} · Square{' '}
                              {String(dispute.squareIndex + 1).padStart(2, '0')} · Raised by{' '}
                              {dispute.raisedByName}
                            </p>
                            <p className="text-sm font-medium text-ink leading-snug break-words">
                              &ldquo;{dispute.predictionText}&rdquo;
                            </p>
                            <p className="text-xs text-ink-muted leading-snug break-words">
                              {dispute.reason}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleResolveEscalated(dispute, 'keep')}
                              className="flex-1 sm:flex-none min-h-[38px] px-3.5 py-1.5 rounded-xl bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-60 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                            >
                              {isBusy && (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                              )}
                              <span>Keep As Is</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleResolveEscalated(dispute, 'remove')}
                              className="flex-1 sm:flex-none min-h-[38px] px-3.5 py-1.5 rounded-xl bg-rose-bg border border-rose-line text-rose-accent text-xs font-semibold hover:bg-rose-accent hover:text-canvas disabled:opacity-60 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                            >
                              {isBusy && (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                              )}
                              <span>{removeLabel}</span>
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {/* Pending Square Replacements Queue */}
              {pendingReplacements.length > 0 && (
                <div className={escalatedDisputes.length > 0 ? 'pt-5 border-t border-line' : ''}>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <h3 className="text-base font-semibold text-ink font-tabular flex items-center gap-2">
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
                        className="min-h-[32px] px-2.5 py-1 rounded-lg bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center gap-1 whitespace-nowrap font-tabular"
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
                      const sqNum = String(item.squareIndex + 1).padStart(2, '0');
                      return (
                        <li
                          key={itemKey}
                          className={`rounded-2xl bg-amber-bg/75 border transition-colors overflow-hidden ${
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
                            className="w-full px-3.5 py-3 flex items-center gap-3 text-left hover:bg-amber-bg/95 transition-colors"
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
                                  Sq {sqNum} · Replace
                                </span>
                              </div>
                              <p
                                className={`mt-0.5 text-xs sm:text-sm text-ink/90 leading-snug break-words ${
                                  isExpanded ? 'font-medium' : 'truncate'
                                }`}
                              >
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
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {QUICK_REJECT_REASONS.map((preset) => (
                                      <button
                                        key={preset}
                                        type="button"
                                        onClick={() => setReplacementReason(preset)}
                                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                                          replacementReason.trim() === preset
                                            ? 'bg-rose-bg border-rose-accent text-rose-accent'
                                            : 'bg-canvas border-line-strong text-ink-muted hover:text-ink hover:border-rose-line'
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
                                    value={replacementReason}
                                    onChange={(e) =>
                                      setReplacementReason(
                                        e.target.value.slice(0, LIMITS.CAPTAIN_NOTE_MAX),
                                      )
                                    }
                                    placeholder="Optional short reason note..."
                                    aria-label="Optional reason note for rejecting replacement"
                                    className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-canvas border border-line-strong text-xs sm:text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold"
                                  />
                                  <div className="flex items-center justify-end gap-2">
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => {
                                        setReturningReplacementKey(null);
                                        setReplacementReason('');
                                      }}
                                      className="min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium text-ink-muted hover:text-ink hover:bg-surface-muted whitespace-nowrap"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="submit"
                                      disabled={isBusy}
                                      className="min-h-[34px] px-3.5 py-1 rounded-lg bg-rose-bg border border-rose-line text-rose-accent text-xs font-semibold hover:bg-rose-accent hover:text-canvas disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
                                    >
                                      {isBusy && (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                      )}
                                      <span>Confirm Reject</span>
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
                                    className="flex-1 sm:flex-none min-h-[38px] px-3.5 py-1.5 rounded-xl bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                                  >
                                    {isBusy ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                                    ) : (
                                      <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    )}
                                    <span>Approve</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => {
                                      setReturningReplacementKey(itemKey);
                                      setReplacementReason('');
                                      setActionError(null);
                                    }}
                                    className="flex-1 sm:flex-none min-h-[38px] px-3.5 py-1.5 rounded-xl bg-surface-muted border border-rose-line/70 text-rose-accent text-xs font-semibold hover:bg-rose-bg disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                                  >
                                    <Ban className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    <span>Reject</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleReferToTribunal(
                                        item.player,
                                        item.squareIndex,
                                        item.guess.text,
                                        'card_challenge',
                                        'Replacement prediction referred by Group Captain for a Tribunal vote.',
                                      )
                                    }
                                    className="w-full sm:w-auto min-h-[38px] px-3 py-1.5 rounded-xl bg-canvas/80 border border-line-strong text-ink-muted text-xs font-medium hover:text-gold-bright hover:border-gold/55 disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                                  >
                                    <Gavel className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    <span>Send to Tribunal</span>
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

              {/* Pending Bingo Claims Queue */}
              <div
                className={
                  escalatedDisputes.length > 0 || pendingReplacements.length > 0
                    ? 'pt-5 border-t border-line'
                    : ''
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h3 className="text-base font-semibold text-ink font-tabular flex items-center gap-2">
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
                      className="min-h-[32px] px-2.5 py-1 rounded-lg bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center gap-1 whitespace-nowrap font-tabular"
                    >
                      <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Approve All ({pendingClaims.length})</span>
                    </button>
                  )}
                </div>
                {pendingClaims.length === 0 ? (
                  <p className="text-sm text-ink-subtle py-1.5">
                    No pending bingo claims right now.
                  </p>
                ) : (
                  <ul className="space-y-2.5">
                    {pendingClaims.map((claim: PendingBingoClaim) => {
                      const claimKey = `${claim.player.id}:${claim.squareIndex}`;
                      const reviewKey = `claim:${claimKey}`;
                      const isExpanded = expandedReviewKey === reviewKey;
                      const isBusy = claimBusyKey === claimKey;
                      const isReturning = returningClaimKey === claimKey;
                      const claimedDate = formatIsoTimestampDate(claim.guess.claimedAt);
                      const sqNum = String(claim.squareIndex + 1).padStart(2, '0');
                      const isSelf = isSelfRow(claim.player);

                      return (
                        <li
                          key={claimKey}
                          className={`rounded-2xl bg-amber-bg/75 border transition-colors overflow-hidden ${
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
                            className="w-full px-3.5 py-3 flex items-center gap-3 text-left hover:bg-amber-bg/95 transition-colors"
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
                                  {isSelf && (
                                    <span className="font-normal text-gold-bright"> (You)</span>
                                  )}
                                </p>
                                <span className="text-[11px] font-tabular text-amber-ink/90 whitespace-nowrap shrink-0">
                                  Sq {sqNum}
                                  {claimedDate ? ` · ${claimedDate}` : ''}
                                </span>
                              </div>
                              <p
                                className={`mt-0.5 text-xs sm:text-sm text-ink/90 leading-snug break-words ${
                                  isExpanded ? 'font-medium' : 'truncate'
                                }`}
                              >
                                {claim.guess.text}
                              </p>
                              {!isExpanded && claim.guess.proofNote && (
                                <p className="mt-0.5 text-[11px] text-amber-ink/80 truncate">
                                  Includes proof note · Tap to review
                                </p>
                              )}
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
                                <p className="rounded-lg bg-canvas/75 border border-line px-2.5 py-1.5 text-xs text-ink-muted leading-snug">
                                  <span className="font-medium text-ink-subtle">Proof: </span>
                                  <NoteText text={claim.guess.proofNote} />
                                </p>
                              )}
                              {claim.player.status === 'pending' && (
                                <p className="text-[11px] text-amber-ink/85">
                                  Note: Player is still waiting for join approval.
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
                                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                                          returnReason.trim() === preset
                                            ? 'bg-rose-bg border-rose-accent text-rose-accent'
                                            : 'bg-canvas border-line-strong text-ink-muted hover:text-ink hover:border-rose-line'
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
                                    aria-label="Optional reason note for rejecting claim"
                                    className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-canvas border border-line-strong text-xs sm:text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold"
                                  />
                                  <div className="flex items-center justify-end gap-2">
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => {
                                        setReturningClaimKey(null);
                                        setReturnReason('');
                                      }}
                                      className="min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium text-ink-muted hover:text-ink hover:bg-surface-muted whitespace-nowrap"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="submit"
                                      disabled={isBusy}
                                      className="min-h-[34px] px-3.5 py-1 rounded-lg bg-rose-bg border border-rose-line text-rose-accent text-xs font-semibold hover:bg-rose-accent hover:text-canvas disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
                                    >
                                      {isBusy && (
                                        <Loader2
                                          className="w-3.5 h-3.5 animate-spin"
                                          aria-hidden="true"
                                        />
                                      )}
                                      <span>Confirm Reject</span>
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
                                    className="flex-1 sm:flex-none min-h-[38px] px-3.5 py-1.5 rounded-xl bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                                  >
                                    {isBusy ? (
                                      <Loader2
                                        className="w-3.5 h-3.5 animate-spin shrink-0"
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    )}
                                    <span>Approve</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => {
                                      setReturningClaimKey(claimKey);
                                      setReturnReason('');
                                      setActionError(null);
                                    }}
                                    className="flex-1 sm:flex-none min-h-[38px] px-3.5 py-1.5 rounded-xl bg-surface-muted border border-rose-line/70 text-rose-accent text-xs font-semibold hover:bg-rose-bg disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                                  >
                                    <Ban className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    <span>Reject</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleReferToTribunal(
                                        claim.player,
                                        claim.squareIndex,
                                        claim.guess.text,
                                        'bingo_claim',
                                      )
                                    }
                                    className="w-full sm:w-auto min-h-[38px] px-3 py-1.5 rounded-xl bg-canvas/80 border border-line-strong text-ink-muted text-xs font-medium hover:text-gold-bright hover:border-gold/55 disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                                  >
                                    <Gavel className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    <span>Send to Tribunal</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Primary Coordinator Actions: Invite Link & Finish/Export A3 */}
              <div className="pt-5 border-t border-line">
              {(() => {
                const completedCount = approvedPlayers.filter(
                  (p) => countWritten(p.guesses) >= squareCount,
                ).length;
                const allApprovedComplete =
                  approvedPlayers.length > 0 && completedCount === approvedPlayers.length;

                return (
                  <div className="space-y-3">
                    <button
                      type="button"
                      onClick={handleCopyInvite}
                      className={`w-full min-h-[46px] px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap ${
                        allApprovedComplete
                          ? 'bg-surface-muted border border-line-strong text-ink hover:border-gold/55'
                          : 'bg-gold text-gold-ink hover:bg-gold-hover'
                      }`}
                    >
                      {copiedInvite ? (
                        <>
                          <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>Group Invite Link Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy
                            className={`w-4 h-4 shrink-0 ${
                              allApprovedComplete ? 'text-gold-bright' : ''
                            }`}
                            aria-hidden="true"
                          />
                          <span>Copy Group Invite Link</span>
                        </>
                      )}
                    </button>

                    <div className="space-y-1.5">
                      <button
                        type="button"
                        disabled={approvedPlayers.length === 0}
                        onClick={onStartExportA3}
                        className={`w-full min-h-[46px] px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-45 ${
                          allApprovedComplete
                            ? 'bg-gold text-gold-ink hover:bg-gold-hover ring-2 ring-gold-bright/50 ring-offset-2 ring-offset-surface'
                            : 'bg-surface-muted border border-line-strong text-ink hover:border-gold/60'
                        }`}
                      >
                        <Printer
                          className={`w-4 h-4 shrink-0 ${
                            allApprovedComplete ? '' : 'text-gold-bright'
                          }`}
                          aria-hidden="true"
                        />
                        <span>Finish Board &amp; Export A3</span>
                      </button>
                      <p
                        className={`text-xs font-tabular leading-snug ${
                          allApprovedComplete ? 'text-gold-bright' : 'text-ink-subtle'
                        }`}
                      >
                        {approvedPlayers.length === 0
                          ? 'Approve at least one player to prepare the printable A3 sheet.'
                          : allApprovedComplete
                            ? `All ${approvedPlayers.length} approved ${
                                approvedPlayers.length === 1 ? 'player has' : 'players have'
                              } all ${squareCount} predictions filled — ready to print.`
                            : `${completedCount}/${approvedPlayers.length} approved players have all ${squareCount} predictions filled · Export anytime.`}
                      </p>
                    </div>
                  </div>
                );
              })()}
              </div>

              {/* Board size control */}
              <div className="pt-5 border-t border-line space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-ink">Board size</h3>
                    <p className="text-xs sm:text-sm text-ink-muted leading-snug mt-0.5">
                      {hasLockedPlayerBoard
                        ? `Locked at ${squareCount} squares (a player has already been approved).`
                        : room.locked
                          ? `Locked at ${squareCount} squares per board. Unlock predictions to change it.`
                          : `Choose how many predictions each player makes (${LIMITS.SQUARE_COUNT_MIN}–${LIMITS.SQUARE_COUNT_MAX}).`}
                    </p>
                  </div>
                  <span className="font-mono text-xs font-semibold text-gold-bright font-tabular whitespace-nowrap shrink-0 mt-0.5 inline-flex items-center gap-1.5">
                    {savingBoardSize && (
                      <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                    )}
                    <span>{squareCount} squares</span>
                  </span>
                </div>

                <div
                  role="radiogroup"
                  aria-label="Squares per board"
                  className="grid grid-cols-8 gap-1.5"
                >
                  {Array.from(
                    { length: LIMITS.SQUARE_COUNT_MAX - LIMITS.SQUARE_COUNT_MIN + 1 },
                    (_, i) => LIMITS.SQUARE_COUNT_MIN + i,
                  ).map((count) => {
                    const selected = boardSizeDraft === count;
                    return (
                      <button
                        key={count}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        disabled={boardSizeLocked || savingBoardSize}
                        onClick={() => handleSelectBoardSize(count)}
                        className={`min-h-[38px] rounded-xl border text-xs sm:text-sm font-semibold font-tabular transition-colors disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold ${
                          selected
                            ? 'bg-gold text-gold-ink border-gold'
                            : 'bg-canvas border-line-strong text-ink-muted hover:text-ink hover:border-gold/55'
                        }`}
                      >
                        {count}
                      </button>
                    );
                  })}
                </div>

                {!boardSizeLocked && boardSizeDraft !== squareCount && (
                  confirmTrimOpen && affectedTrimPlayers.length > 0 ? (
                    <div
                      role="alert"
                      className="rounded-xl bg-amber-bg/95 border border-amber-line p-3.5 space-y-2.5 text-xs sm:text-sm text-amber-ink"
                    >
                      <p className="leading-snug flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>
                          {affectedTrimPlayers.length}{' '}
                          {affectedTrimPlayers.length === 1 ? 'player has' : 'players have'} saved
                          text past square #{boardSizeDraft}. Reducing to {boardSizeDraft} will
                          permanently remove squares {boardSizeDraft + 1}–{squareCount} for{' '}
                          {affectedTrimPlayers.length === 1 ? 'that player' : 'those players'}.
                        </span>
                      </p>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={savingBoardSize}
                          onClick={() => {
                            setConfirmTrimOpen(false);
                            setBoardSizeDraft(squareCount);
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-surface-muted border border-line-strong text-ink text-xs font-medium hover:border-gold/50 disabled:opacity-50 whitespace-nowrap"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={savingBoardSize}
                          onClick={() => void applyBoardSizeChange(boardSizeDraft)}
                          className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-rose-accent text-canvas text-xs font-semibold hover:opacity-90 disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          {savingBoardSize && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          )}
                          <span>Reduce &amp; Trim</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-canvas/75 border border-line px-3.5 py-2.5">
                      <p className="text-xs text-ink-muted font-tabular">
                        {boardSizeDraft < squareCount && affectedTrimPlayers.length > 0
                          ? `${affectedTrimPlayers.length} ${
                              affectedTrimPlayers.length === 1 ? 'player has' : 'players have'
                            } text past #${boardSizeDraft}`
                          : `Change board size from ${squareCount} to ${boardSizeDraft} squares?`}
                      </p>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={savingBoardSize}
                          onClick={() => setBoardSizeDraft(squareCount)}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium text-ink-muted hover:text-ink hover:bg-surface-muted whitespace-nowrap"
                        >
                          Reset
                        </button>
                        <button
                          type="button"
                          disabled={savingBoardSize}
                          onClick={handleSaveBoardSizeClick}
                          className="min-h-[34px] px-3 py-1 rounded-lg bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          {savingBoardSize && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          )}
                          <span>Save Board Size</span>
                        </button>
                      </div>
                    </div>
                  )
                )}
              </div>

              {/* Lock Predictions toggle */}
              <div className="pt-5 border-t border-line flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                    {room.locked ? (
                      <Lock className="w-4 h-4 text-rose-accent shrink-0" aria-hidden="true" />
                    ) : (
                      <LockOpen className="w-4 h-4 text-gold shrink-0" aria-hidden="true" />
                    )}
                    <span>Lock Predictions</span>
                  </div>
                  <p className="text-xs sm:text-sm text-ink-muted leading-snug mt-1">
                    {room.locked
                      ? 'Prediction text is locked. Manual bingo cross-off stays active.'
                      : `Players can edit their ${squareCount} predictions. Turn on to freeze text.`}
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={room.locked}
                  aria-label="Lock predictions"
                  disabled={togglingLock}
                  onClick={handleToggleLock}
                  className={`relative mt-0.5 inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold ${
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

              {/* Group Wall reveal override */}
              <div className="pt-4 border-t border-line/70 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                <p className="text-ink-muted leading-snug font-tabular min-w-0">
                  {wallReveal.allBoardsApproved ? (
                    <span className="text-pine-ink font-medium">
                      All {wallReveal.totalApprovedPlayers} approved boards are locked — Group Wall is revealed.
                    </span>
                  ) : wallReveal.revealedEarly ? (
                    <span className="text-gold-bright font-medium">
                      Group Wall unlocked early ({wallReveal.lockedCount}/{wallReveal.totalApprovedPlayers} locked).
                    </span>
                  ) : (
                    <>
                      Group Wall sealed until everyone is approved ({wallReveal.lockedCount}/
                      {wallReveal.totalApprovedPlayers} locked).
                    </>
                  )}
                </p>
                {!wallReveal.allBoardsApproved && (
                  <button
                    type="button"
                    disabled={togglingRevealEarly}
                    onClick={() => void handleToggleRevealEarly()}
                    className="inline-flex items-center gap-1.5 font-semibold text-gold-bright hover:underline underline-offset-2 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {togglingRevealEarly && (
                      <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      {wallReveal.revealedEarly
                        ? 'Seal Group Wall again'
                        : 'Unlock Group Wall early'}
                    </span>
                  </button>
                )}
              </div>

              {/* Vice Captain Delegation */}
              <div className="pt-5 border-t border-line space-y-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                    <UserCheck className="w-4 h-4 text-gold shrink-0" aria-hidden="true" />
                    <span>Vice Captain Delegation</span>
                  </div>
                  <p className="text-xs sm:text-sm text-ink-muted leading-snug mt-1">
                    {activeVicePlayer
                      ? `${activeVicePlayer.name} currently holds delegated Vice Captain control.`
                      : 'Hand over running the ship to any approved player. You can reclaim control anytime.'}
                  </p>
                </div>

                {activeVicePlayer && isOriginalCaptain && (
                  <div className="space-y-2">
                    <div className="flex flex-col sm:flex-row gap-2">
                      <button
                        type="button"
                        disabled={savingDelegation}
                        onClick={() => void handleReclaimCaptain()}
                        className="flex-1 min-h-[42px] px-4 py-2 rounded-xl bg-gold/15 border border-gold/60 text-gold-bright text-xs sm:text-sm font-semibold hover:bg-gold hover:text-gold-ink disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
                      >
                        {savingDelegation ? (
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                        ) : (
                          <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                        )}
                        <span>Reclaim Captain Control</span>
                      </button>
                      <button
                        type="button"
                        disabled={notifyingVice}
                        onClick={() => void handleNotifyViceAgain()}
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-surface-muted border border-line-strong text-ink text-xs sm:text-sm font-semibold hover:border-gold/60 hover:text-gold-bright disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        {notifyingVice ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                        ) : (
                          <Mail className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        )}
                        <span>Notify Vice Captain</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-ink-subtle">
                      {isValidEmail(activeVicePlayer.email)
                        ? `✉️ Email on file (${activeVicePlayer.email})`
                        : `No email saved for ${activeVicePlayer.name} — give them a nudge in Banter or WhatsApp!`}
                    </p>
                  </div>
                )}

                {isOriginalCaptain && (
                  <div className="space-y-1.5">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                      <label htmlFor="vice-captain-select" className="sr-only">
                        Delegate to Vice Captain
                      </label>
                      <select
                        id="vice-captain-select"
                        disabled={savingDelegation || viceCandidates.length === 0}
                        value={selectedViceId}
                        onChange={(e) => setSelectedViceId(e.target.value)}
                        className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-canvas border border-line-strong text-xs sm:text-sm text-ink focus:outline-none focus:border-gold disabled:opacity-50"
                      >
                        <option value="">
                          {viceCandidates.length === 0
                            ? 'Approve another player first...'
                            : 'Delegate to Vice Captain...'}
                        </option>
                        {viceCandidates.map((candidate) => {
                          const hasEmail = isValidEmail(candidate.email);
                          return (
                            <option key={candidate.id} value={candidate.id}>
                              {candidate.name}
                              {room.delegatedToVice && room.viceCaptainId === candidate.id
                                ? ' (Current Vice Captain)'
                                : ''}
                              {hasEmail ? ' · ✉️ Email on file' : ' · No email saved'}
                            </option>
                          );
                        })}
                      </select>
                      <button
                        type="button"
                        disabled={
                          savingDelegation ||
                          !selectedViceId ||
                          (room.delegatedToVice && room.viceCaptainId === selectedViceId)
                        }
                        onClick={() => void handleDelegateVice()}
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-surface-muted border border-line-strong text-ink text-xs sm:text-sm font-semibold hover:border-gold/60 hover:text-gold-bright disabled:opacity-45 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        {savingDelegation && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                        )}
                        <span>Delegate</span>
                      </button>
                    </div>
                    {selectedViceCandidate && (
                      <p className="text-[11px] text-ink-subtle">
                        {isValidEmail(selectedViceCandidate.email)
                          ? `✉️ Email on file — we'll notify ${selectedViceCandidate.name} as soon as you delegate.`
                          : `No email saved — you can still delegate, just give ${selectedViceCandidate.name} a nudge in Banter or WhatsApp!`}
                      </p>
                    )}
                  </div>
                )}

                {!isOriginalCaptain && activeVicePlayer && (
                  <p className="text-xs text-ink-subtle leading-snug">
                    You have active Vice Captain access. The original Group Captain can reclaim
                    control at any time.
                  </p>
                )}
              </div>

              {/* Finish Date & Time + Crown Winner */}
              <div className="pt-5 border-t border-line space-y-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                    <CalendarClock className="w-4 h-4 text-gold shrink-0" aria-hidden="true" />
                    <span>Finish Date &amp; Time</span>
                  </div>
                  <p className="text-xs sm:text-sm text-ink-muted leading-snug mt-1 font-tabular">
                    Agreed finish: <span className="font-semibold text-ink">{formattedFinishAt}</span>
                  </p>
                </div>

                {!isGameFinalised && (
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <label htmlFor="room-finish-at" className="sr-only">
                      Agreed finish date and time
                    </label>
                    <input
                      id="room-finish-at"
                      type="datetime-local"
                      disabled={savingFinishAt}
                      value={finishAtDraft}
                      onChange={(e) => setFinishAtDraft(e.target.value)}
                      className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-canvas border border-line-strong text-xs sm:text-sm text-ink font-tabular focus:outline-none focus:border-gold disabled:opacity-50"
                    />
                    <button
                      type="button"
                      disabled={
                        savingFinishAt ||
                        !LIMITS.FINISH_AT_PATTERN.test(finishAtDraft) ||
                        finishAtDraft === normalizedFinishAt
                      }
                      onClick={() => void handleSaveFinishAt()}
                      className="min-h-[42px] px-4 py-2 rounded-xl bg-surface-muted border border-line-strong text-ink text-xs sm:text-sm font-semibold hover:border-gold/60 hover:text-gold-bright disabled:opacity-45 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      {savingFinishAt && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                      )}
                      <span>Save Date</span>
                    </button>
                  </div>
                )}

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
                        Confirm all bingos are in and officially crown the {seasonYear} Champion? This
                        closes the game and flips the Group Wall banner to the final result.
                      </span>
                    </p>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={finalisingGame}
                        onClick={() => setConfirmFinaliseOpen(false)}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg bg-surface-muted border border-line-strong text-ink text-xs font-medium hover:border-gold/50 disabled:opacity-50 whitespace-nowrap"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={finalisingGame}
                        onClick={() => void handleConfirmFinaliseGame()}
                        className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        {finalisingGame && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        )}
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
                      className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-gold text-gold-ink text-xs sm:text-sm font-semibold hover:bg-gold-hover disabled:opacity-45 disabled:cursor-not-allowed transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
                    >
                      <Trophy className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Confirm All Bingos Are In &amp; Crown Winner</span>
                    </button>
                    {!finishPassed && (
                      <p className="text-xs text-ink-subtle font-tabular">
                        Enabled once the agreed finish ({formattedFinishAt}) has passed.
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Pending Submitted Boards & Join Requests */}
              <div className="pt-5 border-t border-line">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h3 className="text-base font-semibold text-ink font-tabular">
                    Pending Submitted Boards ({sortedPending.length})
                  </h3>
                  {sortedPending.length >= 2 && (
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() =>
                        setBulkConfirmState({
                          kind: 'boards',
                          count: sortedPending.length,
                        })
                      }
                      className="min-h-[32px] px-2.5 py-1 rounded-lg bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center gap-1 whitespace-nowrap font-tabular"
                    >
                      <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Approve All ({sortedPending.length})</span>
                    </button>
                  )}
                </div>
                {sortedPending.length === 0 ? (
                  <p className="text-sm text-ink-subtle py-2">
                    No pending boards or join requests right now.
                  </p>
                ) : (
                  <ul className="space-y-2.5">
                    {sortedPending.map((player) => {
                      const isBusy = busyId === player.id;
                      const isSelf = isSelfRow(player);
                      const isEditing = editingId === player.id;
                      const reviewKey = `board:${player.id}`;
                      const isExpanded = expandedReviewKey === reviewKey;
                      const isRejecting = rejectingBoardId === player.id;
                      const writtenCount = countWritten(player.guesses);
                      const flaggedSquareIdx =
                        player.factCheckFlags && player.factCheckFlags.length > 0
                          ? player.guesses.findIndex(
                              (g) => g.id === player.factCheckFlags?.[0]?.squareId && g.text.trim(),
                            )
                          : -1;
                      const firstFilledIdx = player.guesses.findIndex((g) => g.text.trim().length > 0);
                      const referSquareIdx =
                        flaggedSquareIdx >= 0 ? flaggedSquareIdx : firstFilledIdx;
                      const referGuess = referSquareIdx >= 0 ? player.guesses[referSquareIdx] : null;
                      return (
                        <li
                          key={player.id}
                          className={`rounded-2xl bg-surface-muted/45 border transition-colors overflow-hidden ${
                            isExpanded ? 'border-gold/70' : 'border-line'
                          }`}
                        >
                          {isEditing ? (
                            <div className="p-3.5">{renderInlineEditor(player)}</div>
                          ) : (
                            <>
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                onClick={() => {
                                  setExpandedReviewKey((prev) =>
                                    prev === reviewKey ? null : reviewKey,
                                  );
                                  if (rejectingBoardId === player.id) {
                                    setRejectingBoardId(null);
                                    setBoardRejectReason('');
                                  }
                                }}
                                className="w-full px-3.5 py-3 flex items-center gap-3 text-left hover:bg-surface-muted/80 transition-colors"
                              >
                                <PlayerAvatar
                                  name={player.name}
                                  photoUrl={player.photoUrl}
                                  size="sm"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                    <p className="text-sm font-semibold text-ink truncate">
                                      {player.name}
                                      {isSelf && (
                                        <span className="font-normal text-gold-bright"> (You)</span>
                                      )}
                                    </p>
                                    {getPlayerBoardStatus(player) === 'rejected' ? (
                                      <RejectedBoardStamp size="sm" />
                                    ) : player.boardLocked ? (
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-gold-soft border border-gold/55 text-[10px] font-semibold text-gold-bright leading-none whitespace-nowrap shrink-0">
                                        <Lock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                        <span>Submitted</span>
                                      </span>
                                    ) : null}
                                    {(player.factCheckFlags?.length ?? 0) > 0 && (
                                      <span
                                        title="Flagged as possibly already happened — tap to review"
                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-bg border border-amber-line text-[10px] font-semibold text-amber-ink leading-none whitespace-nowrap shrink-0"
                                      >
                                        <AlertTriangle className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                        <span>{player.factCheckFlags?.length} flagged</span>
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs text-ink-subtle truncate font-tabular">
                                    {writtenCount}/{squareCount} written
                                    {player.email ? ` · ${player.email}` : ''}
                                  </p>
                                </div>
                                <ChevronDown
                                  className={`w-4 h-4 text-ink-subtle shrink-0 transition-transform ${
                                    isExpanded ? 'rotate-180 text-gold-bright' : ''
                                  }`}
                                  aria-hidden="true"
                                />
                              </button>

                              {isExpanded && (
                                <div className="px-3.5 pb-3.5 pt-2 border-t border-line/80 space-y-2.5">
                                  {writtenCount > 0 && (
                                    <ul className="rounded-xl bg-canvas/70 border border-line divide-y divide-line/70 max-h-40 overflow-y-auto">
                                      {player.guesses.map((g, idx) => {
                                        if (!g.text.trim()) return null;
                                        const flag = player.factCheckFlags?.find(
                                          (f) => f.squareId === g.id,
                                        );
                                        return (
                                          <li
                                            key={g.id}
                                            className="px-2.5 py-1.5 text-xs flex items-start gap-2"
                                          >
                                            <span className="font-mono text-[10px] text-ink-subtle font-tabular shrink-0 mt-0.5">
                                              {String(idx + 1).padStart(2, '0')}
                                            </span>
                                            <div className="min-w-0 flex-1">
                                              <p className="text-ink leading-snug break-words">
                                                {g.text}
                                              </p>
                                              {flag && (
                                                <p className="text-[10px] text-amber-ink mt-0.5">
                                                  Flagged: {flag.reason}
                                                </p>
                                              )}
                                            </div>
                                          </li>
                                        );
                                      })}
                                    </ul>
                                  )}

                                  {isRejecting ? (
                                    <form
                                      onSubmit={(e) => {
                                        e.preventDefault();
                                        void handleRejectPendingBoardInline(
                                          player,
                                          boardRejectReason,
                                        );
                                      }}
                                      className="space-y-2"
                                    >
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {QUICK_REJECT_REASONS.map((preset) => (
                                          <button
                                            key={preset}
                                            type="button"
                                            onClick={() => setBoardRejectReason(preset)}
                                            className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                                              boardRejectReason.trim() === preset
                                                ? 'bg-rose-bg border-rose-accent text-rose-accent'
                                                : 'bg-canvas border-line-strong text-ink-muted hover:text-ink hover:border-rose-line'
                                            }`}
                                          >
                                            {preset}
                                          </button>
                                        ))}
                                      </div>
                                      <input
                                        type="text"
                                        autoFocus
                                        maxLength={LIMITS.REJECTION_REASON_MAX}
                                        value={boardRejectReason}
                                        onChange={(e) =>
                                          setBoardRejectReason(
                                            e.target.value.slice(0, LIMITS.REJECTION_REASON_MAX),
                                          )
                                        }
                                        placeholder="Optional short reason note..."
                                        aria-label="Optional reason note for rejecting board"
                                        className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-canvas border border-line-strong text-xs sm:text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold"
                                      />
                                      <div className="flex items-center justify-end gap-2">
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => {
                                            setRejectingBoardId(null);
                                            setBoardRejectReason('');
                                          }}
                                          className="min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium text-ink-muted hover:text-ink hover:bg-surface-muted whitespace-nowrap"
                                        >
                                          Cancel
                                        </button>
                                        <button
                                          type="submit"
                                          disabled={isBusy}
                                          className="min-h-[34px] px-3.5 py-1 rounded-lg bg-rose-bg border border-rose-line text-rose-accent text-xs font-semibold hover:bg-rose-accent hover:text-canvas disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
                                        >
                                          {isBusy && (
                                            <Loader2
                                              className="w-3.5 h-3.5 animate-spin"
                                              aria-hidden="true"
                                            />
                                          )}
                                          <span>Confirm Reject</span>
                                        </button>
                                      </div>
                                    </form>
                                  ) : (
                                    <>
                                      <div className="flex flex-wrap items-center gap-2">
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => void handleStatusChange(player, 'approved')}
                                          className="flex-1 sm:flex-none min-h-[38px] px-3.5 py-1.5 rounded-xl bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                                        >
                                          {isBusy ? (
                                            <Loader2
                                              className="w-3.5 h-3.5 animate-spin"
                                              aria-hidden="true"
                                            />
                                          ) : (
                                            <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                          )}
                                          <span>Approve</span>
                                        </button>
                                        {!isSelf && (
                                          <button
                                            type="button"
                                            disabled={isBusy}
                                            onClick={() => {
                                              setRejectingBoardId(player.id);
                                              setBoardRejectReason('');
                                              setActionError(null);
                                            }}
                                            className="flex-1 sm:flex-none min-h-[38px] px-3.5 py-1.5 rounded-xl bg-surface-muted border border-rose-line/70 text-rose-accent text-xs font-semibold hover:bg-rose-bg disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                                          >
                                            <Ban className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                            <span>Reject</span>
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          disabled={isBusy || !referGuess}
                                          title={
                                            referGuess
                                              ? `Send square ${String(referSquareIdx + 1).padStart(2, '0')} to Tribunal`
                                              : 'No written squares to send to Tribunal yet'
                                          }
                                          onClick={() => {
                                            if (!referGuess) return;
                                            void handleReferToTribunal(
                                              player,
                                              referSquareIdx,
                                              referGuess.text,
                                              'card_challenge',
                                              'Submitted board prediction referred by Group Captain for a Tribunal vote.',
                                            );
                                          }}
                                          className="w-full sm:w-auto min-h-[38px] px-3 py-1.5 rounded-xl bg-canvas/80 border border-line-strong text-ink-muted text-xs font-medium hover:text-gold-bright hover:border-gold/55 disabled:opacity-45 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                                        >
                                          <Gavel className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                          <span>Send to Tribunal</span>
                                        </button>
                                      </div>

                                      <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-ink-subtle">
                                        {player.boardLocked && (
                                          <button
                                            type="button"
                                            disabled={isBusy}
                                            onClick={() => void handleUnlockBoard(player)}
                                            className="inline-flex items-center gap-1 text-gold-bright hover:underline underline-offset-2 disabled:opacity-50"
                                          >
                                            <LockOpen className="w-3 h-3" aria-hidden="true" />
                                            <span>Unlock board</span>
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => startEditing(player)}
                                          className="inline-flex items-center gap-1 hover:text-ink disabled:opacity-50"
                                        >
                                          <Pencil className="w-3 h-3" aria-hidden="true" />
                                          <span>Edit details</span>
                                        </button>
                                      </div>
                                    </>
                                  )}
                                </div>
                              )}
                            </>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Approved Players */}
              <div className="pt-5 border-t border-line">
                <h3 className="text-base font-semibold text-ink mb-3 font-tabular">
                  Approved Players ({sortedApproved.length})
                </h3>
                {sortedApproved.length === 0 ? (
                  <p className="text-sm text-ink-subtle py-2">No approved players yet.</p>
                ) : (
                  <ul className="divide-y divide-line">
                    {sortedApproved.map((player) => {
                      const isBusy = busyId === player.id;
                      const confirming = confirmRemoveId === player.id;
                      const isEditing = editingId === player.id;
                      const isCoord = isCoordinatorPlayer(player);
                      const isSelf = isSelfRow(player);
                      const score = countCrossedOff(player.guesses);
                      const playerPendingClaims = countPendingSquares(player.guesses);
                      const squaresExpanded = expandedSquaresId === player.id;
                      return (
                        <li key={player.id} className="py-3.5 space-y-2.5">
                          {isEditing ? (
                            renderInlineEditor(player)
                          ) : (
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                              <div className="flex items-center gap-3 min-w-0">
                                <PlayerAvatar
                                  name={player.name}
                                  photoUrl={player.photoUrl}
                                  size="sm"
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <p className="text-sm font-semibold text-ink truncate">
                                      {player.name}
                                      {isSelf && !isCoord && (
                                        <span className="font-normal text-gold-bright"> (You)</span>
                                      )}
                                    </p>
                                    {getPlayerBoardStatus(player) === 'rejected' ? (
                                      <RejectedBoardStamp size="sm" />
                                    ) : player.boardLocked ? (
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-gold-soft border border-gold/55 text-[10px] font-semibold text-gold-bright leading-none whitespace-nowrap shrink-0">
                                        <Lock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                        <span>Locked</span>
                                      </span>
                                    ) : null}
                                    {isActiveViceCaptain(room, player.id) && (
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-pine-soft/75 border border-pine-line text-[10px] font-semibold text-pine-ink leading-none whitespace-nowrap shrink-0">
                                        <UserCheck className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                        <span>Vice Captain</span>
                                      </span>
                                    )}
                                    {(player.factCheckFlags?.length ?? 0) > 0 && (
                                      <span
                                        title="Flagged as possibly already happened — open Squares to review or unlock"
                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-bg border border-amber-line text-[10px] font-semibold text-amber-ink leading-none whitespace-nowrap shrink-0"
                                      >
                                        <AlertTriangle className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                        <span>{player.factCheckFlags?.length} flagged</span>
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs text-ink-subtle truncate font-tabular">
                                    {player.email ? `${player.email} · ` : ''}
                                    {!room.locked && !player.boardLocked && score === 0
                                      ? `${countWritten(player.guesses)}/${squareCount} filled`
                                      : `${score}/${squareCount} hit`}
                                    {playerPendingClaims > 0 && (
                                      <span className="text-amber-ink">
                                        {' '}
                                        · {playerPendingClaims} pending
                                      </span>
                                    )}
                                  </p>
                                  {getPlayerBoardStatus(player) === 'rejected' &&
                                    player.rejectionReason && (
                                      <p className="text-[11px] text-rose-accent/95 truncate mt-0.5">
                                        Sent back: {player.rejectionReason}
                                      </p>
                                    )}
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center sm:justify-end gap-1.5 shrink-0 pl-12 sm:pl-0">
                                {!confirming && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedSquaresId((prev) =>
                                        prev === player.id ? null : player.id,
                                      )
                                    }
                                    aria-expanded={squaresExpanded}
                                    className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-surface-muted border border-line-strong text-xs font-medium text-ink hover:border-gold/60 transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                                  >
                                    <span>Squares</span>
                                    <ChevronDown
                                      className={`w-3.5 h-3.5 text-ink-subtle transition-transform ${
                                        squaresExpanded ? 'rotate-180 text-gold-bright' : ''
                                      }`}
                                      aria-hidden="true"
                                    />
                                  </button>
                                )}
                                {player.boardLocked && !confirming && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleUnlockBoard(player)}
                                      aria-label={`Unlock ${player.name}'s board`}
                                      title="Allow this player to edit their predictions again"
                                      className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-surface-muted border border-gold/50 text-gold-bright text-xs font-medium hover:bg-gold-soft hover:border-gold disabled:opacity-60 transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                                    >
                                      {isBusy ? (
                                        <Loader2
                                          className="w-3 h-3 animate-spin shrink-0"
                                          aria-hidden="true"
                                        />
                                      ) : (
                                        <LockOpen className="w-3 h-3 shrink-0" aria-hidden="true" />
                                      )}
                                      <span>Unlock</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => {
                                        setActionError(null);
                                        setActionNote(null);
                                        setConfirmRemoveId(null);
                                        setRejectTarget(player);
                                      }}
                                      aria-label={`Reject ${player.name}'s board`}
                                      title="Send this board back with a red REJECTED stamp and reason"
                                      className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-rose-bg/85 border border-rose-line text-rose-accent text-xs font-semibold hover:bg-rose-accent hover:text-canvas disabled:opacity-60 transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                                    >
                                      <Ban className="w-3 h-3 shrink-0" aria-hidden="true" />
                                      <span>Reject Board</span>
                                    </button>
                                  </>
                                )}
                                {!currentPlayerId && (isCoord || isSelf) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onOpenPlayerBoard(player.id);
                                      onClose();
                                    }}
                                    className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-surface-muted border border-line-strong text-xs font-medium text-ink hover:border-gold/60 whitespace-nowrap"
                                  >
                                    Open board
                                  </button>
                                )}
                                {isCoord ? (
                                  <span className="text-xs font-medium text-gold-bright px-2 py-1 whitespace-nowrap">
                                    Group Captain
                                  </span>
                                ) : isSelf ? (
                                  <span className="text-xs font-medium text-ink-subtle px-2 py-1 whitespace-nowrap">
                                    You
                                  </span>
                                ) : confirming ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => setConfirmRemoveId(null)}
                                      className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-medium text-ink-muted hover:text-ink hover:bg-surface-muted whitespace-nowrap"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleRemove(player)}
                                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-rose-bg border border-rose-line text-rose-accent text-xs font-semibold hover:bg-rose-accent hover:text-canvas disabled:opacity-60 inline-flex items-center gap-1 whitespace-nowrap"
                                    >
                                      {isBusy && (
                                        <Loader2
                                          className="w-3.5 h-3.5 animate-spin"
                                          aria-hidden="true"
                                        />
                                      )}
                                      <span>Confirm</span>
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => startEditing(player)}
                                      aria-label={`Edit ${player.name}`}
                                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors"
                                    >
                                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => setConfirmRemoveId(player.id)}
                                      className="min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-medium text-ink-muted hover:text-rose-accent hover:bg-rose-bg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                                    >
                                      <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                      <span>Remove</span>
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          )}

                          {!isEditing && squaresExpanded && (
                            <ul className="mt-2 rounded-xl bg-canvas/75 border border-line divide-y divide-line overflow-hidden">
                              {player.guesses.map((guess, idx) => {
                                const sqStatus = getGuessStatus(guess);
                                const sqKey = `${player.id}:${idx}`;
                                const reviewKey = `sq:${sqKey}`;
                                const isSqExpanded = expandedReviewKey === reviewKey;
                                const sqBusy =
                                  claimBusyKey === sqKey || replacementBusyKey === sqKey;
                                const isReturningSq =
                                  returningClaimKey === sqKey ||
                                  returningReplacementKey === sqKey;
                                const hasText = guess.text.trim().length > 0;
                                const sqDate =
                                  sqStatus === 'confirmed'
                                    ? formatCrossedDate(guess.crossedDate)
                                    : sqStatus === 'pending'
                                      ? formatIsoTimestampDate(guess.claimedAt)
                                      : '';
                                const sqFlag = player.factCheckFlags?.find(
                                  (f) => f.squareId === guess.id,
                                );
                                return (
                                  <li key={guess.id} className="text-xs">
                                    <button
                                      type="button"
                                      disabled={!hasText}
                                      aria-expanded={hasText ? isSqExpanded : undefined}
                                      onClick={() => {
                                        if (!hasText) return;
                                        setExpandedReviewKey((prev) =>
                                          prev === reviewKey ? null : reviewKey,
                                        );
                                        if (returningClaimKey === sqKey) {
                                          setReturningClaimKey(null);
                                          setReturnReason('');
                                        }
                                        if (returningReplacementKey === sqKey) {
                                          setReturningReplacementKey(null);
                                          setReplacementReason('');
                                        }
                                      }}
                                      className={`w-full px-3 py-2.5 flex items-center justify-between gap-2.5 text-left transition-colors ${
                                        hasText ? 'hover:bg-surface-muted/60 cursor-pointer' : 'cursor-default'
                                      }`}
                                    >
                                      <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2 min-w-0">
                                          <span className="font-mono text-[11px] text-ink-subtle font-tabular shrink-0">
                                            {String(idx + 1).padStart(2, '0')}
                                          </span>
                                          <p
                                            className={`${
                                              isSqExpanded ? 'font-medium break-words' : 'truncate'
                                            } ${
                                              hasText
                                                ? sqStatus === 'confirmed'
                                                  ? 'text-ink-muted line-through decoration-gold/70'
                                                  : 'text-ink'
                                                : 'text-ink-subtle italic'
                                            }`}
                                          >
                                            {sqStatus === 'replacement_required'
                                              ? 'Replacement Required'
                                              : hasText
                                                ? guess.text
                                                : 'No prediction yet'}
                                          </p>
                                        </div>
                                        {sqStatus === 'replacement_required' && (
                                          <p className="pl-6 mt-0.5 text-[11px] text-amber-ink font-medium inline-flex items-center gap-1">
                                            <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                                            <span>Waiting for player replacement</span>
                                          </p>
                                        )}
                                        {sqStatus === 'replacement_pending' && (
                                          <p className="pl-6 mt-0.5 text-[11px] text-amber-ink font-medium inline-flex items-center gap-1">
                                            <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                                            <span>Replacement pending approval</span>
                                          </p>
                                        )}
                                        {sqStatus === 'pending' && (
                                          <p className="pl-6 mt-0.5 text-[11px] text-amber-ink inline-flex items-center gap-1">
                                            <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                                            <span>
                                              Pending{sqDate ? ` · ${sqDate}` : ''}
                                            </span>
                                          </p>
                                        )}
                                        {sqStatus === 'confirmed' && sqDate && (
                                          <p className="pl-6 mt-0.5 text-[11px] text-gold-bright">
                                            Confirmed {sqDate}
                                          </p>
                                        )}
                                        {sqFlag && (
                                          <div
                                            title={sqFlag.reason}
                                            className="ml-6 mt-1.5 rounded-lg bg-amber-bg/90 border border-amber-line/80 px-2 py-1 space-y-0.5"
                                          >
                                            <p className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-ink">
                                              <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                                              <span>Possibly already happened</span>
                                            </p>
                                            <p className="text-[10px] leading-snug text-amber-ink/85 break-words">
                                              {sqFlag.reason}
                                            </p>
                                          </div>
                                        )}
                                      </div>

                                      {hasText && (
                                        <ChevronDown
                                          className={`w-3.5 h-3.5 text-ink-subtle shrink-0 transition-transform ${
                                            isSqExpanded ? 'rotate-180 text-gold-bright' : ''
                                          }`}
                                          aria-hidden="true"
                                        />
                                      )}
                                    </button>

                                    {hasText && isSqExpanded && (
                                      <div className="px-3 pb-3 pt-2 border-t border-line/70 bg-surface/65 space-y-2">
                                        {isReturningSq ? (
                                          <form
                                            onSubmit={(e) => {
                                              e.preventDefault();
                                              if (sqStatus === 'replacement_pending') {
                                                void handleRejectReplacement(
                                                  player,
                                                  idx,
                                                  replacementReason,
                                                );
                                              } else {
                                                void handleReturnSquare(
                                                  player,
                                                  idx,
                                                  returnReason,
                                                );
                                              }
                                            }}
                                            className="space-y-2"
                                          >
                                            <div className="flex flex-wrap items-center gap-1.5">
                                              {QUICK_REJECT_REASONS.map((preset) => {
                                                const activeVal =
                                                  sqStatus === 'replacement_pending'
                                                    ? replacementReason
                                                    : returnReason;
                                                return (
                                                  <button
                                                    key={preset}
                                                    type="button"
                                                    onClick={() =>
                                                      sqStatus === 'replacement_pending'
                                                        ? setReplacementReason(preset)
                                                        : setReturnReason(preset)
                                                    }
                                                    className={`px-2 py-0.5 rounded-md border text-[11px] font-medium transition-colors ${
                                                      activeVal.trim() === preset
                                                        ? 'bg-rose-bg border-rose-accent text-rose-accent'
                                                        : 'bg-canvas border-line-strong text-ink-muted hover:text-ink hover:border-rose-line'
                                                    }`}
                                                  >
                                                    {preset}
                                                  </button>
                                                );
                                              })}
                                            </div>
                                            <input
                                              type="text"
                                              autoFocus
                                              maxLength={LIMITS.CAPTAIN_NOTE_MAX}
                                              value={
                                                sqStatus === 'replacement_pending'
                                                  ? replacementReason
                                                  : returnReason
                                              }
                                              onChange={(e) => {
                                                const next = e.target.value.slice(
                                                  0,
                                                  LIMITS.CAPTAIN_NOTE_MAX,
                                                );
                                                if (sqStatus === 'replacement_pending') {
                                                  setReplacementReason(next);
                                                } else {
                                                  setReturnReason(next);
                                                }
                                              }}
                                              placeholder="Optional short reason note..."
                                              className="w-full min-h-[34px] px-2.5 py-1 rounded-lg bg-canvas border border-line-strong text-xs text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold"
                                            />
                                            <div className="flex items-center justify-end gap-2">
                                              <button
                                                type="button"
                                                disabled={sqBusy}
                                                onClick={() => {
                                                  setReturningClaimKey(null);
                                                  setReturningReplacementKey(null);
                                                  setReturnReason('');
                                                  setReplacementReason('');
                                                }}
                                                className="min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-medium text-ink-muted hover:text-ink"
                                              >
                                                Cancel
                                              </button>
                                              <button
                                                type="submit"
                                                disabled={sqBusy}
                                                className="min-h-[30px] px-3 py-1 rounded-lg bg-rose-bg border border-rose-line text-rose-accent text-[11px] font-semibold hover:bg-rose-accent hover:text-canvas disabled:opacity-60 inline-flex items-center gap-1"
                                              >
                                                {sqBusy && (
                                                  <Loader2
                                                    className="w-3 h-3 animate-spin"
                                                    aria-hidden="true"
                                                  />
                                                )}
                                                <span>Confirm Reject</span>
                                              </button>
                                            </div>
                                          </form>
                                        ) : (
                                          <>
                                            <div className="flex flex-wrap items-center gap-1.5">
                                              {sqStatus === 'replacement_pending' ? (
                                                <button
                                                  type="button"
                                                  disabled={sqBusy}
                                                  onClick={() =>
                                                    void handleApproveReplacement(player, idx)
                                                  }
                                                  className="min-h-[34px] px-3 py-1 rounded-lg bg-gold text-gold-ink text-[11px] font-semibold hover:bg-gold-hover disabled:opacity-60 inline-flex items-center gap-1 whitespace-nowrap"
                                                >
                                                  {sqBusy ? (
                                                    <Loader2
                                                      className="w-3 h-3 animate-spin"
                                                      aria-hidden="true"
                                                    />
                                                  ) : (
                                                    <Check className="w-3 h-3" aria-hidden="true" />
                                                  )}
                                                  <span>Approve</span>
                                                </button>
                                              ) : sqStatus !== 'confirmed' ? (
                                                <button
                                                  type="button"
                                                  disabled={sqBusy}
                                                  onClick={(e) =>
                                                    void handleConfirmSquare(
                                                      player,
                                                      idx,
                                                      e.currentTarget,
                                                    )
                                                  }
                                                  className="min-h-[34px] px-3 py-1 rounded-lg bg-gold text-gold-ink text-[11px] font-semibold hover:bg-gold-hover disabled:opacity-60 inline-flex items-center gap-1 whitespace-nowrap"
                                                >
                                                  {sqBusy ? (
                                                    <Loader2
                                                      className="w-3 h-3 animate-spin"
                                                      aria-hidden="true"
                                                    />
                                                  ) : (
                                                    <Check className="w-3 h-3" aria-hidden="true" />
                                                  )}
                                                  <span>Approve</span>
                                                </button>
                                              ) : null}

                                              <button
                                                type="button"
                                                disabled={sqBusy}
                                                onClick={() => {
                                                  if (sqStatus === 'replacement_pending') {
                                                    setReturningReplacementKey(sqKey);
                                                    setReplacementReason('');
                                                  } else {
                                                    setReturningClaimKey(sqKey);
                                                    setReturnReason('');
                                                  }
                                                }}
                                                className="min-h-[34px] px-3 py-1 rounded-lg bg-surface-muted border border-rose-line/70 text-rose-accent text-[11px] font-semibold hover:bg-rose-bg disabled:opacity-60 inline-flex items-center gap-1 whitespace-nowrap"
                                              >
                                                <Ban className="w-3 h-3" aria-hidden="true" />
                                                <span>
                                                  {sqStatus === 'confirmed' ? 'Reject Claim' : 'Reject'}
                                                </span>
                                              </button>

                                              <button
                                                type="button"
                                                disabled={sqBusy}
                                                onClick={() =>
                                                  void handleReferToTribunal(
                                                    player,
                                                    idx,
                                                    guess.text,
                                                    sqStatus === 'pending'
                                                      ? 'bingo_claim'
                                                      : 'card_challenge',
                                                  )
                                                }
                                                className="min-h-[34px] px-2.5 py-1 rounded-lg bg-canvas border border-line-strong text-ink-muted text-[11px] font-medium hover:text-gold-bright hover:border-gold/55 disabled:opacity-60 inline-flex items-center gap-1 whitespace-nowrap"
                                              >
                                                <Gavel className="w-3 h-3" aria-hidden="true" />
                                                <span>Send to Tribunal</span>
                                              </button>
                                            </div>

                                            {sqStatus !== 'confirmed' && (
                                              <div className="pt-0.5 flex items-center justify-end">
                                                {confirmForceReplaceKey === sqKey ? (
                                                  <div className="flex items-center gap-2">
                                                    <button
                                                      type="button"
                                                      disabled={sqBusy}
                                                      onClick={() => setConfirmForceReplaceKey(null)}
                                                      className="text-[11px] text-ink-subtle hover:text-ink"
                                                    >
                                                      Cancel
                                                    </button>
                                                    <button
                                                      type="button"
                                                      disabled={sqBusy}
                                                      onClick={() =>
                                                        void handleForceReplaceSquare(player, idx)
                                                      }
                                                      className="px-2 py-0.5 rounded-md bg-rose-accent text-canvas text-[11px] font-semibold hover:opacity-90 disabled:opacity-60 whitespace-nowrap"
                                                    >
                                                      Confirm Delete &amp; Replace
                                                    </button>
                                                  </div>
                                                ) : (
                                                  <button
                                                    type="button"
                                                    disabled={sqBusy}
                                                    onClick={() => setConfirmForceReplaceKey(sqKey)}
                                                    className="inline-flex items-center gap-1 text-[11px] text-ink-subtle hover:text-rose-accent transition-colors"
                                                  >
                                                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                                                    <span>Delete &amp; Force Replacement</span>
                                                  </button>
                                                )}
                                              </div>
                                            )}
                                          </>
                                        )}
                                      </div>
                                    )}
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Rejected Applications (Recovery & Cleanup) */}
              <div className="pt-5 border-t border-line">
                <h3 className="text-base font-semibold text-ink mb-1 font-tabular">
                  Rejected ({sortedRejected.length})
                </h3>
                <p className="text-xs text-ink-subtle mb-3">
                  Restore, edit, approve, or permanently delete declined applications.
                </p>
                {sortedRejected.length === 0 ? (
                  <p className="text-sm text-ink-subtle py-2">No rejected applications.</p>
                ) : (
                  <ul className="divide-y divide-line">
                    {sortedRejected.map((player) => {
                      const isBusy = busyId === player.id;
                      const confirming = confirmRemoveId === player.id;
                      const isEditing = editingId === player.id;
                      const isCoord = isCoordinatorPlayer(player);
                      const isSelf = isSelfRow(player);
                      return (
                        <li key={player.id} className="py-3.5 space-y-2.5">
                          {isEditing ? (
                            renderInlineEditor(player)
                          ) : (
                            <>
                              <div className="flex items-center gap-3 min-w-0">
                                <PlayerAvatar
                                  name={player.name}
                                  photoUrl={player.photoUrl}
                                  size="sm"
                                />
                                <div className="min-w-0 flex-1">
                                  <p className="text-sm font-semibold text-ink truncate">
                                    {player.name}
                                    {isSelf && (
                                      <span className="font-normal text-gold-bright"> (You)</span>
                                    )}
                                  </p>
                                  {player.email && (
                                    <p className="text-xs text-ink-subtle truncate">
                                      {player.email}
                                    </p>
                                  )}
                                </div>
                              </div>

                              <div className="pl-12 flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleStatusChange(player, 'approved')}
                                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  {isBusy && (
                                    <Loader2
                                      className="w-3 h-3 animate-spin"
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span>Approve</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleStatusChange(player, 'pending')}
                                  className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-surface-muted border border-line-strong text-ink text-xs font-medium hover:border-gold/50 disabled:opacity-60 transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                                  <span>Reset to Pending</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => startEditing(player)}
                                  className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-surface-muted border border-line-strong text-ink-muted text-xs font-medium hover:text-ink hover:border-gold/50 disabled:opacity-60 transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <Pencil className="w-3 h-3" aria-hidden="true" />
                                  <span>Edit</span>
                                </button>
                                {!isCoord &&
                                  (confirming ? (
                                    <>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => setConfirmRemoveId(null)}
                                        className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-medium text-ink-muted hover:text-ink hover:bg-surface-muted whitespace-nowrap"
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => void handleRemove(player)}
                                        className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-rose-bg border border-rose-line text-rose-accent text-xs font-semibold hover:bg-rose-accent hover:text-canvas disabled:opacity-60 whitespace-nowrap"
                                      >
                                        Delete permanently
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => setConfirmRemoveId(player.id)}
                                      className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-medium text-ink-muted hover:text-rose-accent hover:bg-rose-bg disabled:opacity-60 transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                                    >
                                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                                      <span>Delete</span>
                                    </button>
                                  ))}
                              </div>
                            </>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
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
                Approve all {bulkConfirmState.count} pending items? You can still review or dispute
                them individually later.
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
    </div>
  );
}
