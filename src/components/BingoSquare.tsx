import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  MessageSquareWarning,
  Pencil,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { LIMITS, type FactCheckFlag, type Guess } from '../types/bingo';
import {
  formatCrossedDate,
  formatHitDate,
  formatIsoTimestampDate,
  getGuessStatus,
} from '../lib/utils';
import { NoteText } from './NoteText';

interface BingoSquareProps {
  index: number;
  guess: Guess;
  locked?: boolean;
  readOnly?: boolean;
  compact?: boolean;
  saving?: boolean;
  justStamped?: boolean;
  canDirectConfirm?: boolean;
  factCheckFlag?: FactCheckFlag;
  onDraftChange?: (index: number, nextText: string) => void;
  onSaveText?: (index: number, nextText: string) => void;
  onToggleBingo?: (index: number, buttonEl: HTMLElement | null) => void;
  onBanter?: () => void;
  className?: string;
}

export function BingoSquare({
  index,
  guess,
  locked = false,
  readOnly = false,
  compact = false,
  saving = false,
  justStamped = false,
  canDirectConfirm = false,
  factCheckFlag,
  onDraftChange,
  onSaveText,
  onToggleBingo,
  onBanter,
  className = '',
}: BingoSquareProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(guess.text);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const editStartValueRef = useRef(guess.text);
  const skipBlurSaveRef = useRef(false);

  useEffect(() => {
    if (!isEditing) {
      setDraft(guess.text);
    }
  }, [guess.text, isEditing]);

  useEffect(() => {
    if (isEditing && textareaRef.current) {
      textareaRef.current.focus();
      const len = textareaRef.current.value.length;
      textareaRef.current.setSelectionRange(len, len);
    }
  }, [isEditing]);

  useEffect(() => {
    if (locked && isEditing) {
      setIsEditing(false);
      setDraft(guess.text);
    }
  }, [locked, isEditing, guess.text]);

  const squareNumber = String(index + 1).padStart(2, '0');
  const hasText = guess.text.trim().length > 0;
  const squareStatus = getGuessStatus(guess);
  const isConfirmed = squareStatus === 'confirmed';
  const isPending = squareStatus === 'pending';
  const isOpen = squareStatus === 'open';
  const canEdit = !readOnly && !locked;
  const canInteractLocked = !readOnly && locked && (hasText || isConfirmed || isPending);
  const formattedDate = formatCrossedDate(guess.crossedDate);
  const formattedHitDate = formatHitDate(guess.confirmedAt || guess.crossedDate);
  const formattedClaimedDate = formatIsoTimestampDate(guess.claimedAt);
  const proofNote = isConfirmed && guess.proofNote ? guess.proofNote.trim() : '';
  const captainNote = isOpen && guess.captainNote ? guess.captainNote.trim() : '';

  const commitDraft = () => {
    const cleaned = draft.trim().slice(0, LIMITS.GUESS_TEXT_MAX);
    setIsEditing(false);
    setDraft(cleaned);
    if (onDraftChange) {
      if (cleaned !== guess.text) {
        onDraftChange(index, cleaned);
      }
      return;
    }
    if (cleaned !== guess.text && onSaveText) {
      onSaveText(index, cleaned);
    } else {
      setDraft(guess.text);
    }
  };

  const cancelDraft = () => {
    skipBlurSaveRef.current = true;
    const reverted = onDraftChange ? editStartValueRef.current : guess.text;
    setDraft(reverted);
    if (onDraftChange && reverted !== guess.text) {
      onDraftChange(index, reverted);
    }
    setIsEditing(false);
    window.setTimeout(() => {
      skipBlurSaveRef.current = false;
    }, 0);
  };

  const startEditing = () => {
    if (!canEdit || isEditing) return;
    editStartValueRef.current = guess.text;
    setDraft(guess.text);
    setIsEditing(true);
  };

  const getBodyAriaLabel = () => {
    if (isPending) {
      return canDirectConfirm
        ? `Confirm pending bingo on square ${index + 1}`
        : `View or withdraw pending claim for square ${index + 1}`;
    }
    if (isConfirmed) {
      return canDirectConfirm
        ? `Undo bingo on square ${index + 1}`
        : `View confirmed bingo details for square ${index + 1}`;
    }
    return canDirectConfirm
      ? `Confirm square ${index + 1} as bingo`
      : `Claim square ${index + 1} as bingo`;
  };

  return (
    <article
      className={`relative flex flex-col justify-between rounded-2xl border backdrop-blur-xs transition-colors ${
        compact ? 'min-h-[124px] p-3.5' : 'min-h-[214px] sm:min-h-[242px] p-4 sm:p-5'
      } ${
        isConfirmed
          ? 'bg-gold-soft/95 border-gold/70'
          : isPending
            ? 'bg-amber-bg/90 border-amber-line hover:border-gold/75'
            : isEditing
              ? 'bg-surface border-gold ring-2 ring-gold/25'
              : hasText
                ? canInteractLocked
                  ? 'bg-surface/95 border-line hover:border-gold/65'
                  : 'bg-surface/95 border-line hover:border-line-strong'
                : 'bg-surface/80 border-dashed border-line-strong hover:border-gold/65'
      } ${className}`}
    >
      {/* Top hairline meta row */}
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <span
          className={`font-mono text-xs font-medium font-tabular ${
            isConfirmed
              ? 'text-gold-bright'
              : isPending
                ? 'text-amber-ink'
                : 'text-ink-subtle'
          }`}
        >
          {squareNumber}
        </span>

        <div className="flex items-center gap-1.5 shrink-0">
          {isPending && (
            <span
              aria-label="Claim pending Group Captain approval"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gold/15 border border-amber-line text-[11px] font-semibold text-amber-ink leading-none whitespace-nowrap select-none"
            >
              <Clock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
              <span>Pending</span>
            </span>
          )}

          {isOpen && canEdit && hasText && !isEditing && (
            <button
              type="button"
              onClick={startEditing}
              aria-label={`Edit prediction ${index + 1}`}
              className="text-ink-subtle hover:text-gold-bright transition-colors p-1 -m-1 rounded focus-visible:outline-2 focus-visible:outline-gold"
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}

          {readOnly && hasText && onBanter && (
            <button
              type="button"
              onClick={onBanter}
              aria-label={`Banter or dispute prediction ${index + 1}`}
              title="Banter / dispute"
              className="text-ink-subtle/75 hover:text-gold-bright transition-colors p-1 -m-1 rounded focus-visible:outline-2 focus-visible:outline-gold"
            >
              <MessageSquareWarning className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Prediction body / inline editor */}
      <div className="relative flex-1 flex flex-col justify-center my-1">
        {isEditing ? (
          <div className="flex flex-col gap-2">
            <label htmlFor={`guess-input-${guess.id}`} className="sr-only">
              Prediction {index + 1} for 2027
            </label>
            <textarea
              ref={textareaRef}
              id={`guess-input-${guess.id}`}
              value={draft}
              onChange={(e) => {
                const next = e.target.value.slice(0, LIMITS.GUESS_TEXT_MAX);
                setDraft(next);
                onDraftChange?.(index, next);
              }}
              onBlur={() => {
                if (!skipBlurSaveRef.current) commitDraft();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  cancelDraft();
                } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  commitDraft();
                }
              }}
              rows={3}
              maxLength={LIMITS.GUESS_TEXT_MAX}
              placeholder="Write your 2027 prediction..."
              className="w-full resize-none rounded-lg bg-canvas border border-line-strong px-2.5 py-2 text-sm text-ink placeholder:text-ink-subtle leading-snug focus:outline-none focus:border-gold"
            />
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-ink-subtle font-tabular">
                {draft.length}/{LIMITS.GUESS_TEXT_MAX}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={cancelDraft}
                  className="px-2.5 py-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors whitespace-nowrap"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={commitDraft}
                  className={`px-3 py-1.5 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                    onDraftChange
                      ? 'bg-gold/15 border border-gold/55 text-gold-bright hover:bg-gold hover:text-gold-ink'
                      : 'bg-gold text-gold-ink hover:bg-gold-hover'
                  }`}
                >
                  {onDraftChange ? 'Done' : 'Save'}
                </button>
              </div>
            </div>
          </div>
        ) : canEdit ? (
          <button
            type="button"
            onClick={startEditing}
            className="w-full h-full text-left flex items-center py-1 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
          >
            {hasText ? (
              <p
                className={`${
                  compact ? 'text-xs sm:text-sm' : 'text-sm sm:text-[15px]'
                } leading-snug font-medium break-words ${
                  isConfirmed ? 'text-ink-muted/60' : 'text-ink'
                }`}
              >
                {guess.text}
              </p>
            ) : (
              <span className="text-xs sm:text-sm text-ink-subtle leading-snug">
                Tap to write a 2027 prediction
              </span>
            )}
          </button>
        ) : canInteractLocked ? (
          <button
            type="button"
            disabled={saving}
            onClick={(e) => onToggleBingo?.(index, e.currentTarget)}
            aria-label={getBodyAriaLabel()}
            className="w-full h-full text-left flex items-center py-1 rounded-lg disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
          >
            <p
              className={`${
                compact ? 'text-xs sm:text-sm' : 'text-sm sm:text-[15px]'
              } leading-snug font-medium break-words ${
                isConfirmed ? 'text-ink-muted/60' : 'text-ink'
              }`}
            >
              {guess.text}
            </p>
          </button>
        ) : (
          <div className="py-1">
            {hasText ? (
              <p
                className={`${
                  compact ? 'text-xs sm:text-sm' : 'text-sm sm:text-[15px]'
                } leading-snug font-medium break-words ${
                  isConfirmed ? 'text-ink-muted/60' : 'text-ink'
                }`}
              >
                {guess.text}
              </p>
            ) : (
              <p className="text-xs text-ink-subtle italic">No prediction yet</p>
            )}
          </div>
        )}

        {!isEditing && isConfirmed && (
          <div
            aria-hidden="true"
            className="pointer-events-none select-none absolute inset-0 flex items-center justify-center z-10 overflow-hidden"
          >
            <span
              className={`inline-flex items-center justify-center rounded-md border-2 border-dashed border-pine-ink/90 bg-pine-soft/75 ring-1 ring-inset ring-pine-line/85 shadow-[0_0_0_1px_rgba(45,94,80,0.45)] font-display font-extrabold uppercase text-pine-ink leading-none whitespace-nowrap opacity-95 ${
                compact
                  ? 'px-2.5 py-1 text-sm sm:text-base tracking-[0.16em]'
                  : 'px-3.5 py-1.5 text-xl sm:text-2xl tracking-[0.2em]'
              } ${justStamped ? 'animate-stamp-pop' : '-rotate-[10deg]'}`}
            >
              BINGO
            </span>
          </div>
        )}

        {!isEditing && factCheckFlag && (
          <div
            title={factCheckFlag.reason}
            className="mt-2 rounded-lg bg-amber-bg/90 border border-amber-line/80 px-2 py-1 space-y-0.5 min-w-0"
          >
            <p className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-semibold text-amber-ink leading-tight">
              <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Possibly already happened</span>
            </p>
            <p
              className={`text-[10px] sm:text-[11px] leading-snug text-amber-ink/85 break-words ${
                compact ? 'line-clamp-2' : ''
              }`}
            >
              {factCheckFlag.reason}
            </p>
          </div>
        )}

        {!isEditing && !readOnly && captainNote && (
          <p className="mt-2 rounded-lg bg-rose-bg/85 border border-rose-line/80 px-2.5 py-1.5 text-[11px] leading-snug text-rose-accent break-words">
            <span className="font-semibold">Not yet:</span> {captainNote}
          </p>
        )}
      </div>

      {/* Footer: date stamp and/or Claim / Confirm / Withdraw action */}
      {!isEditing && (
        <div
          className={`${compact ? 'mt-2 pt-2' : 'mt-3 pt-3'} border-t ${
            isConfirmed
              ? 'border-gold-line/60'
              : isPending
                ? 'border-amber-line/60'
                : 'border-line/80'
          }`}
        >
          {readOnly ? (
            isConfirmed ? (
              <div className="space-y-0.5 min-w-0">
                <p className="text-[11px] sm:text-xs font-tabular text-gold-bright font-medium truncate">
                  {formattedHitDate ? `Hit ${formattedHitDate}` : 'Hit'}
                </p>
                {proofNote && (
                  <p
                    title={proofNote}
                    className="text-[10px] sm:text-[11px] leading-snug text-ink-muted line-clamp-2 break-words"
                  >
                    <NoteText text={proofNote} compact />
                  </p>
                )}
              </div>
            ) : (
              <p className="text-[11px] sm:text-xs font-tabular text-ink-subtle truncate">
                {isPending ? (
                  <span className="text-amber-ink font-medium">
                    {formattedClaimedDate ? `Pending · ${formattedClaimedDate}` : 'Pending'}
                  </span>
                ) : (
                  'Open'
                )}
              </p>
            )
          ) : (
            <div className="flex flex-col gap-1.5">
              {isConfirmed && formattedDate && (
                <p className="text-[11px] sm:text-xs text-gold-bright font-medium font-tabular truncate">
                  Confirmed {formattedDate}
                </p>
              )}
              {isPending && formattedClaimedDate && (
                <p className="text-[11px] sm:text-xs text-amber-ink/90 font-medium font-tabular truncate">
                  Claimed {formattedClaimedDate}
                </p>
              )}

              {isConfirmed ? (
                canDirectConfirm ? (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={(e) => onToggleBingo?.(index, e.currentTarget)}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap bg-canvas/70 border border-gold-line text-gold-bright hover:bg-surface-muted disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
                  >
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Undo Bingo</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => onToggleBingo?.(index, e.currentTarget)}
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap bg-canvas/55 border border-gold-line/80 text-gold-bright hover:bg-canvas/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
                  >
                    <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Confirmed Bingo</span>
                  </button>
                )
              ) : isPending ? (
                canDirectConfirm ? (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={(e) => onToggleBingo?.(index, e.currentTarget)}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap bg-gold text-gold-ink hover:bg-gold-hover disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
                  >
                    <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Confirm Bingo</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={(e) => onToggleBingo?.(index, e.currentTarget)}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap bg-canvas/60 border border-amber-line text-amber-ink hover:border-gold hover:text-gold-bright disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
                  >
                    <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>View Claim</span>
                  </button>
                )
              ) : canDirectConfirm ? (
                <button
                  type="button"
                  disabled={saving || !hasText}
                  title={!hasText ? 'Write a prediction before confirming bingo' : undefined}
                  onClick={(e) => onToggleBingo?.(index, e.currentTarget)}
                  className={`w-full min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold ${
                    hasText
                      ? 'bg-gold/15 text-gold-bright border border-gold/55 hover:bg-gold hover:text-gold-ink'
                      : 'bg-surface-muted/60 text-ink-subtle border border-line cursor-not-allowed opacity-65'
                  }`}
                >
                  <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Confirm Bingo</span>
                </button>
              ) : locked ? (
                <button
                  type="button"
                  disabled={saving || !hasText}
                  title={!hasText ? 'No prediction written' : 'Claim this bingo for confirmation'}
                  onClick={(e) => onToggleBingo?.(index, e.currentTarget)}
                  className={`w-full min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold ${
                    hasText
                      ? 'bg-gold/15 text-gold-bright border border-gold/55 hover:bg-gold hover:text-gold-ink'
                      : 'bg-surface-muted/60 text-ink-subtle border border-line cursor-not-allowed opacity-65'
                  }`}
                >
                  <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Claim Bingo</span>
                </button>
              ) : (
                <p className="min-h-[38px] flex items-center justify-center rounded-xl bg-surface-muted/45 border border-line/70 px-2.5 text-[11px] sm:text-xs font-medium text-ink-subtle text-center">
                  {hasText ? 'Lock in board to claim' : 'Write prediction first'}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
