import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Loader2,
  Lock,
  LockOpen,
  Pencil,
  Printer,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { LIMITS, type Player, type PlayerStatus, type Room } from '../types/bingo';
import {
  removePlayer,
  restoreCoordinatorPlayer,
  setPlayerBoardLocked,
  setPlayerStatus,
  setRoomLocked,
  updatePlayerProfile,
} from '../lib/bingoService';
import { formatFirestoreUserMessage } from '../lib/firebase';
import {
  buildInviteUrl,
  copyToClipboard,
  countCrossedOff,
  countWritten,
  isCoordinatorPlayer,
  isValidEmail,
  sortPlayersByNewest,
  sortPlayersForLeaderboard,
} from '../lib/utils';
import { PlayerAvatar } from './PlayerAvatar';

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
  suspendEscape = false,
  onClose,
  onUnlock,
  onLockPanel,
}: CoordinatorDrawerProps) {
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [togglingLock, setTogglingLock] = useState(false);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNote, setActionNote] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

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

  useEffect(() => {
    if (!open) {
      setPinInput('');
      setPinError(null);
      setActionError(null);
      setActionNote(null);
      setConfirmRemoveId(null);
      setEditingId(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open || suspendEscape) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, suspendEscape, onClose]);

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
    try {
      await setRoomLocked(room.code, !room.locked);
    } catch (err) {
      setActionError(formatFirestoreUserMessage(err));
    } finally {
      setTogglingLock(false);
    }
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
        aria-label="Close coordinator panel"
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
              <p className="text-xs text-ink-subtle font-tabular truncate mb-0.5">
                {room.name} · Room {room.code}
              </p>
              <h2
                id="coordinator-title"
                className="text-xl sm:text-2xl font-bold text-ink flex items-center gap-2"
              >
                {unlocked && (
                  <ShieldCheck className="w-5 h-5 text-gold shrink-0" aria-hidden="true" />
                )}
                <span>Coordinator</span>
              </h2>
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
                Unlock Coordinator Panel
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

              {/* Primary Coordinator Actions: Invite Link & Finish/Export A3 */}
              {(() => {
                const completedCount = approvedPlayers.filter(
                  (p) => countWritten(p.guesses) === LIMITS.GUESS_COUNT,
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
                              } all 6 predictions filled — ready to print.`
                            : `${completedCount}/${approvedPlayers.length} approved players have all 6 predictions filled · Export anytime.`}
                      </p>
                    </div>
                  </div>
                );
              })()}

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
                      : 'Players can edit their 6 predictions. Turn on to freeze text.'}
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
                                    {player.boardLocked && (
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-gold-soft border border-gold/55 text-[10px] font-semibold text-gold-bright leading-none whitespace-nowrap shrink-0">
                                        <Lock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                        <span>Locked</span>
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
                      return (
                        <li key={player.id} className="py-3.5">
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
                                    {player.boardLocked && (
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-gold-soft border border-gold/55 text-[10px] font-semibold text-gold-bright leading-none whitespace-nowrap shrink-0">
                                        <Lock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                        <span>Locked</span>
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs text-ink-subtle truncate font-tabular">
                                    {player.email ? `${player.email} · ` : ''}
                                    {!room.locked && !player.boardLocked && score === 0
                                      ? `${countWritten(player.guesses)}/6 filled`
                                      : `${score}/6 hit`}
                                  </p>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center sm:justify-end gap-1.5 shrink-0 pl-12 sm:pl-0">
                                {player.boardLocked && !confirming && (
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
                                    Coordinator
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
    </div>
  );
}
