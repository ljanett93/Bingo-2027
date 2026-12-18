import { useEffect, useRef, useState } from 'react';
import { Check, Pencil, RotateCcw } from 'lucide-react';
import { LIMITS, type Guess } from '../types/bingo';
import { formatCrossedDate } from '../lib/utils';

interface BingoSquareProps {
  index: number;
  guess: Guess;
  locked?: boolean;
  readOnly?: boolean;
  compact?: boolean;
  saving?: boolean;
  justStamped?: boolean;
  onDraftChange?: (index: number, nextText: string) => void;
  onSaveText?: (index: number, nextText: string) => void;
  onToggleBingo?: (index: number, buttonEl: HTMLElement | null) => void;
}

export function BingoSquare({
  index,
  guess,
  locked = false,
  readOnly = false,
  compact = false,
  saving = false,
  justStamped = false,
  onDraftChange,
  onSaveText,
  onToggleBingo,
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
  const canEdit = !readOnly && !locked;
  const canTapBodyToStamp = !readOnly && locked && (hasText || guess.crossedOff);
  const formattedDate = formatCrossedDate(guess.crossedDate);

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

  return (
    <article
      className={`relative flex flex-col justify-between rounded-2xl border backdrop-blur-xs transition-colors ${
        compact ? 'min-h-[124px] p-3.5' : 'min-h-[208px] sm:min-h-[236px] p-4 sm:p-5'
      } ${
        guess.crossedOff
          ? 'bg-gold-soft/95 border-gold/70'
          : isEditing
            ? 'bg-surface border-gold ring-2 ring-gold/25'
            : hasText
              ? canTapBodyToStamp
                ? 'bg-surface/95 border-line hover:border-gold/65'
                : 'bg-surface/95 border-line hover:border-line-strong'
              : 'bg-surface/80 border-dashed border-line-strong hover:border-gold/65'
      }`}
    >
      {/* Top hairline meta row */}
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <span
          className={`font-mono text-xs font-medium font-tabular ${
            guess.crossedOff ? 'text-gold-bright' : 'text-ink-subtle'
          }`}
        >
          {squareNumber}
        </span>

        {guess.crossedOff && (
          <span
            aria-label="Marked as bingo"
            className={`font-display text-[11px] font-bold tracking-[0.14em] text-gold-bright border border-gold/80 rounded px-1.5 py-0.5 leading-none select-none ${
              justStamped ? 'animate-stamp-pop' : '-rotate-[6deg]'
            }`}
          >
            BINGO
          </span>
        )}

        {!guess.crossedOff && canEdit && hasText && !isEditing && (
          <button
            type="button"
            onClick={startEditing}
            aria-label={`Edit prediction ${index + 1}`}
            className="text-ink-subtle hover:text-gold-bright transition-colors p-1 -m-1 rounded focus-visible:outline-2 focus-visible:outline-gold"
          >
            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Prediction body / inline editor */}
      <div className="flex-1 flex flex-col justify-center my-1">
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
                  guess.crossedOff
                    ? 'text-ink-muted line-through decoration-gold/80 decoration-[1.5px]'
                    : 'text-ink'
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
        ) : canTapBodyToStamp ? (
          <button
            type="button"
            disabled={saving}
            onClick={(e) => onToggleBingo?.(index, e.currentTarget)}
            aria-label={
              guess.crossedOff
                ? `Undo bingo on square ${index + 1}`
                : `Mark square ${index + 1} as bingo`
            }
            className="w-full h-full text-left flex items-center py-1 rounded-lg disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
          >
            <p
              className={`${
                compact ? 'text-xs sm:text-sm' : 'text-sm sm:text-[15px]'
              } leading-snug font-medium break-words ${
                guess.crossedOff
                  ? 'text-ink-muted line-through decoration-gold/80 decoration-[1.5px]'
                  : 'text-ink'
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
                  guess.crossedOff
                    ? 'text-ink-muted line-through decoration-gold/80 decoration-[1.5px]'
                    : 'text-ink'
                }`}
              >
                {guess.text}
              </p>
            ) : (
              <p className="text-xs text-ink-subtle italic">No prediction yet</p>
            )}
          </div>
        )}
      </div>

      {/* Footer: date stamp and/or Mark Bingo action */}
      {!isEditing && (
        <div
          className={`${compact ? 'mt-2 pt-2' : 'mt-3 pt-3'} border-t ${
            guess.crossedOff ? 'border-gold-line/60' : 'border-line/80'
          }`}
        >
          {readOnly ? (
            <p className="text-[11px] sm:text-xs font-tabular text-ink-subtle truncate">
              {guess.crossedOff && formattedDate ? (
                <span className="text-gold-bright font-medium">Marked {formattedDate}</span>
              ) : (
                'Open'
              )}
            </p>
          ) : (
            <div className="flex flex-col gap-1.5">
              {guess.crossedOff && formattedDate && (
                <p className="text-[11px] sm:text-xs text-gold-bright font-medium font-tabular truncate">
                  Marked {formattedDate}
                </p>
              )}
              <button
                type="button"
                disabled={saving || (!hasText && !guess.crossedOff)}
                title={
                  !hasText && !guess.crossedOff
                    ? 'Write a prediction before marking bingo'
                    : undefined
                }
                onClick={(e) => onToggleBingo?.(index, e.currentTarget)}
                className={`w-full min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold ${
                  guess.crossedOff
                    ? 'bg-canvas/70 border border-gold-line text-gold-bright hover:bg-surface-muted'
                    : hasText
                      ? 'bg-gold/15 text-gold-bright border border-gold/55 hover:bg-gold hover:text-gold-ink'
                      : 'bg-surface-muted/60 text-ink-subtle border border-line cursor-not-allowed opacity-65'
                }`}
              >
                {guess.crossedOff ? (
                  <>
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Undo Bingo</span>
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Mark Bingo</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
