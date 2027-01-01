import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Loader2, MessageSquare, Pencil, X } from 'lucide-react';
import { LIMITS, SQUARE_IDS, type FactCheckFlag } from '../types/bingo';

interface FactCheckWarningModalProps {
  open: boolean;
  roomName: string;
  seasonYear?: number;
  flags: FactCheckFlag[];
  submitting: boolean;
  error: string | null;
  onEdit: () => void;
  onSubmitAnyway: () => void;
  onAskAdmin?: () => void;
}

export function FactCheckWarningModal({
  open,
  roomName,
  seasonYear = LIMITS.DEFAULT_SEASON_YEAR,
  flags,
  submitting,
  error,
  onEdit,
  onSubmitAnyway,
  onAskAdmin,
}: FactCheckWarningModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        e.preventDefault();
        onEdit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onEdit]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="fact-check-warning-title"
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 print:hidden"
    >
      <button
        type="button"
        aria-label="Go back to edit predictions"
        disabled={submitting}
        onClick={onEdit}
        className="absolute inset-0 bg-black/75 backdrop-blur-xs"
      />
      <div className="relative w-full sm:max-w-lg max-h-[92dvh] bg-surface border border-amber-line/80 rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden animate-sheet-up">
        <div className="px-5 sm:px-6 pt-3 sm:pt-5 pb-4 border-b border-line shrink-0">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-line-strong mx-auto mb-3"
          />
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs text-amber-ink font-tabular truncate mb-0.5">
                {roomName} · {flags.length} {flags.length === 1 ? 'square' : 'squares'} flagged
              </p>
              <h2
                id="fact-check-warning-title"
                className="text-xl sm:text-2xl font-bold text-ink flex items-center gap-2"
              >
                <AlertTriangle className="w-5 h-5 text-amber-ink shrink-0" aria-hidden="true" />
                <span>Quick check flagged {flags.length === 1 ? 'a square' : `${flags.length} squares`}</span>
              </h2>
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={onEdit}
              aria-label="Close"
              className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-surface-muted disabled:opacity-45 transition-colors"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-4">
          <p className="text-sm text-ink-muted leading-relaxed">
            Nothing is locked — all your text is saved. Only the squares below are marked{' '}
            <span className="font-semibold text-amber-ink">Needs tweak</span>. Edit them for{' '}
            {seasonYear}, submit anyway as{' '}
            <span className="font-semibold text-amber-ink">Live · Flagged</span>, or ask your Admin.
          </p>

          <ul className="space-y-2.5">
            {flags.map((flag) => {
              const idx = SQUARE_IDS.indexOf(flag.squareId as (typeof SQUARE_IDS)[number]);
              const squareLabel =
                idx >= 0 ? String(idx + 1).padStart(2, '0') : flag.squareId.replace('sq-', '0');
              return (
                <li
                  key={flag.squareId}
                  className="rounded-2xl bg-amber-bg/85 border border-amber-line/85 p-3.5 space-y-1"
                >
                  <div className="flex items-start gap-2.5">
                    <span className="font-mono text-xs text-amber-ink font-semibold font-tabular pt-0.5 shrink-0">
                      {squareLabel}
                    </span>
                    <p className="text-sm font-semibold text-ink leading-snug break-words">
                      {flag.text}
                    </p>
                  </div>
                  <p className="pl-6 text-xs text-amber-ink leading-snug truncate" title={flag.reason}>
                    {flag.reason}
                  </p>
                </li>
              );
            })}
          </ul>

          {error && (
            <p
              role="alert"
              className="text-sm text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3.5 py-2.5"
            >
              {error}
            </p>
          )}
        </div>

        <div className="px-5 sm:px-6 py-4 border-t border-line bg-canvas/70 flex flex-col gap-2 shrink-0">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onEdit}
              className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover disabled:opacity-50 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <Pencil className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Edit &amp; Resubmit</span>
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={onSubmitAnyway}
              className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-surface-muted border border-amber-line text-amber-ink text-sm font-semibold hover:bg-amber-bg hover:border-gold disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                  <span>Going live...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Submit Anyway</span>
                </>
              )}
            </button>
          </div>
          {onAskAdmin && (
            <button
              type="button"
              disabled={submitting}
              onClick={onAskAdmin}
              className="w-full min-h-[38px] px-4 py-1.5 rounded-xl bg-canvas border border-line-strong text-ink-muted text-xs font-semibold hover:text-ink hover:border-gold/60 disabled:opacity-55 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <MessageSquare className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Ask Admin to Review</span>
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
