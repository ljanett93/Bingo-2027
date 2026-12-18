import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Camera,
  Check,
  Clock,
  Copy,
  Loader2,
  Lock,
  Mail,
  Pencil,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { LIMITS, type Guess, type Player, type ProfileDraft, type Room } from '../types/bingo';
import { removePlayer, updatePlayerGuesses, updatePlayerPhoto } from '../lib/bingoService';
import { formatFirestoreUserMessage } from '../lib/firebase';
import {
  buildInviteUrl,
  buildMailtoUrl,
  buildPlayerUrl,
  copyToClipboard,
  countCrossedOff,
  countWritten,
  fireFullCardConfetti,
  fireSquareConfetti,
  getTodayIsoDate,
  isCoordinatorPlayer,
  isValidEmail,
  playStampChime,
  processProfileImage,
} from '../lib/utils';
import { BingoSquare } from './BingoSquare';
import { PlayerAvatar } from './PlayerAvatar';
import { ProfilePhotoPicker } from './ProfilePhotoPicker';

export type BoardWelcomeMode = 'none' | 'created' | 'joined';

interface BoardViewProps {
  room: Room;
  player: Player;
  welcomeMode: BoardWelcomeMode;
  restoredNotice: string | null;
  coordinatorUnlocked: boolean;
  onDismissRestored: () => void;
  onDismissWelcome: () => void;
  onOpenProfile: () => void;
  onOpenCoordinator: () => void;
  onPhotoSynced: (nextPhotoUrl: string | null) => void;
  onWithdrawn: () => void;
  onRestoreCoordinator: () => Promise<void>;
  onUpdateProfileAndReapply: (draft: ProfileDraft) => Promise<void>;
  onGoHome: () => void;
}

