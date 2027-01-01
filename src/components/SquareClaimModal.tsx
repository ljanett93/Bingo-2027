import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, Clock, Loader2, RotateCcw, Sparkles, X } from 'lucide-react';
import { LIMITS, type Guess } from '../types/bingo';
import { formatCrossedDate, formatIsoTimestampDate, getGuessStatus } from '../lib/utils';
import { NoteText } from './NoteText';

interface SquareClaimModalProps {
  open: boolean;
  squareIndex: number | null;
  guess: Guess | null;
  roomName: string;
  submitting: boolean;
  error: string | null;
  isDirectConfirm?: boolean;
  onClose: () => void;
  onSubmitClaim: (squareIndex: number, proofNote: string) => Promise<void>;
  onWithdrawClaim: (squareIndex: number) => Promise<void>;
}

export function SquareClaimModal({
  open,
  squareIndex,
  guess,
  roomName,
  submitting,
  error,
  isDirectConfirm = false,
  onClose,
  onSubmitClaim,
  onWithdrawClaim,
}: SquareClaimModalProps) {
  const [proofNote, setProofNote] = useState('');

  useEffect(() => {
    if (open) {
      setProofNote('');
    }
  }, [open, squareIndex]);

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

  if (!open || squareIndex === null || !guess || typeof document === 'undefined') {
    return null;
  }

  const status = getGuessStatus(guess);
  const squareNumber = String(squareIndex + 1).padStart(2, '0');
  const claimedDate = formatIsoTimestampDate(guess.claimedAt);
  const confirmedDate = formatCrossedDate(guess.crossedDate);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    void onSubmitClaim(squareIndex, proofNote);
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="square-claim-title"
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 print:hidden"
    >
      <button
        type="button"
        aria-label="Close modal"
        disabled={submitting}
        onClick={onClose}
        className="absolute inset-0 bg-black/75 backdrop-blur-xs"
      />

      <div className="relative w-full sm:max-w-md max-h-[90dvh] bg-surface border border-line-strong rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden animate-sheet-up">
        <div className="px-5 sm:px-6 pt-3 sm:pt-5 pb-4 border-b border-line shrink-0">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-line-strong mx-auto mb-3"
          />
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs text-ink-subtle font-tabular truncate mb-0.5">
                {roomName} · Square {squareNumber}
              </p>
              <h2
                id="square-claim-title"
                className="text-xl sm:text-2xl font-bold text-ink flex items-center gap-2"
              >
                {status === 'open' && (
                  <>
                    <Sparkles className="w-5 h-5 text-gold shrink-0" aria-hidden="true" />
                    <span>Claim this Bingo?</span>
                  </>
                )}
                {status === 'pending' && (
                  <>
                    <Clock className="w-5 h-5 text-amber-ink shrink-0" aria-hidden="true" />
                    <span>Pending Approval</span>
                  </>
                )}
                {status === 'confirmed' && (
                  <>
                    <Check className="w-5 h-5 text-gold-bright shrink-0" aria-hidden="true" />
                    <span>Confirmed Bingo</span>
                  </>
                )}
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

        {status === 'open' ? (
          <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1">
            <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-4">
              <div className="rounded-2xl bg-canvas/85 border border-line p-4 space-y-1.5">
                <p className="text-xs font-mono text-gold-bright">Prediction {squareNumber}</p>
                <p className="text-sm sm:text-base font-medium text-ink leading-snug break-words">
                  Mark a Bingo for{' '}
                  <span className="font-semibold text-gold-bright">&ldquo;{guess.text}&rdquo;</span>?
                  It counts right away — friends can chat about or question it in Banter anytime.
                </p>
              </div>

              {guess.captainNote && (
                <div className="rounded-xl bg-rose-bg/85 border border-rose-line px-3.5 py-2.5 text-xs sm:text-sm text-rose-accent leading-snug">
                  <span className="font-semibold">Previous note from Group Admin:</span>{' '}
                  <span className="break-words">{guess.captainNote}</span>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="bingo-proof-note"
                    className="block text-sm font-medium text-ink"
                  >
                    Quick proof or note (optional)
                  </label>
                  {proofNote.length > 0 && (
                    <span className="text-xs text-ink-subtle font-tabular">
                      {proofNote.length}/{LIMITS.PROOF_NOTE_MAX}
                    </span>
                  )}
                </div>
                <textarea
                  id="bingo-proof-note"
                  rows={3}
                  maxLength={LIMITS.PROOF_NOTE_MAX}
                  value={proofNote}
                  onChange={(e) =>
                    setProofNote(e.target.value.slice(0, LIMITS.PROOF_NOTE_MAX))
                  }
                  placeholder="e.g., BBC News link, date, or short comment"
                  className="w-full resize-none rounded-xl bg-canvas border border-line-strong px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-subtle leading-snug focus:outline-none focus:border-gold"
                />
                <p className="mt-1.5 text-xs text-ink-subtle leading-snug">
                  {isDirectConfirm
                    ? 'Confirming marks this Bingo on your board right away and shares it to Banter.'
                    : 'This Bingo counts immediately on trust — friends can question it openly in Banter.'}
                </p>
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
                className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-surface-muted border border-line-strong text-ink text-sm font-semibold hover:border-gold/50 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                    <span>{isDirectConfirm ? 'Confirming...' : 'Saving Bingo...'}</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{isDirectConfirm ? 'Confirm Bingo' : 'Claim Bingo'}</span>
                  </>
                )}
              </button>
            </div>
          </form>
        ) : status === 'pending' ? (
          <>
            <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-4">
              <div className="rounded-2xl bg-amber-bg/90 border border-amber-line p-4">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gold/15 border border-amber-line text-[11px] font-semibold text-amber-ink leading-none">
                    <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>Pending</span>
                  </span>
                  {claimedDate && (
                    <span className="text-xs text-amber-ink/90 font-tabular">
                      Claimed {claimedDate}
                    </span>
                  )}
                </div>
                <p className="text-sm sm:text-base font-medium text-ink leading-snug break-words">
                  {guess.text}
                </p>
              </div>

              <div className="rounded-xl bg-canvas/80 border border-line px-4 py-3 space-y-1">
                <p className="text-xs font-medium text-ink-subtle">Your proof or note</p>
                {guess.proofNote ? (
                  <p className="text-sm text-ink leading-relaxed">
                    <NoteText text={guess.proofNote} />
                  </p>
                ) : (
                  <p className="text-sm text-ink-subtle italic">No proof note added.</p>
                )}
              </div>

              <p className="text-xs text-ink-subtle leading-relaxed">
                Waiting for your Group Admin to confirm this bingo. You can withdraw it if you
                jumped the gun.
              </p>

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
                onClick={() => void onWithdrawClaim(squareIndex)}
                className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-rose-bg/85 border border-rose-line text-rose-accent text-sm font-semibold hover:bg-rose-accent hover:text-canvas disabled:opacity-50 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                ) : (
                  <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
                )}
                <span>Withdraw Claim</span>
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-surface-muted border border-line-strong text-ink text-sm font-semibold hover:border-gold/50 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                Close
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-4">
              <div className="rounded-2xl bg-gold-soft/95 border border-gold/70 p-4">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="font-display text-[11px] font-bold tracking-[0.14em] text-gold-bright border border-gold/80 rounded px-1.5 py-0.5 leading-none">
                    BINGO
                  </span>
                  {confirmedDate && (
                    <span className="text-xs text-gold-bright font-tabular">
                      Confirmed {confirmedDate}
                    </span>
                  )}
                </div>
                <p className="text-sm sm:text-base font-medium text-ink leading-snug break-words">
                  {guess.text}
                </p>
              </div>

              {guess.proofNote && (
                <div className="rounded-xl bg-canvas/80 border border-line px-4 py-3 space-y-1">
                  <p className="text-xs font-medium text-ink-subtle">Proof / note</p>
                  <p className="text-sm text-ink leading-relaxed">
                    <NoteText text={guess.proofNote} />
                  </p>
                </div>
              )}

              <p className="text-xs text-ink-subtle leading-relaxed">
                This bingo counts toward your score. Made a mistake? You can mark it back to unhit
                below, or friends can discuss it openly in Banter anytime.
              </p>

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
                onClick={() => void onWithdrawClaim(squareIndex)}
                className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-rose-bg/85 border border-rose-line text-rose-accent text-sm font-semibold hover:bg-rose-accent hover:text-canvas disabled:opacity-50 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                ) : (
                  <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
                )}
                <span>Mark as Unhit</span>
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-surface-muted border border-line-strong text-ink text-sm font-semibold hover:border-gold/50 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                Close
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
