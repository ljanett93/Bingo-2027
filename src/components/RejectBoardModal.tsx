import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Ban, Check, Loader2, Mail, X } from 'lucide-react';
import { LIMITS, type Player, type Room } from '../types/bingo';
import { rejectPlayerBoard } from '../lib/bingoService';
import { formatFirestoreUserMessage } from '../lib/firebase';
import { buildPlayerUrl, buildRejectionMailtoUrl } from '../lib/utils';

interface RejectBoardModalProps {
  open: boolean;
  room: Room;
  player: Player | null;
  onClose: () => void;
  onRejected: (player: Player, reason: string) => void;
}

type EmailOutcome = 'none' | 'sent' | 'fallback';

export function RejectBoardModal({
  open,
  room,
  player,
  onClose,
  onRejected,
}: RejectBoardModalProps) {
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [submittedReason, setSubmittedReason] = useState('');
  const [emailOutcome, setEmailOutcome] = useState<EmailOutcome>('none');

  useEffect(() => {
    if (open) {
      setReason('');
      setSubmitting(false);
      setError(null);
      setDone(false);
      setSubmittedReason('');
      setEmailOutcome('none');
    }
  }, [open, player?.id]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, submitting, onClose]);

  if (!open || !player || typeof document === 'undefined') return null;

  const trimmedEmail = player.email.trim();
  const hasEmail = trimmedEmail.length > 0;
  const returnUrl = buildPlayerUrl(room.code, player.id);
  const mailtoUrl = hasEmail
    ? buildRejectionMailtoUrl({
        email: trimmedEmail,
        name: player.name,
        roomName: room.name,
        roomCode: room.code,
        reason: submittedReason || reason.trim(),
        returnUrl,
      })
    : null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const cleanReason = reason.trim();
    if (!cleanReason) {
      setError('Add a short reason so they know what to fix.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const savedReason = await rejectPlayerBoard(room.code, player.id, cleanReason, player.name);
      setSubmittedReason(savedReason);
      onRejected(player, savedReason);

      if (!hasEmail) {
        setEmailOutcome('none');
        setDone(true);
        return;
      }

      try {
        const res = await fetch('/api/send-rejection-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            to: trimmedEmail,
            name: player.name,
            roomName: room.name,
            roomCode: room.code,
            reason: savedReason,
            returnUrl,
          }),
        });
        if (res.ok) {
          const payload = (await res.json()) as { sent?: boolean };
          setEmailOutcome(payload?.sent === true ? 'sent' : 'fallback');
        } else {
          setEmailOutcome('fallback');
        }
      } catch {
        setEmailOutcome('fallback');
      }
      setDone(true);
    } catch (err) {
      const message =
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : formatFirestoreUserMessage(err);
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reject-board-title"
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 print:hidden"
    >
      <button
        type="button"
        aria-label="Cancel rejecting board"
        disabled={submitting}
        onClick={onClose}
        className="absolute inset-0 bg-black/75 backdrop-blur-xs"
      />
      <div className="relative w-full sm:max-w-md max-h-[92dvh] bg-surface border border-rose-line/85 rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden animate-sheet-up">
        <div className="px-5 sm:px-6 pt-3 sm:pt-5 pb-4 border-b border-line shrink-0">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-line-strong mx-auto mb-3"
          />
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs text-rose-accent truncate mb-0.5">{room.name}</p>
              <h2
                id="reject-board-title"
                className="text-xl font-bold text-ink flex items-center gap-2 headline-balance"
              >
                <Ban className="w-5 h-5 text-rose-accent shrink-0" aria-hidden="true" />
                <span>{done ? 'Board Sent Back' : `Reject ${player.name}'s Board?`}</span>
              </h2>
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              aria-label="Close"
              className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-surface-muted disabled:opacity-45 transition-colors"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {done ? (
          <>
            <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-4">
              <div className="rounded-2xl bg-pine-soft border border-pine-line p-3.5 text-sm text-pine-ink flex items-start gap-2.5">
                <Check className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-semibold">
                    {player.name}&apos;s board is now unlocked with a REJECTED stamp.
                  </p>
                  <p className="text-xs text-pine-ink/85 leading-relaxed">
                    All their saved predictions are still intact so they only need to tweak what you
                    flagged and submit again.
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-rose-bg/85 border border-rose-line px-3.5 py-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-rose-accent mb-0.5">
                  Reason saved
                </p>
                <p className="text-sm text-ink leading-snug break-words">{submittedReason}</p>
              </div>

              {emailOutcome === 'sent' && (
                <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                  We emailed <strong className="text-ink font-medium">{trimmedEmail}</strong> with
                  your reason and a direct link back to their board.
                </p>
              )}

              {emailOutcome === 'fallback' && mailtoUrl && (
                <div className="space-y-3">
                  <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                    Want to give them a nudge? Automatic email isn&apos;t set up on this server, so
                    tap below to send a pre-filled note from your mail app.
                  </p>
                  <a
                    href={mailtoUrl}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                    <Mail className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Open pre-filled email</span>
                  </a>
                </div>
              )}

              {emailOutcome === 'none' && (
                <p className="text-xs sm:text-sm text-ink-subtle leading-relaxed">
                  {player.name} doesn&apos;t have an email on file — they&apos;ll see your reason
                  and the red stamp next time they open their board.
                </p>
              )}

              {room.locked && (
                <p className="text-xs text-amber-ink bg-amber-bg/90 border border-amber-line rounded-xl px-3.5 py-2.5 leading-snug">
                  Heads up: <strong>Lock Predictions</strong> is currently on for the whole room.
                  Turn it off in the Group Captain panel so {player.name} can edit their squares.
                </p>
              )}
            </div>

            <div className="px-5 sm:px-6 py-4 border-t border-line bg-canvas/70 flex justify-end shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-surface-muted border border-line-strong text-ink text-sm font-semibold hover:border-gold/55 transition-colors whitespace-nowrap"
              >
                Done
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} noValidate className="flex flex-col flex-1">
            <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-4">
              <p className="text-sm text-ink-muted leading-relaxed">
                This unlocks {player.name}&apos;s board while keeping all their predictions intact,
                adds a red <strong className="text-rose-accent font-semibold">REJECTED</strong>{' '}
                stamp, and shows your note right at the top.
              </p>

              <div>
                <label
                  htmlFor="reject-board-reason"
                  className="block text-sm font-medium text-ink mb-1.5"
                >
                  Reason (so they know what to fix)
                </label>
                <div className="flex flex-wrap items-center gap-1.5 mb-2">
                  {(['Not specific enough', 'Already happened in 2026'] as const).map((preset) => {
                    const selected = reason.trim() === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setReason(preset);
                          if (error) setError(null);
                        }}
                        className={`px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
                          selected
                            ? 'bg-rose-bg border-rose-accent text-rose-accent'
                            : 'bg-canvas border-line-strong text-ink-muted hover:text-ink hover:border-rose-line'
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>
                <textarea
                  id="reject-board-reason"
                  required
                  autoFocus
                  rows={3}
                  maxLength={LIMITS.REJECTION_REASON_MAX}
                  value={reason}
                  onChange={(e) => {
                    setReason(e.target.value.slice(0, LIMITS.REJECTION_REASON_MAX));
                    if (error) setError(null);
                  }}
                  placeholder="Or write a custom note..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-canvas border border-line-strong text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-rose-accent resize-none leading-snug"
                />
                <div className="mt-1 flex items-center justify-between text-[11px] text-ink-subtle font-tabular">
                  <span>
                    {hasEmail ? `Will notify ${trimmedEmail}` : 'No email on file — stamp only'}
                  </span>
                  <span>
                    {reason.length}/{LIMITS.REJECTION_REASON_MAX}
                  </span>
                </div>
              </div>

              {error && (
                <p
                  role="alert"
                  className="text-sm text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3.5 py-2.5"
                >
                  {error}
                </p>
              )}
            </div>

            <div className="px-5 sm:px-6 py-4 border-t border-line bg-canvas/70 flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-surface-muted border border-line-strong text-ink text-sm font-semibold hover:border-gold/50 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !reason.trim()}
                className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-accent text-canvas text-sm font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity inline-flex items-center justify-center gap-2 whitespace-nowrap"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                    <span>Sending back...</span>
                  </>
                ) : (
                  <>
                    <Ban className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Reject &amp; Send Back</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}
