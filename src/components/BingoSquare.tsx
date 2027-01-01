import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Flag,
  Lock,
  MessageSquare,
  MessageSquareWarning,
  Pencil,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { LIMITS, type FactCheckFlag, type Guess, type LiveSquareWarning } from '../types/bingo';
import {
  formatCrossedDate,
  formatHitDate,
  formatIsoTimestampDate,
  getGuessReviewStatus,
  getGuessStatus,
  normalizeSeasonYear,
  type SelfDuplicateConflict,
} from '../lib/utils';
import { NoteText } from './NoteText';

interface BingoSquareProps {
  index: number;
  guess: Guess;
  locked?: boolean;
  reviewLocked?: boolean;
  boardRejected?: boolean;
  readOnly?: boolean;
  compact?: boolean;
  saving?: boolean;
  justStamped?: boolean;
  canDirectConfirm?: boolean;
  factCheckFlag?: FactCheckFlag;
  softFlag?: FactCheckFlag;
  liveWarning?: LiveSquareWarning;
  selfDuplicate?: SelfDuplicateConflict | null;
  warningFlashing?: boolean;
  onDraftChange?: (index: number, nextText: string) => void;
  onCommitEdit?: (index: number, nextText: string) => void;
  onSaveText?: (index: number, nextText: string) => void;
  onToggleBingo?: (index: number, buttonEl: HTMLElement | null) => void;
  onReplacementDraftChange?: (index: number, nextText: string) => void;
  onSubmitReplacement?: (index: number, nextText: string) => void | Promise<void>;
  onApproveReplacement?: (index: number) => void | Promise<void>;
  onBanter?: () => void;
  onFlagDispute?: () => void;
  onReplyToQuery?: (index: number) => void;
  onResubmitRejectedSquare?: (index: number, nextText: string) => void | Promise<void>;
  onEditResubmitFlagged?: (index: number, nextText: string) => void | Promise<void>;
  onSubmitFlaggedAnyway?: (index: number) => void | Promise<void>;
  onAskAdminFlagged?: (index: number) => void;
  seasonYear?: number;
  className?: string;
}