export function BoardView({
  room,
  player,
  welcomeMode,
  restoredNotice,
  coordinatorUnlocked,
  onDismissRestored,
  onDismissWelcome,
  onOpenProfile,
  onOpenCoordinator,
  onPhotoSynced,
  onWithdrawn,
  onRestoreCoordinator,
  onUpdateProfileAndReapply,
  onGoHome,
}: BoardViewProps) {
  const [savingIndex, setSavingIndex] = useState<number | null>(null);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [justStampedIndex, setJustStampedIndex] = useState<number | null>(null);
  const [saveNote, setSaveNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [restoring, setRestoring] = useState(false);

  // Rejected re-apply inline form state
  const [editingReapply, setEditingReapply] = useState(false);
  const [reapplyName, setReapplyName] = useState(player.name);
  const [reapplyEmail, setReapplyEmail] = useState(player.email);
  const [reapplyPhoto, setReapplyPhoto] = useState<string | null>(player.photoUrl);
  const [processingReapplyPhoto, setProcessingReapplyPhoto] = useState(false);
  const [reapplyPhotoError, setReapplyPhotoError] = useState<string | null>(null);
  const [reapplying, setReapplying] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isCoordinator = isCoordinatorPlayer(player);

  useEffect(() => {
    setConfirmWithdraw(false);
    if (!editingReapply) {
      setReapplyName(player.name);
      setReapplyEmail(player.email);
      setReapplyPhoto(player.photoUrl);
    }
  }, [player.id, player.status, player.name, player.email, player.photoUrl, editingReapply]);

  const handleWithdraw = async () => {
    setError(null);
    setWithdrawing(true);
    try {
      await removePlayer(room.code, player.id);
      setConfirmWithdraw(false);
      onWithdrawn();
    } catch (err) {
      setError(formatFirestoreUserMessage(err));
    } finally {
      setWithdrawing(false);
    }
  };

  const handleRestore = async () => {
    setError(null);
    setRestoring(true);
    try {
      await onRestoreCoordinator();
    } catch (err) {
      setError(formatFirestoreUserMessage(err));
    } finally {
      setRestoring(false);
    }
  };

  const handleReapplySubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedName = reapplyName.trim();
    const trimmedEmail = reapplyEmail.trim();
    if (!trimmedName) {
      setError('Enter your name.');
      return;
    }
    if (trimmedEmail && !isValidEmail(trimmedEmail)) {
      setError('Enter a valid email address, or leave it blank.');
      return;
    }
    setReapplying(true);
    try {
      await onUpdateProfileAndReapply({
        name: trimmedName,
        email: trimmedEmail,
        photoUrl: reapplyPhoto,
      });
      setEditingReapply(false);
    } catch (err) {
      setError(
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : formatFirestoreUserMessage(err),
      );
    } finally {
      setReapplying(false);
    }
  };

  if (player.status === 'rejected') {
    const canSelfRestore = coordinatorUnlocked || isCoordinator;

    return (
      <section className="max-w-lg mx-auto pt-4 sm:pt-8">
        <div className="bg-surface/95 backdrop-blur-sm border border-line rounded-3xl p-6 sm:p-8 animate-sheet-up">
          <div className="inline-flex items-center gap-2 text-sm font-medium text-rose-accent mb-3">
            <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Request declined</span>
          </div>
          <h2 className="text-2xl font-bold text-ink headline-balance mb-2">
            Your request wasn&apos;t approved
          </h2>
          <p className="text-sm text-ink-muted leading-relaxed mb-5">
            The coordinator for <strong className="font-semibold text-ink">{room.name}</strong>{' '}
            declined this request. You&apos;re not locked out — you can update your details and
            re-apply, or ask the coordinator to approve you.
          </p>

          {!editingReapply && (
            <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-canvas/85 border border-line mb-5">
              <PlayerAvatar name={player.name} photoUrl={player.photoUrl} size="md" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink truncate">{player.name}</p>
                <p className="text-xs text-ink-subtle truncate">
                  {player.email || 'No email added'}
                </p>
              </div>
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="mb-5 text-sm text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3.5 py-2.5"
            >
              {error}
            </p>
          )}

          {editingReapply ? (
            <form onSubmit={handleReapplySubmit} className="space-y-4" noValidate>
              <ProfilePhotoPicker
                name={reapplyName}
                photoUrl={reapplyPhoto}
                processing={processingReapplyPhoto}
                error={reapplyPhotoError}
                onProcessingChange={setProcessingReapplyPhoto}
                onChange={setReapplyPhoto}
                onError={setReapplyPhotoError}
              />
              <div>
                <label
                  htmlFor="reapply-name"
                  className="block text-sm font-medium text-ink mb-1.5"
                >
                  Your Name
                </label>
                <input
                  id="reapply-name"
                  type="text"
                  required
                  autoFocus
                  maxLength={LIMITS.PLAYER_NAME_MAX}
                  value={reapplyName}
                  onChange={(e) => setReapplyName(e.target.value)}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-canvas border border-line-strong text-sm text-ink focus:outline-none focus:border-gold"
                />
              </div>
              <div>
                <label
                  htmlFor="reapply-email"
                  className="block text-sm font-medium text-ink mb-1.5"
                >
                  Email (optional — to save your return link)
                </label>
                <input
                  id="reapply-email"
                  type="email"
                  maxLength={LIMITS.PLAYER_EMAIL_MAX}
                  value={reapplyEmail}
                  onChange={(e) => setReapplyEmail(e.target.value)}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-canvas border border-line-strong text-sm text-ink focus:outline-none focus:border-gold"
                />
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <button
                  type="submit"
                  disabled={reapplying || processingReapplyPhoto}
                  className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  {reapplying && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  <span>{reapplying ? 'Submitting...' : 'Save & Re-apply'}</span>
                </button>
                <button
                  type="button"
                  disabled={reapplying}
                  onClick={() => {
                    setReapplyName(player.name);
                    setReapplyEmail(player.email);
                    setReapplyPhoto(player.photoUrl);
                    setReapplyPhotoError(null);
                    setError(null);
                    setEditingReapply(false);
                  }}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-surface-muted border border-line-strong text-ink text-sm font-medium hover:border-gold/50 transition-colors whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-3">
              {canSelfRestore && (
                <button
                  type="button"
                  disabled={restoring || withdrawing}
                  onClick={handleRestore}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  {restoring ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    {restoring ? 'Restoring...' : 'Restore My Coordinator Access'}
                  </span>
                </button>
              )}

              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  disabled={restoring || withdrawing}
                  onClick={() => {
                    setReapplyName(player.name);
                    setReapplyEmail(player.email);
                    setReapplyPhoto(player.photoUrl);
                    setError(null);
                    setEditingReapply(true);
                  }}
                  className={`flex-1 min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap ${
                    canSelfRestore
                      ? 'bg-surface-muted border border-line-strong text-ink hover:border-gold/60'
                      : 'bg-gold text-gold-ink hover:bg-gold-hover'
                  }`}
                >
                  <Pencil className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Edit &amp; Re-apply</span>
                </button>
                <button
                  type="button"
                  onClick={onGoHome}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-surface-muted border border-line-strong text-ink text-sm font-medium hover:border-gold/50 transition-colors whitespace-nowrap"
                >
                  Back to Home
                </button>
              </div>

              {!isCoordinator && (
                <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
                  {confirmWithdraw ? (
                    <div className="w-full rounded-xl bg-rose-bg/80 border border-rose-line px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-rose-accent">
                        Remove this declined request?
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={withdrawing}
                          onClick={() => setConfirmWithdraw(false)}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium text-ink-muted hover:text-ink"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={withdrawing}
                          onClick={handleWithdraw}
                          className="min-h-[34px] px-3 py-1 rounded-lg bg-rose-accent text-canvas text-xs font-semibold hover:opacity-90 disabled:opacity-60 inline-flex items-center gap-1"
                        >
                          {withdrawing && (
                            <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                          )}
                          <span>Confirm</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmWithdraw(true)}
                      className="text-xs font-medium text-ink-subtle hover:text-rose-accent transition-colors"
                    >
                      Withdraw request
                    </button>
                  )}
                </div>
              )}

              {!coordinatorUnlocked && (
                <p className="pt-3 border-t border-line text-xs text-ink-subtle">
                  Are you the group coordinator?{' '}
                  <button
                    type="button"
                    onClick={onOpenCoordinator}
                    className="text-gold-bright font-medium hover:underline"
                  >
                    Unlock with your 4-digit PIN
                  </button>
                </p>
              )}
            </div>
          )}
        </div>
      </section>
    );
  }

  const crossedCount = countCrossedOff(player.guesses);
  const writtenCount = countWritten(player.guesses);
  const hasEmail = player.email.trim().length > 0;
  const inviteUrl = buildInviteUrl(room.code);
  const personalUrl = buildPlayerUrl(room.code, player.id);
  const mailtoUrl = hasEmail
    ? buildMailtoUrl({
        email: player.email,
        groupName: room.name,
        roomCode: room.code,
        personalUrl,
        guesses: player.guesses,
      })
    : null;

  const flashSaved = (label: string) => {
    setSaveNote(label);
    window.setTimeout(() => {
      setSaveNote((prev) => (prev === label ? null : prev));
    }, 2200);
  };

  const persistGuesses = async (index: number, nextGuesses: Guess[], note: string) => {
    setSavingIndex(index);
    setError(null);
    try {
      await updatePlayerGuesses(room.code, player.id, nextGuesses);
      flashSaved(note);
    } catch (err) {
      setError(formatFirestoreUserMessage(err));
    } finally {
      setSavingIndex((prev) => (prev === index ? null : prev));
    }
  };

  const handlePhotoChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setSavingPhoto(true);
    try {
      const dataUrl = await processProfileImage(file);
      await updatePlayerPhoto(room.code, player.id, dataUrl);
      onPhotoSynced(dataUrl);
      flashSaved('Photo saved');
    } catch (err) {
      setError(err instanceof Error ? err.message : formatFirestoreUserMessage(err));
    } finally {
      setSavingPhoto(false);
    }
  };

  const handleRemovePhoto = async () => {
    setError(null);
    setSavingPhoto(true);
    try {
      await updatePlayerPhoto(room.code, player.id, null);
      onPhotoSynced(null);
      flashSaved('Photo removed');
    } catch (err) {
      setError(formatFirestoreUserMessage(err));
    } finally {
      setSavingPhoto(false);
    }
  };

  const handleSaveText = (index: number, nextText: string) => {
    if (room.locked) return;
    const current = player.guesses[index];
    if (!current || current.text === nextText) return;

    const cleared = nextText.trim().length === 0;
    const nextGuesses = player.guesses.map((g, i) =>
      i === index
        ? {
            ...g,
            text: nextText,
            crossedOff: cleared ? false : g.crossedOff,
            crossedDate: cleared ? null : g.crossedDate,
          }
        : g,
    );
    void persistGuesses(index, nextGuesses, 'Saved');
  };

  const handleToggleBingo = (index: number, buttonEl: HTMLElement | null) => {
    const current = player.guesses[index];
    if (!current) return;
    const marking = !current.crossedOff;
    if (marking && current.text.trim().length === 0) return;

    const nextGuesses = player.guesses.map((g, i) =>
      i === index
        ? {
            ...g,
            crossedOff: marking,
            crossedDate: marking ? getTodayIsoDate() : null,
          }
        : g,
    );

    if (marking) {
      const nextTotal = countCrossedOff(nextGuesses);
      const isFullCard = nextTotal === 6;
      setJustStampedIndex(index);
      window.setTimeout(() => {
        setJustStampedIndex((prev) => (prev === index ? null : prev));
      }, 450);
      fireSquareConfetti(buttonEl);
      if (isFullCard) {
        window.setTimeout(() => fireFullCardConfetti(), 160);
      }
      playStampChime(isFullCard);
    }

    void persistGuesses(index, nextGuesses, marking ? 'Bingo marked' : 'Updated');
  };

  const handleCopyPersonalLink = async () => {
    const ok = await copyToClipboard(personalUrl);
    if (ok) {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2400);
    }
  };

  const handleCopyInviteLink = async () => {
    const ok = await copyToClipboard(inviteUrl);
    if (ok) {
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 2400);
    }
  };

  return (
    <section aria-label="Your 2027 Bingo board">
      {/* Coordinator auto-restored notice */}
      {restoredNotice && (
        <div
          role="status"
          className="mb-5 rounded-xl bg-pine-soft border border-pine-line px-4 py-3 text-pine-ink text-sm flex items-start justify-between gap-3 animate-sheet-up"
        >
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-snug">{restoredNotice}</p>
          </div>
          <button
            type="button"
            onClick={onDismissRestored}
            aria-label="Dismiss notice"
            className="text-pine-ink/80 hover:text-pine-ink shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Group-created welcome banner with shareable invite link */}
      {welcomeMode === 'created' && (
        <div
          role="region"
          aria-label="Share your new group invite link"
          className="mb-5 rounded-2xl bg-surface/95 backdrop-blur-sm border border-gold/55 p-4 sm:p-5 animate-sheet-up"
        >
          <div className="flex items-start justify-between gap-3 mb-2">
            <div>
              <p className="text-xs font-medium text-gold-bright font-tabular mb-0.5">
                Group ready · Code {room.code}
              </p>
              <h2 className="text-base sm:text-lg font-semibold text-ink">
                Share this link to invite your group
              </h2>
            </div>
            <button
              type="button"
              onClick={onDismissWelcome}
              aria-label="Dismiss invite link banner"
              className="min-h-[36px] min-w-[36px] -mr-1.5 -mt-1.5 flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <p className="text-xs sm:text-sm text-ink-muted leading-snug mb-3">
            Your board is already approved and Coordinator access is unlocked on this device.
          </p>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-canvas border border-line font-mono text-xs text-ink truncate">
              {inviteUrl}
            </div>
            <button
              type="button"
              onClick={handleCopyInviteLink}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
            >
              {copiedInvite ? (
                <>
                  <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Invite Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Copy Group Invite Link</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Immediate personal return link banner shown right after joining */}
      {welcomeMode === 'joined' && (
        <div
          role="region"
          aria-label="Your personal return link"
          className="mb-5 rounded-2xl bg-surface/95 backdrop-blur-sm border border-gold/55 p-4 sm:p-5 animate-sheet-up"
        >
          <div className="flex items-start justify-between gap-3 mb-2">
            <h2 className="text-base sm:text-lg font-semibold text-gold-bright">
              Save your personal return link
            </h2>
            <button
              type="button"
              onClick={onDismissWelcome}
              aria-label="Dismiss return link banner"
              className="min-h-[36px] min-w-[36px] -mr-1.5 -mt-1.5 flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <p className="text-xs sm:text-sm text-ink-muted leading-snug mb-3">
            Use this link anytime to jump straight back to your board.
          </p>
          <div className="px-3 py-2 rounded-xl bg-canvas border border-line font-mono text-xs text-ink break-all mb-3">
            {personalUrl}
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <button
              type="button"
              onClick={handleCopyPersonalLink}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              {copiedLink ? (
                <>
                  <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Link Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Copy My Personal Link</span>
                </>
              )}
            </button>
            {mailtoUrl && (
              <a
                href={mailtoUrl}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-surface-muted border border-line-strong text-ink text-sm font-semibold hover:border-gold/55 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <Mail className="w-4 h-4 shrink-0 text-gold-bright" aria-hidden="true" />
                <span>Email My Card to Myself</span>
              </a>
            )}
          </div>
        </div>
      )}

      {/* Subtle amber approval gate banner with edit & withdraw controls */}
      {player.status === 'pending' && (
        <div
          role="status"
          className="mb-6 rounded-xl bg-amber-bg/95 border border-amber-line px-4 py-3 text-amber-ink text-sm space-y-2.5"
        >
          <div className="flex items-start gap-2.5">
            <Clock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-snug">
              Waiting for coordinator approval — your board will appear on the group wall once
              approved.
            </p>
          </div>
          <div className="pl-6 flex flex-wrap items-center gap-x-4 gap-y-2">
            {(coordinatorUnlocked || isCoordinator) && (
              <button
                type="button"
                disabled={restoring}
                onClick={handleRestore}
                className="text-xs font-semibold text-gold-bright hover:underline inline-flex items-center gap-1 whitespace-nowrap"
              >
                {restoring && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}
                <span>Approve as Coordinator</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenProfile}
              className="text-xs font-semibold text-amber-ink underline underline-offset-2 hover:text-ink whitespace-nowrap"
            >
              Edit details
            </button>
            {!isCoordinator &&
              (confirmWithdraw ? (
                <span className="inline-flex items-center gap-2 text-xs">
                  <span className="text-amber-ink/90">Withdraw request?</span>
                  <button
                    type="button"
                    disabled={withdrawing}
                    onClick={() => setConfirmWithdraw(false)}
                    className="font-medium text-ink-muted hover:text-ink"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={withdrawing}
                    onClick={handleWithdraw}
                    className="font-semibold text-rose-accent hover:underline inline-flex items-center gap-1"
                  >
                    {withdrawing && (
                      <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                    )}
                    <span>Confirm</span>
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmWithdraw(true)}
                  className="text-xs font-medium text-amber-ink/85 hover:text-rose-accent transition-colors whitespace-nowrap"
                >
                  Withdraw request
                </button>
              ))}
          </div>
        </div>
      )}

      {/* Board header bar with editable circular avatar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-6 mb-6 border-b border-line">
        <div className="flex items-center gap-4 min-w-0">
          <div className="relative shrink-0">
            <button
              type="button"
              disabled={savingPhoto}
              onClick={() => fileInputRef.current?.click()}
              aria-label={player.photoUrl ? 'Change profile photo' : 'Add profile photo'}
              title={player.photoUrl ? 'Change profile photo' : 'Add profile photo'}
              className="relative rounded-full focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-gold block"
            >
              <PlayerAvatar name={player.name} photoUrl={player.photoUrl} size="lg" />
              <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-gold text-gold-ink border-2 border-canvas flex items-center justify-center">
                {savingPhoto ? (
                  <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                ) : (
                  <Camera className="w-3 h-3" aria-hidden="true" />
                )}
              </span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handlePhotoChange}
              className="sr-only"
            />
          </div>

          <div className="min-w-0">
            <p className="text-xs sm:text-sm text-ink-subtle font-tabular truncate mb-0.5">
              {room.name} · Room {room.code}
              {isCoordinator && <span className="text-gold-bright"> · Coordinator</span>}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-ink headline-balance truncate">
              {player.name}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm text-ink-muted font-tabular">
              <span
                className={
                  crossedCount === 6
                    ? 'text-gold-bright font-semibold'
                    : 'text-ink font-medium'
                }
              >
                {crossedCount}/6 crossed off
              </span>
              <span aria-hidden="true">·</span>
              <span>{writtenCount}/6 written</span>
              {room.locked && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-rose-accent">
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Locked</span>
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onOpenProfile}
                className="text-gold-bright/90 hover:text-gold-bright transition-colors inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Pencil className="w-3 h-3" aria-hidden="true" />
                <span>Edit Profile</span>
              </button>
              {player.photoUrl && !savingPhoto && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={handleRemovePhoto}
                    className="text-ink-subtle hover:text-rose-accent transition-colors whitespace-nowrap"
                  >
                    Remove photo
                  </button>
                </>
              )}
              {saveNote && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-gold-bright font-medium" role="status">
                    {saveNote}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleCopyPersonalLink}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            {copiedLink ? (
              <>
                <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Link Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Copy My Personal Link</span>
              </>
            )}
          </button>
          {mailtoUrl && (
            <a
              href={mailtoUrl}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-surface/90 border border-line-strong text-ink text-sm font-semibold hover:bg-surface-muted hover:border-gold/55 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <Mail className="w-4 h-4 shrink-0 text-gold-bright" aria-hidden="true" />
              <span>Email My Card to Myself</span>
            </a>
          )}
        </div>
      </div>

      {/* 6-segment progress indicator */}
      <div className="grid grid-cols-6 gap-1.5 mb-6" aria-hidden="true">
        {player.guesses.map((g) => (
          <div
            key={g.id}
            className={`h-1.5 rounded-full transition-colors ${
              g.crossedOff
                ? 'bg-gold'
                : g.text.trim().length > 0
                  ? 'bg-line-strong'
                  : 'bg-line'
            }`}
          />
        ))}
      </div>

      {crossedCount === 6 && (
        <div
          role="status"
          className="mb-6 rounded-xl bg-gold-soft border border-gold/65 px-4 py-3 text-gold-bright text-sm font-medium"
        >
          Full card! Every single one of your 2027 predictions came true. Slàinte mhath!
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="mb-6 text-sm text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-4 py-3"
        >
          {error}
        </p>
      )}

      {/* 2x3 on mobile, 3x2 on desktop */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-5">
        {player.guesses.map((guess, idx) => (
          <BingoSquare
            key={guess.id}
            index={idx}
            guess={guess}
            locked={room.locked}
            saving={savingIndex === idx}
            justStamped={justStampedIndex === idx}
            onSaveText={handleSaveText}
            onToggleBingo={handleToggleBingo}
          />
        ))}
      </div>

      <p className="mt-6 text-xs sm:text-sm text-ink-subtle">
        {room.locked
          ? 'Predictions are locked. You can still tap Mark Bingo whenever one happens.'
          : 'Tap any square to write or edit a prediction. Saves automatically when you tap Save or step away.'}
      </p>
    </section>
  );
}
