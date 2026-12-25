import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Loader2,
  Lock,
  LockOpen,
  Pencil,
  Printer,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { LIMITS, type Player, type PlayerStatus, type Room } from '../types/bingo';
import {
  confirmBingoSquare,
  removePlayer,
  restoreCoordinatorPlayer,
  returnSquareToOpen,
  setPlayerBoardLocked,
  setPlayerStatus,
  setRoomLocked,
  setRoomRevealBoardsEarly,
  updatePlayerProfile,
  updateRoomSquareCount,
} from '../lib/bingoService';
import { formatFirestoreUserMessage } from '../lib/firebase';
import {
  buildInviteUrl,
  collectPendingBingoClaims,
  copyToClipboard,
  countCrossedOff,
  countPendingSquares,
  countWritten,
  fireFullCardConfetti,
  fireSquareConfetti,
  formatCrossedDate,
  formatIsoTimestampDate,
  getGuessStatus,
  getPlayerBoardStatus,
  getRoomWallRevealState,
  isCoordinatorPlayer,
  isValidEmail,
  normalizeSquareCount,
  playStampChime,
  sortPlayersByNewest,
  sortPlayersForLeaderboard,
  type PendingBingoClaim,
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
  currentPlayerId: string | null;
  currentUserId: string | null;
  currentProfileEmail: string;
  canPromoteCoordinator: boolean;
  onOpenPlayerBoard: (playerId: string) => void;
  onStartExportA3: () => void;
  onCelebrate: (message: string) => void;
  suspendEscape?: boolean;
  onClose: () => void;
  onUnlock: () => void;
  onLockPanel: () => void;
}

