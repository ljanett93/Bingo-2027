import { useEffect, useState, type FormEvent } from 'react';
import { Flag, Gavel, Loader2, X } from 'lucide-react';
import { LIMITS, type DisputeKind, type Player, type Room } from '../types/bingo';
import { createDispute } from '../lib/bingoService';
import { formatFirestoreUserMessage } from '../lib/firebase';
import { getDisputeKindLabel } from '../lib/utils';

export interface DisputeTarget {
  targetPlayerId: string;
  targetPlayerName: string;
  squareIndex: number;
  squareId: string;
  predictionText: string;
  isConfirmed: boolean;
}

interface CreateDisputeModalProps {
  open: boolean;
  room: Room;
  currentPlayer: Player;
  target: DisputeTarget | null;
  onClose: () => void;
  onCreated: (disputeId: string) => void;
}

const REASON_STARTERS = [
  'Already happened in 2026',
  'Duplicate of another pick',
  'Too vague / not objective',
  'Not actually confirmed yet',
] as const;

export function CreateDisputeModal({
  open,
  room,
  currentPlayer,
  target,
  onClose,
  onCreated,
}: CreateDisputeModalProps) {
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason('');
      setError(null);
      setSubmitting(false);
    }
  }, [open, target?.targetPlayerId, target?.squareId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onClose]);

  if (!open || !target) return null;

  const kind: DisputeKind = target.isConfirmed ? 'granted_bingo_challenge' : 'card_challenge';
  const kindLabel = getDisputeKindLabel(kind);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = reason.trim();
    if (!cleaned) {
      setError('Add a short reason so the group knows what to vote on.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const disputeId = await createDispute(room.code, {
        source: 'player_dispute',
        kind,
        raisedByPlayerId: currentPlayer.id,
        raisedByName: currentPlayer.name,
        raisedByAvatar: currentPlayer.photoUrl,
        targetPlayerId: target.targetPlayerId,
        targetPlayerName: target.targetPlayerName,
        squareIndex: target.squareIndex,
        squareId: target.squareId,
        predictionText: target.predictionText,
        reason: cleaned,
      });
      onCreated(disputeId);
    } catch (err) {
      setError(
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : formatFirestoreUserMessage(err),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-dispute-title"
      className="fixed inset-x-0 top-14 bottom-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <button
        type="button"
        aria-label="Close dispute form"
        disabled={submitting}
        onClick={onClose}
        className="absolute inset-0 bg-black/65 backdrop-blur-xs"
      />

      <div className="relative w-full sm:max-w-md max-h-[calc(100dvh-4.25rem)] bg-surface border border-line-strong rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden animate-sheet-up">
        <div className="px-5 pt-3 sm:pt-5 pb-3.5 border-b border-line shrink-0">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-line-strong mx-auto mb-3"
          />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-gold-bright flex items-center gap-1.5">
                <Gavel className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{kindLabel}</span>
              </p>
              <h2 id="create-dispute-title" className="text-lg font-bold text-ink mt-0.5">
                Raise a Dispute
              </h2>
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              aria-label="Close"
              className="min-h-[38px] min-w-[38px] -mr-1 flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="px-5 py-4 space-y-4 overflow-y-auto">
          <div className="rounded-xl bg-canvas/80 border border-line px-3.5 py-2.5">
            <p className="text-[11px] text-ink-subtle font-medium">
              {target.targetPlayerName} · Square {String(target.squareIndex + 1).padStart(2, '0')}
            </p>
            <p className="text-sm font-medium text-ink leading-snug mt-0.5 break-words">
              &ldquo;{target.predictionText}&rdquo;
            </p>
          </div>

          <div className="space-y-2">
            <label htmlFor="dispute-reason-input" className="block text-sm font-medium text-ink">
              Why are you disputing this?
            </label>
            <div className="flex flex-wrap gap-1.5">
              {REASON_STARTERS.map((starter) => (
                <button
                  key={starter}
                  type="button"
                  disabled={submitting}
                  onClick={() => setReason(starter)}
                  className="px-2.5 py-1 rounded-lg bg-canvas border border-line-strong text-[11px] font-medium text-ink-muted hover:text-gold-bright hover:border-gold/55 transition-colors"
                >
                  {starter}
                </button>
              ))}
            </div>
            <textarea
              id="dispute-reason-input"
              rows={3}
              autoFocus
              maxLength={LIMITS.DISPUTE_REASON_MAX}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value.slice(0, LIMITS.DISPUTE_REASON_MAX));
                if (error) setError(null);
              }}
              placeholder="Explain briefly why the group should vote on this..."
              className="w-full resize-none rounded-xl bg-canvas border border-line-strong px-3 py-2.5 text-sm text-ink placeholder:text-ink-subtle leading-snug focus:outline-none focus:border-gold"
            />
            <p className="text-right text-[11px] text-ink-subtle font-tabular">
              {reason.length}/{LIMITS.DISPUTE_REASON_MAX}
            </p>
          </div>

          <p className="text-xs text-ink-subtle leading-snug">
            Every approved player gets 1 vote. If the vote ends in a 50/50 split, it escalates to
            the Group Captain for the final call.
          </p>

          {error && (
            <p
              role="alert"
              className="text-xs sm:text-sm text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3.5 py-2.5"
            >
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !reason.trim()}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-gold text-gold-ink text-xs sm:text-sm font-semibold hover:bg-gold-hover disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
              ) : (
                <Flag className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span>Open Dispute</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