export function BingoSquare({
  index,
  guess,
  locked = false,
  reviewLocked = false,
  boardRejected = false,
  readOnly = false,
  compact = false,
  saving = false,
  justStamped = false,
  canDirectConfirm = false,
  factCheckFlag,
  softFlag,
  liveWarning,
  selfDuplicate = null,
  warningFlashing = false,
  onDraftChange,
  onCommitEdit,
  onSaveText,
  onToggleBingo,
  onReplacementDraftChange,
  onSubmitReplacement,
  onApproveReplacement,
  onBanter,
  onFlagDispute,
  onReplyToQuery,
  onResubmitRejectedSquare,
  onEditResubmitFlagged,
  onSubmitFlaggedAnyway,
  onAskAdminFlagged,
  seasonYear,
  className = '',
}: BingoSquareProps) {
  const displayYear = normalizeSeasonYear(seasonYear);
  const squareStatus = getGuessStatus(guess);
  const isConfirmed = squareStatus === 'confirmed';
  const isPending = squareStatus === 'pending';
  const isOpen = squareStatus === 'open';
  const isReplacementRequired = squareStatus === 'replacement_required';
  const isReplacementPending = squareStatus === 'replacement_pending';

  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(guess.text);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const editStartValueRef = useRef(guess.text);
  const skipBlurSaveRef = useRef(false);
  const idleCheckTimerRef = useRef<number | null>(null);
  const lastIdleCheckedRef = useRef<string>('');

  useEffect(() => {
    if (!isEditing) {
      setDraft(guess.text);
      lastIdleCheckedRef.current = guess.text.trim();
    }
  }, [guess.text, isEditing]);

  useEffect(() => {
    if (isEditing && textareaRef.current) {
      textareaRef.current.focus();
      const len = textareaRef.current.value.length;
      textareaRef.current.setSelectionRange(len, len);
    }
  }, [isEditing]);

  const reviewStatus = getGuessReviewStatus(guess);
  const canEditRejected =
    !readOnly && reviewStatus === 'rejected' && Boolean(onResubmitRejectedSquare);
  const hasSoftFlag = Boolean(!readOnly && !locked && softFlag);
  const showSoftFlagBadge = hasSoftFlag && !showReviewRejectedBadgeCheck(reviewStatus);

  function showReviewRejectedBadgeCheck(status: string): boolean {
    return status === 'rejected';
  }

  useEffect(() => {
    if ((locked || reviewLocked) && !isReplacementRequired && !canEditRejected && isEditing) {
      setIsEditing(false);
      setDraft(guess.text);
    }
  }, [locked, reviewLocked, isReplacementRequired, canEditRejected, isEditing, guess.text]);

  const showReviewApprovedBadge = Boolean(
    boardRejected && !readOnly && reviewStatus === 'approved',
  );
  const showReviewRejectedBadge = Boolean(reviewStatus === 'rejected');
  const showReviewQueriedBadge = Boolean(!readOnly && reviewStatus === 'queried');
  const showReviewTribunalBadge = Boolean(boardRejected && !readOnly && reviewStatus === 'tribunal');
  const showLiveFlagBadge = Boolean(!showSoftFlagBadge && !showReviewRejectedBadge && factCheckFlag);
  const reviewNote =
    !readOnly && (showReviewRejectedBadge || showReviewQueriedBadge) && guess.reviewNote
      ? guess.reviewNote.trim()
      : '';
  const playerReplyNote =
    !readOnly && !showReviewQueriedBadge && guess.playerReply
      ? guess.playerReply.trim()
      : '';

  const squareNumber = String(index + 1).padStart(2, '0');
  const hasText = guess.text.trim().length > 0;
  const hasDraftText = draft.trim().length > 0;
  const canEditReplacement = !readOnly && isReplacementRequired && Boolean(onSubmitReplacement);
  const canEdit =
    (!readOnly && !locked && !reviewLocked && !isReplacementPending) ||
    canEditReplacement ||
    canEditRejected;
  const canInteractLocked =
    !readOnly &&
    locked &&
    !isReplacementRequired &&
    !isReplacementPending &&
    !canEditRejected &&
    (hasText || isConfirmed || isPending);
  const formattedDate = formatCrossedDate(guess.crossedDate);
  const formattedHitDate = formatHitDate(guess.confirmedAt || guess.crossedDate);
  const formattedClaimedDate = formatIsoTimestampDate(guess.claimedAt);
  const proofNote = isConfirmed && guess.proofNote ? guess.proofNote.trim() : '';
  const captainNote =
    (isOpen || isReplacementRequired) && guess.captainNote ? guess.captainNote.trim() : '';

  useEffect(() => {
    if (!isEditing || !onCommitEdit) {
      if (idleCheckTimerRef.current !== null) {
        window.clearTimeout(idleCheckTimerRef.current);
        idleCheckTimerRef.current = null;
      }
      return;
    }
    const cleaned = draft.trim().slice(0, LIMITS.GUESS_TEXT_MAX);
    if (cleaned.length < 10 || cleaned === editStartValueRef.current.trim()) {
      return;
    }
    if (cleaned === lastIdleCheckedRef.current) {
      return;
    }
    if (idleCheckTimerRef.current !== null) {
      window.clearTimeout(idleCheckTimerRef.current);
    }
    idleCheckTimerRef.current = window.setTimeout(() => {
      idleCheckTimerRef.current = null;
      lastIdleCheckedRef.current = cleaned;
      onCommitEdit(index, cleaned);
    }, 2000);
    return () => {
      if (idleCheckTimerRef.current !== null) {
        window.clearTimeout(idleCheckTimerRef.current);
        idleCheckTimerRef.current = null;
      }
    };
  }, [isEditing, draft, index, onCommitEdit]);

  const commitDraft = () => {
    if (idleCheckTimerRef.current !== null) {
      window.clearTimeout(idleCheckTimerRef.current);
      idleCheckTimerRef.current = null;
    }
    const cleaned = draft.trim().slice(0, LIMITS.GUESS_TEXT_MAX);
    setIsEditing(false);
    setDraft(cleaned);
    if (isReplacementRequired) {
      onReplacementDraftChange?.(index, cleaned);
      if (cleaned !== lastIdleCheckedRef.current) {
        lastIdleCheckedRef.current = cleaned;
        onCommitEdit?.(index, cleaned);
      }
      return;
    }
    if (onDraftChange) {
      if (cleaned !== guess.text) {
        onDraftChange(index, cleaned);
      }
      if (cleaned !== lastIdleCheckedRef.current) {
        lastIdleCheckedRef.current = cleaned;
        onCommitEdit?.(index, cleaned);
      }
      return;
    }
    if (cleaned !== guess.text && onSaveText) {
      onSaveText(index, cleaned);
    } else {
      setDraft(guess.text);
    }
    onCommitEdit?.(index, cleaned);
  };

  const handleReplacementSubmitClick = () => {
    if (idleCheckTimerRef.current !== null) {
      window.clearTimeout(idleCheckTimerRef.current);
      idleCheckTimerRef.current = null;
    }
    const cleaned = (isEditing ? draft : guess.text || draft).trim().slice(0, LIMITS.GUESS_TEXT_MAX);
    if (!cleaned || !onSubmitReplacement || saving) return;
    skipBlurSaveRef.current = true;
    setIsEditing(false);
    setDraft(cleaned);
    void onSubmitReplacement(index, cleaned);
    window.setTimeout(() => {
      skipBlurSaveRef.current = false;
    }, 0);
  };

  const handleRejectedResubmitClick = () => {
    if (idleCheckTimerRef.current !== null) {
      window.clearTimeout(idleCheckTimerRef.current);
      idleCheckTimerRef.current = null;
    }
    const cleaned = (isEditing ? draft : guess.text || draft).trim().slice(0, LIMITS.GUESS_TEXT_MAX);
    if (!cleaned || !onResubmitRejectedSquare || saving) return;
    skipBlurSaveRef.current = true;
    setIsEditing(false);
    setDraft(cleaned);
    void onResubmitRejectedSquare(index, cleaned);
    window.setTimeout(() => {
      skipBlurSaveRef.current = false;
    }, 0);
  };

  const handleSoftFlagResubmitClick = () => {
    if (idleCheckTimerRef.current !== null) {
      window.clearTimeout(idleCheckTimerRef.current);
      idleCheckTimerRef.current = null;
    }
    const cleaned = (isEditing ? draft : guess.text || draft).trim().slice(0, LIMITS.GUESS_TEXT_MAX);
    if (!cleaned || !onEditResubmitFlagged || saving) return;
    skipBlurSaveRef.current = true;
    setIsEditing(false);
    setDraft(cleaned);
    void onEditResubmitFlagged(index, cleaned);
    window.setTimeout(() => {
      skipBlurSaveRef.current = false;
    }, 0);
  };

  const cancelDraft = () => {
    skipBlurSaveRef.current = true;
    if (idleCheckTimerRef.current !== null) {
      window.clearTimeout(idleCheckTimerRef.current);
      idleCheckTimerRef.current = null;
    }
    const reverted = isReplacementRequired || onDraftChange ? editStartValueRef.current : guess.text;
    setDraft(reverted);
    lastIdleCheckedRef.current = reverted.trim();
    if (isReplacementRequired) {
      onReplacementDraftChange?.(index, reverted);
    } else if (onDraftChange && reverted !== guess.text) {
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
    return `Claim square ${index + 1} as bingo`;
  };

  const hasPastWarning = Boolean(liveWarning?.possiblyAlreadyHappened && liveWarning.reason);
  const hasDuplicateWarning = Boolean(liveWarning?.similarToTeammate);
  const hasSelfDuplicate = Boolean(selfDuplicate && !readOnly);
  const hasActiveWarning =
    hasPastWarning ||
    hasDuplicateWarning ||
    hasSelfDuplicate ||
    Boolean(factCheckFlag) ||
    Boolean(softFlag);

  return (
    <article
      className={`relative min-w-0 overflow-hidden flex flex-col justify-between rounded-2xl border backdrop-blur-xs transition-colors ${
        isEditing ? 'max-md:col-span-2' : ''
      } ${
        warningFlashing ? 'animate-warning-flash' : ''
      } ${
        compact
          ? 'min-h-[124px] p-3.5'
          : !readOnly && !locked
            ? 'min-h-[164px] sm:min-h-[188px] p-4 sm:p-5'
            : 'min-h-[214px] sm:min-h-[242px] p-4 sm:p-5'
      } ${
        hasSelfDuplicate
          ? isEditing
            ? 'bg-surface border-amber-500 ring-2 ring-amber-500/40'
            : isConfirmed
              ? 'bg-gold-soft/95 border-amber-500 ring-1 ring-amber-500/35'
              : 'bg-amber-bg/75 border-amber-500 ring-1 ring-amber-500/35'
          : isConfirmed
            ? 'bg-gold-soft/95 border-gold/70'
            : showReviewRejectedBadge
              ? isEditing
                ? 'bg-surface border-rose-accent ring-2 ring-rose-accent/35'
                : 'bg-rose-bg/45 border-rose-line ring-1 ring-rose-accent/25 hover:border-rose-accent'
              : showReviewApprovedBadge
                ? 'bg-pine-soft/35 border-pine-line/80'
                : showReviewTribunalBadge
                  ? 'bg-amber-bg/45 border-amber-line/80'
                  : isReplacementRequired
                    ? 'bg-amber-bg/70 border-amber-400 ring-1 ring-amber-400/35'
                    : isReplacementPending
                      ? 'bg-amber-bg/85 border-amber-line'
                      : isPending
                        ? 'bg-amber-bg/90 border-amber-line hover:border-gold/75'
                        : isEditing
                          ? warningFlashing
                            ? 'bg-surface border-amber-400 ring-2 ring-amber-400/45'
                            : 'bg-surface border-gold ring-2 ring-gold/25'
                          : hasActiveWarning && !readOnly && !locked
                            ? 'bg-surface/95 border-amber-line/90 hover:border-amber-400'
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
              : isReplacementRequired
                ? 'text-amber-400 font-semibold'
                : isPending || isReplacementPending
                  ? 'text-amber-ink'
                  : 'text-ink-subtle'
          }`}
        >
          {squareNumber}
        </span>

        <div className="flex items-center gap-1.5 shrink-0">
          {showReviewApprovedBadge && (
            <span
              aria-label="Approved and locked in"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-pine-soft/85 border border-pine-line text-[10px] sm:text-[11px] font-semibold text-pine-ink leading-none whitespace-nowrap select-none"
            >
              <Lock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
              <span>Approved</span>
            </span>
          )}

          {showSoftFlagBadge && (
            <span
              aria-label="Flagged by automated check, needs tweak"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-bg border border-amber-400/75 text-[10px] sm:text-[11px] font-semibold text-amber-ink leading-none whitespace-nowrap select-none"
            >
              <AlertTriangle className="w-2.5 h-2.5 shrink-0 text-amber-400" aria-hidden="true" />
              <span>Needs tweak</span>
            </span>
          )}

          {showLiveFlagBadge && (
            <span
              aria-label="Live and flagged for quick review"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-bg/90 border border-amber-line text-[10px] sm:text-[11px] font-semibold text-amber-ink leading-none whitespace-nowrap select-none"
            >
              <Flag className="w-2.5 h-2.5 shrink-0 text-amber-400" aria-hidden="true" />
              <span>Flagged</span>
            </span>
          )}

          {showReviewRejectedBadge && (
            <span
              aria-label="Rejected, needs edit"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-bg border border-rose-line text-[10px] sm:text-[11px] font-semibold text-rose-accent leading-none whitespace-nowrap select-none"
            >
              <AlertTriangle className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
              <span>Needs edit</span>
            </span>
          )}

          {showReviewQueriedBadge && (
            <span
              aria-label="Queried by Admin, awaiting your reply"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-bg border border-amber-line text-[10px] sm:text-[11px] font-semibold text-amber-ink leading-none whitespace-nowrap select-none"
            >
              <MessageSquare className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
              <span>Queried · Awaiting reply</span>
            </span>
          )}

          {showReviewTribunalBadge && (
            <span
              aria-label="Flagged for edit"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-bg border border-amber-line text-[10px] sm:text-[11px] font-semibold text-amber-ink leading-none whitespace-nowrap select-none"
            >
              <Flag className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
              <span>Flagged</span>
            </span>
          )}

          {isReplacementRequired && (
            <span
              aria-label="Replacement prediction required"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-400/20 border border-amber-400/70 text-[10px] sm:text-[11px] font-semibold text-amber-ink leading-none whitespace-nowrap select-none"
            >
              <AlertTriangle className="w-2.5 h-2.5 shrink-0 text-amber-400" aria-hidden="true" />
              <span>Replacement Required</span>
            </span>
          )}

          {isReplacementPending && (
            <span
              aria-label="Replacement pending Group Admin approval"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gold/15 border border-amber-line text-[10px] sm:text-[11px] font-semibold text-amber-ink leading-none whitespace-nowrap select-none"
            >
              <Clock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
              <span>Pending Approval</span>
            </span>
          )}

          {isPending && (
            <span
              aria-label="Claim pending Group Admin approval"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gold/15 border border-amber-line text-[11px] font-semibold text-amber-ink leading-none whitespace-nowrap select-none"
            >
              <Clock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
              <span>Pending</span>
            </span>
          )}

          {(isOpen || isReplacementRequired) && canEdit && hasText && !isEditing && (
            <button
              type="button"
              onClick={startEditing}
              aria-label={
                isReplacementRequired
                  ? `Edit replacement prediction ${index + 1}`
                  : `Edit prediction ${index + 1}`
              }
              className="text-ink-subtle hover:text-gold-bright transition-colors p-1 -m-1 rounded focus-visible:outline-2 focus-visible:outline-gold"
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}

          {readOnly && hasText && onBanter && (
            <button
              type="button"
              onClick={onBanter}
              aria-label={
                isConfirmed
                  ? `Question claim ${index + 1} in Banter`
                  : `Question prediction ${index + 1} in Banter`
              }
              title={isConfirmed ? 'Question this claim' : 'Question in Banter'}
              className="text-ink-subtle/75 hover:text-gold-bright transition-colors p-1 -m-1 rounded focus-visible:outline-2 focus-visible:outline-gold"
            >
              <MessageSquareWarning className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}

          {readOnly && hasText && onFlagDispute && (
            <button
              type="button"
              onClick={onFlagDispute}
              aria-label={`Dispute prediction ${index + 1} in Tribunal`}
              title="Dispute in Tribunal"
              className="text-ink-subtle/75 hover:text-rose-accent transition-colors p-1 -m-1 rounded focus-visible:outline-2 focus-visible:outline-gold"
            >
              <Flag className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Prediction body / inline editor */}
      <div className="relative flex-1 min-w-0 flex flex-col justify-center my-1">
        {isEditing ? (
          <div className="flex flex-col min-w-0">
            <label htmlFor={`guess-input-${guess.id}`} className="sr-only">
              Prediction {index + 1} for {displayYear}
            </label>
            <textarea
              ref={textareaRef}
              id={`guess-input-${guess.id}`}
              value={draft}
              onChange={(e) => {
                const next = e.target.value.slice(0, LIMITS.GUESS_TEXT_MAX);
                setDraft(next);
                if (isReplacementRequired) {
                  onReplacementDraftChange?.(index, next);
                } else {
                  onDraftChange?.(index, next);
                }
              }}
              onBlur={() => {
                if (!skipBlurSaveRef.current && !canEditRejected && !(hasSoftFlag && onEditResubmitFlagged)) {
                  commitDraft();
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  cancelDraft();
                } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  if (isReplacementRequired) {
                    handleReplacementSubmitClick();
                  } else if (canEditRejected) {
                    handleRejectedResubmitClick();
                  } else if (hasSoftFlag && onEditResubmitFlagged) {
                    handleSoftFlagResubmitClick();
                  } else {
                    commitDraft();
                  }
                }
              }}
              rows={3}
              maxLength={LIMITS.GUESS_TEXT_MAX}
              placeholder={
                isReplacementRequired
                  ? `Write a new ${displayYear} replacement prediction...`
                  : `Write your ${displayYear} prediction...`
              }
              className="w-full min-w-0 resize-none rounded-lg bg-canvas border border-line-strong px-2.5 py-2 text-sm text-ink placeholder:text-ink-subtle leading-snug focus:outline-none focus:border-gold"
            />
            <p className="mt-1 text-right text-[11px] leading-none text-ink-subtle font-tabular">
              {draft.length}/{LIMITS.GUESS_TEXT_MAX}
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2 mt-2">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={cancelDraft}
                className="px-2.5 py-1 rounded-lg text-xs text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors whitespace-nowrap"
              >
                Cancel
              </button>
              {isReplacementRequired ? (
                <button
                  type="button"
                  disabled={saving || !hasDraftText || hasSelfDuplicate}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleReplacementSubmitClick}
                  className="px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap bg-gold text-gold-ink hover:bg-gold-hover disabled:opacity-50"
                >
                  Submit Replacement
                </button>
              ) : canEditRejected ? (
                <button
                  type="button"
                  disabled={saving || !hasDraftText || hasSelfDuplicate}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleRejectedResubmitClick}
                  className="px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap bg-gold text-gold-ink hover:bg-gold-hover disabled:opacity-50"
                >
                  {saving ? 'Resubmitting...' : 'Resubmit Square'}
                </button>
              ) : hasSoftFlag && onEditResubmitFlagged ? (
                <button
                  type="button"
                  disabled={saving || !hasDraftText}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleSoftFlagResubmitClick}
                  className="px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap bg-gold text-gold-ink hover:bg-gold-hover disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save & Resubmit'}
                </button>
              ) : (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={commitDraft}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    onDraftChange
                      ? 'bg-gold/15 border border-gold/55 text-gold-bright hover:bg-gold hover:text-gold-ink'
                      : 'bg-gold text-gold-ink hover:bg-gold-hover'
                  }`}
                >
                  {onDraftChange ? 'Done' : 'Save'}
                </button>
              )}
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
              <span
                className={`text-xs sm:text-sm leading-snug ${
                  isReplacementRequired ? 'text-amber-ink font-medium' : 'text-ink-subtle'
                }`}
              >
                {isReplacementRequired
                  ? `Tap to enter a new ${displayYear} prediction`
                  : `Tap to write a ${displayYear} prediction`}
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
              <p className="text-xs text-ink-subtle italic">
                {isReplacementRequired
                  ? 'Waiting for a replacement prediction'
                  : 'No prediction yet'}
              </p>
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

        {!isEditing && hasSoftFlag && softFlag ? (
          <div
            role="status"
            title={softFlag.reason}
            className="mt-2 rounded-lg bg-amber-bg/95 border border-amber-400/75 px-2.5 py-1.5 min-w-0"
          >
            <p className="inline-flex items-start gap-1 text-[11px] font-medium text-amber-ink leading-snug line-clamp-2 break-words">
              <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5 text-amber-400" aria-hidden="true" />
              <span>{softFlag.reason}</span>
            </p>
          </div>
        ) : hasPastWarning && liveWarning?.reason ? (
          <div
            role="status"
            title={liveWarning.reason}
            className="mt-2 rounded-lg bg-amber-bg/95 border border-amber-400/70 px-2.5 py-1.5 space-y-0.5 min-w-0"
          >
            <p className="inline-flex items-start gap-1 text-[10px] sm:text-[11px] font-medium text-amber-ink leading-snug break-words">
              <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5 text-amber-400" aria-hidden="true" />
              <span>
                Looks like this may have already happened in 2026: {liveWarning.reason}
              </span>
            </p>
          </div>
        ) : (
          !isEditing &&
          factCheckFlag && (
            <div
              title={factCheckFlag.reason}
              className="mt-2 rounded-lg bg-amber-bg/90 border border-amber-line/80 px-2 py-1 min-w-0"
            >
              <p className="text-[10px] sm:text-[11px] leading-snug text-amber-ink/90 line-clamp-1 break-words flex items-center gap-1">
                <AlertTriangle className="w-3 h-3 shrink-0 text-amber-400" aria-hidden="true" />
                <span className="truncate">{factCheckFlag.reason}</span>
              </p>
            </div>
          )
        )}

        {hasSelfDuplicate && selfDuplicate && (
          <div
            role="status"
            className="mt-2 rounded-lg bg-amber-bg/95 border border-amber-500/80 px-2.5 py-1.5 min-w-0"
          >
            <p className="text-[10px] sm:text-[11px] font-medium text-amber-ink leading-snug break-words">
              ⚠️ Duplicate of square #{selfDuplicate.otherSquareNumber} — tweak one so every
              prediction is unique.
            </p>
          </div>
        )}

        {hasDuplicateWarning && !readOnly && (
          <div
            role="status"
            className="mt-2 rounded-lg bg-amber-bg/95 border border-amber-400/70 px-2.5 py-1.5 min-w-0"
          >
            <p className="inline-flex items-start gap-1 text-[10px] sm:text-[11px] font-medium text-amber-ink leading-snug break-words">
              <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5 text-amber-400" aria-hidden="true" />
              <span>
                Someone else in your group already picked something very similar — tweak yours so
                it&apos;s unique!
              </span>
            </p>
          </div>
        )}

        {!isEditing && !readOnly && reviewNote && (
          <p
            className={`mt-2 rounded-lg px-2.5 py-1.5 text-[11px] leading-snug break-words border ${
              showReviewQueriedBadge
                ? 'bg-amber-bg/85 border-amber-line/80 text-amber-ink'
                : 'bg-rose-bg/85 border-rose-line/80 text-rose-accent'
            }`}
          >
            <span className="font-semibold">
              {showReviewQueriedBadge ? 'Admin query:' : 'Admin note:'}
            </span>{' '}
            {reviewNote}
          </p>
        )}

        {!isEditing && !readOnly && playerReplyNote && (
          <p className="mt-2 rounded-lg px-2.5 py-1.5 text-[11px] leading-snug break-words bg-surface-muted/80 border border-line text-ink-muted">
            <span className="font-semibold text-ink">Your reply:</span> {playerReplyNote}
          </p>
        )}

        {!isEditing && !readOnly && showReviewQueriedBadge && onReplyToQuery && (
          <button
            type="button"
            disabled={saving}
            onClick={() => onReplyToQuery(index)}
            className="mt-2.5 w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-55 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <MessageSquare className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Reply &amp; Resubmit</span>
          </button>
        )}

        {!isEditing && !readOnly && captainNote && (
          <p
            className={`mt-2 rounded-lg px-2.5 py-1.5 text-[11px] leading-snug break-words ${
              isReplacementRequired
                ? 'bg-amber-bg/95 border border-amber-400/60 text-amber-ink'
                : 'bg-rose-bg/85 border border-rose-line/80 text-rose-accent'
            }`}
          >
            <span className="font-semibold">
              {isReplacementRequired ? 'Admin note:' : 'Not yet:'}
            </span>{' '}
            {captainNote}
          </p>
        )}
      </div>

      {/* Footer: date stamp and/or soft-flag escape hatches / Claim / Confirm / Replacement */}
      {!isEditing && (hasSoftFlag || readOnly || locked || isReplacementRequired || isReplacementPending) && (
        <div
          className={`${compact ? 'mt-2 pt-2' : 'mt-3 pt-3'} border-t ${
            isConfirmed
              ? 'border-gold-line/60'
              : isReplacementRequired
                ? 'border-amber-400/50'
                : isPending || isReplacementPending
                  ? 'border-amber-line/60'
                  : 'border-line/80'
          }`}
        >
          {hasSoftFlag ? (
            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                disabled={saving}
                onClick={startEditing}
                className="w-full min-h-[34px] px-2.5 py-1.5 rounded-xl bg-gold text-gold-ink text-[11px] font-semibold hover:bg-gold-hover disabled:opacity-55 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Pencil className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>Edit &amp; Resubmit</span>
              </button>
              <div className="grid grid-cols-2 gap-1.5">
                {onSubmitFlaggedAnyway && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void onSubmitFlaggedAnyway(index)}
                    className="min-h-[32px] px-2 py-1 rounded-xl bg-canvas border border-amber-line text-amber-ink text-[10px] sm:text-[11px] font-semibold hover:bg-amber-bg hover:border-gold disabled:opacity-55 transition-colors whitespace-nowrap"
                  >
                    Submit Anyway
                  </button>
                )}
                {onAskAdminFlagged && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => onAskAdminFlagged(index)}
                    className="min-h-[32px] px-2 py-1 rounded-xl bg-surface-muted border border-line-strong text-ink-muted text-[10px] sm:text-[11px] font-semibold hover:text-ink hover:border-gold/60 disabled:opacity-55 transition-colors whitespace-nowrap"
                  >
                    Ask Admin
                  </button>
                )}
              </div>
            </div>
          ) : readOnly ? (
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
                {isReplacementRequired ? (
                  <span className="text-amber-ink font-medium">Replacement required</span>
                ) : isReplacementPending ? (
                  <span className="text-amber-ink font-medium">Replacement pending</span>
                ) : isPending ? (
                  <span className="text-amber-ink font-medium">
                    {formattedClaimedDate ? `Pending · ${formattedClaimedDate}` : 'Pending'}
                  </span>
                ) : (
                  'Open'
                )}
              </p>
            )
          ) : isReplacementRequired ? (
            <div className="flex flex-col gap-1.5">
              {hasText && onSubmitReplacement ? (
                <button
                  type="button"
                  disabled={saving || hasSelfDuplicate}
                  onClick={handleReplacementSubmitClick}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap bg-gold text-gold-ink hover:bg-gold-hover disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
                >
                  <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{saving ? 'Submitting...' : 'Submit Replacement'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={saving || !canEdit}
                  onClick={startEditing}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap bg-amber-400/20 text-amber-ink border border-amber-400/65 hover:bg-amber-400/30 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
                >
                  <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Write Replacement</span>
                </button>
              )}
            </div>
          ) : isReplacementPending ? (
            <div className="flex flex-col gap-1.5">
              {formattedClaimedDate && (
                <p className="text-[11px] sm:text-xs text-amber-ink/90 font-medium font-tabular truncate">
                  Submitted {formattedClaimedDate}
                </p>
              )}
              {canDirectConfirm && onApproveReplacement ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void onApproveReplacement(index)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap bg-gold text-gold-ink hover:bg-gold-hover disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
                >
                  <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Approve Replacement</span>
                </button>
              ) : (
                <p className="text-[11px] sm:text-xs text-amber-ink/90 font-medium leading-snug">
                  Waiting for Group Admin approval
                </p>
              )}
            </div>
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

              {canEditRejected ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={startEditing}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap bg-rose-accent text-canvas hover:opacity-90 disabled:opacity-55 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
                >
                  <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Edit &amp; Resubmit Square</span>
                </button>
              ) : isConfirmed ? (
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
              ) : (
                <button
                  type="button"
                  disabled={saving || !hasText}
                  title={!hasText ? 'No prediction written' : 'Mark that this prediction happened'}
                  onClick={(e) => onToggleBingo?.(index, e.currentTarget)}
                  className={`w-full min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold ${
                    hasText
                      ? 'bg-gold/15 text-gold-bright border border-gold/55 hover:bg-gold hover:text-gold-ink'
                      : 'bg-surface-muted/60 text-ink-subtle border border-line cursor-not-allowed opacity-65'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>It Happened!</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