export function CoordinatorDrawer({
  open,
  room,
  unlocked,
  pendingPlayers,
  approvedPlayers,
  rejectedPlayers,
  currentPlayerId,
  currentUserId,
  currentProfileEmail,
  canPromoteCoordinator,
  onOpenPlayerBoard,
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
  const [expandedSquaresId, setExpandedSquaresId] = useState<string | null>(null);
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

  const allKnownPlayers = useMemo(
    () => [...approvedPlayers, ...pendingPlayers, ...rejectedPlayers],
    [approvedPlayers, pendingPlayers, rejectedPlayers],
  );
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
      setExpandedSquaresId(null);
      setConfirmTrimOpen(false);
      setRejectTarget(null);
      setBoardSizeDraft(squareCount);
    }
  }, [open, squareCount]);

  useEffect(() => {
    setBoardSizeDraft(squareCount);
    setConfirmTrimOpen(false);
  }, [squareCount, boardSizeLocked]);

  useEffect(() => {
    if (!open || suspendEscape || rejectTarget !== null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, suspendEscape, rejectTarget, onClose]);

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

  const handleStatusChange = async (player: Player, nextStatus: PlayerStatus) => {
    if (nextStatus === 'rejected' && isSelfRow(player)) return;
    setBusyId(player.id);
    setActionError(null);
    setConfirmRemoveId(null);
    try {
      if (
        nextStatus === 'approved' &&
        isSelfRow(player) &&
        (canPromoteCoordinator || isCoordinatorPlayer(player))
      ) {
        await restoreCoordinatorPlayer(room.code, player.id, true);
      } else {
        await setPlayerStatus(room.code, player.id, nextStatus);
      }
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

              {/* Pending Bingo Claims Queue */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h3 className="text-base font-semibold text-ink font-tabular flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-gold shrink-0" aria-hidden="true" />
                    <span>Pending Bingo Claims ({pendingClaims.length})</span>
                  </h3>
                </div>
                {pendingClaims.length === 0 ? (
                  <p className="text-sm text-ink-subtle py-1.5">
                    No pending bingo claims right now.
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {pendingClaims.map((claim: PendingBingoClaim) => {
                      const claimKey = `${claim.player.id}:${claim.squareIndex}`;
                      const isBusy = claimBusyKey === claimKey;
                      const isReturning = returningClaimKey === claimKey;
                      const claimedDate = formatIsoTimestampDate(claim.guess.claimedAt);
                      const sqNum = String(claim.squareIndex + 1).padStart(2, '0');
                      const isSelf = isSelfRow(claim.player);

                      return (
                        <li
                          key={claimKey}
                          className="rounded-2xl bg-amber-bg/75 border border-amber-line/85 p-3.5 sm:p-4 space-y-3"
                        >
                          <div className="flex items-start gap-3">
                            <PlayerAvatar
                              name={claim.player.name}
                              photoUrl={claim.player.photoUrl}
                              size="sm"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                                <p className="text-sm font-semibold text-ink truncate">
                                  {claim.player.name}
                                  {isSelf && (
                                    <span className="font-normal text-gold-bright"> (You)</span>
                                  )}
                                </p>
                                <span className="text-[11px] font-tabular text-amber-ink/90 whitespace-nowrap">
                                  Square {sqNum}
                                  {claimedDate ? ` · ${claimedDate}` : ''}
                                </span>
                              </div>
                              <p className="mt-1 text-sm text-ink leading-snug font-medium break-words">
                                {claim.guess.text}
                              </p>
                              {claim.guess.proofNote && (
                                <p className="mt-1.5 rounded-lg bg-canvas/75 border border-line px-2.5 py-1.5 text-xs text-ink-muted leading-snug">
                                  <span className="font-medium text-ink-subtle">Proof: </span>
                                  <NoteText text={claim.guess.proofNote} />
                                </p>
                              )}
                              {claim.player.status === 'pending' && (
                                <p className="mt-1 text-[11px] text-amber-ink/80">
                                  Note: Player is still waiting for join approval.
                                </p>
                              )}
                            </div>
                          </div>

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
                              className="space-y-2 pt-1 border-t border-amber-line/40"
                            >
                              <input
                                type="text"
                                autoFocus
                                maxLength={LIMITS.CAPTAIN_NOTE_MAX}
                                value={returnReason}
                                onChange={(e) =>
                                  setReturnReason(e.target.value.slice(0, LIMITS.CAPTAIN_NOTE_MAX))
                                }
                                placeholder="Optional reason note for player..."
                                aria-label="Optional reason note for returning claim"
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
                                  className="min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium text-ink-muted hover:text-ink hover:bg-surface-muted whitespace-nowrap"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="submit"
                                  disabled={isBusy}
                                  className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-surface-muted border border-rose-line text-rose-accent text-xs font-semibold hover:bg-rose-accent hover:text-canvas disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
                                >
                                  {isBusy && (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                  )}
                                  <span>Send Back</span>
                                </button>
                              </div>
                            </form>
                          ) : (
                            <div className="flex items-center gap-2 pl-0 sm:pl-12">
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
                                <span>Confirm Bingo</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setReturningClaimKey(claimKey);
                                  setReturnReason('');
                                  setActionError(null);
                                }}
                                className="flex-1 sm:flex-none min-h-[38px] px-3.5 py-1.5 rounded-xl bg-surface-muted border border-line-strong text-ink text-xs font-semibold hover:border-rose-line hover:text-rose-accent disabled:opacity-60 transition-colors whitespace-nowrap"
                              >
                                Not Yet
                              </button>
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

              {/* Pending Requests */}
              <div className="pt-5 border-t border-line">
                <h3 className="text-base font-semibold text-ink mb-3 font-tabular">
                  Pending Requests ({sortedPending.length})
                </h3>
                {sortedPending.length === 0 ? (
                  <p className="text-sm text-ink-subtle py-2">
                    No pending requests right now.
                  </p>
                ) : (
                  <ul className="divide-y divide-line">
                    {sortedPending.map((player) => {
                      const isBusy = busyId === player.id;
                      const isSelf = isSelfRow(player);
                      const isEditing = editingId === player.id;
                      return (
                        <li key={player.id} className="py-3.5 space-y-2.5">
                          {isEditing ? (
                            renderInlineEditor(player)
                          ) : (
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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
                                      {isSelf && (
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
                                    {(player.factCheckFlags?.length ?? 0) > 0 && (
                                      <span
                                        title="Flagged as possibly already happened — review or unlock their board"
                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-bg border border-amber-line text-[10px] font-semibold text-amber-ink leading-none whitespace-nowrap shrink-0"
                                      >
                                        <AlertTriangle className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                        <span>{player.factCheckFlags?.length} flagged</span>
                                      </span>
                                    )}
                                  </div>
                                  {player.email && (
                                    <p className="text-xs text-ink-subtle truncate">
                                      {player.email}
                                    </p>
                                  )}
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 shrink-0 pl-12 sm:pl-0">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleStatusChange(player, 'approved')}
                                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                                >
                                  {isBusy && (
                                    <Loader2
                                      className="w-3.5 h-3.5 animate-spin"
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span>Approve</span>
                                </button>
                                {player.boardLocked && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleUnlockBoard(player)}
                                      aria-label={`Unlock ${player.name}'s board`}
                                      className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-surface-muted border border-gold/50 text-gold-bright text-xs font-medium hover:bg-gold-soft hover:border-gold disabled:opacity-60 transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                                    >
                                      <LockOpen className="w-3 h-3 shrink-0" aria-hidden="true" />
                                      <span>Unlock</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => {
                                        setActionError(null);
                                        setActionNote(null);
                                        setRejectTarget(player);
                                      }}
                                      aria-label={`Reject ${player.name}'s board`}
                                      className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-rose-bg/85 border border-rose-line text-rose-accent text-xs font-semibold hover:bg-rose-accent hover:text-canvas disabled:opacity-60 transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                                    >
                                      <Ban className="w-3 h-3 shrink-0" aria-hidden="true" />
                                      <span>Reject Board</span>
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => startEditing(player)}
                                  aria-label={`Edit ${player.name}`}
                                  className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-surface-muted border border-line-strong text-ink-muted text-xs font-medium hover:text-ink hover:border-gold/50 disabled:opacity-60 transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <Pencil className="w-3 h-3" aria-hidden="true" />
                                  <span>Edit</span>
                                </button>
                                {!isSelf && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleStatusChange(player, 'rejected')}
                                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-surface-muted border border-line-strong text-ink-muted text-xs font-semibold hover:border-rose-line hover:text-rose-accent hover:bg-rose-bg disabled:opacity-60 transition-colors whitespace-nowrap"
                                  >
                                    Reject
                                  </button>
                                )}
                              </div>
                            </div>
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
                                const sqBusy = claimBusyKey === sqKey;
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
                                  <li
                                    key={guess.id}
                                    className="px-3 py-2.5 flex items-center justify-between gap-2.5 text-xs"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-2 min-w-0">
                                        <span className="font-mono text-[11px] text-ink-subtle font-tabular shrink-0">
                                          {String(idx + 1).padStart(2, '0')}
                                        </span>
                                        <p
                                          className={`truncate ${
                                            hasText
                                              ? sqStatus === 'confirmed'
                                                ? 'text-ink-muted line-through decoration-gold/70'
                                                : 'text-ink'
                                              : 'text-ink-subtle italic'
                                          }`}
                                        >
                                          {hasText ? guess.text : 'No prediction yet'}
                                        </p>
                                      </div>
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
                                      <div className="shrink-0">
                                        {sqStatus === 'confirmed' ? (
                                          <button
                                            type="button"
                                            disabled={sqBusy}
                                            onClick={() => void handleReturnSquare(player, idx)}
                                            className="min-h-[32px] px-2.5 py-1 rounded-lg bg-surface-muted border border-gold-line/70 text-gold-bright text-[11px] font-semibold hover:bg-canvas disabled:opacity-60 inline-flex items-center gap-1 whitespace-nowrap"
                                          >
                                            {sqBusy ? (
                                              <Loader2
                                                className="w-3 h-3 animate-spin"
                                                aria-hidden="true"
                                              />
                                            ) : (
                                              <RotateCcw className="w-3 h-3" aria-hidden="true" />
                                            )}
                                            <span>Unconfirm</span>
                                          </button>
                                        ) : (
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
                                            className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-semibold disabled:opacity-60 inline-flex items-center gap-1 whitespace-nowrap ${
                                              sqStatus === 'pending'
                                                ? 'bg-gold text-gold-ink hover:bg-gold-hover'
                                                : 'bg-gold/15 border border-gold/55 text-gold-bright hover:bg-gold hover:text-gold-ink'
                                            }`}
                                          >
                                            {sqBusy ? (
                                              <Loader2
                                                className="w-3 h-3 animate-spin"
                                                aria-hidden="true"
                                              />
                                            ) : (
                                              <Check className="w-3 h-3" aria-hidden="true" />
                                            )}
                                            <span>Confirm</span>
                                          </button>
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
    </div>
  );
}
