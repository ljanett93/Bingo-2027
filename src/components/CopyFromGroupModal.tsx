import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Loader2, X } from 'lucide-react';
import type { RecentGroup } from '../types/bingo';
import { fetchPlayer } from '../lib/bingoService';
import { formatFirestoreUserMessage } from '../lib/firebase';

interface CopyFromGroupModalProps {
  open: boolean;
  currentRoomName: string;
  currentDraftTexts: string[];
  squareCount?: number;
  otherGroups: RecentGroup[];
  onClose: () => void;
  onCopySelected: (selectedTexts: string[], overwriteFilled: boolean) => void;
}

export function CopyFromGroupModal({
  open,
  currentRoomName,
  currentDraftTexts,
  squareCount,
  otherGroups,
  onClose,
  onCopySelected,
}: CopyFromGroupModalProps) {
  const maxSquares = squareCount ?? currentDraftTexts.length;
  const [selectedRoomCode, setSelectedRoomCode] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sourcePredictions, setSourcePredictions] = useState<string[]>([]);
  const [checkedIndices, setCheckedIndices] = useState<number[]>([]);
  const [overwriteFilled, setOverwriteFilled] = useState(false);

  const selectedGroup = useMemo(
    () => otherGroups.find((g) => g.roomCode === selectedRoomCode) ?? otherGroups[0] ?? null,
    [otherGroups, selectedRoomCode],
  );

  const emptySlotCount = useMemo(
    () => currentDraftTexts.filter((t) => !t.trim()).length,
    [currentDraftTexts],
  );

  useEffect(() => {
    if (!open) return;
    const first = otherGroups[0]?.roomCode ?? '';
    setSelectedRoomCode(first);
    setOverwriteFilled(false);
    setCheckedIndices([]);
    setLoadError(null);
  }, [open, otherGroups]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !selectedGroup || !selectedGroup.playerId) {
      setSourcePredictions([]);
      setCheckedIndices([]);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setCheckedIndices([]);

    void fetchPlayer(selectedGroup.roomCode, selectedGroup.playerId)
      .then((player) => {
        if (cancelled) return;
        if (!player) {
          setSourcePredictions([]);
          setLoadError('Could not find your old board in that group (it may have been removed).');
          return;
        }
        const texts = player.guesses.map((g) => g.text.trim()).filter((t) => t.length > 0);
        setSourcePredictions(texts);
        // Pre-check none if board is already full, otherwise pre-check up to available empty slots
        if (emptySlotCount > 0 && texts.length > 0) {
          const initialCount = Math.min(emptySlotCount, texts.length);
          setCheckedIndices(Array.from({ length: initialCount }, (_, i) => i));
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setSourcePredictions([]);
        setLoadError(formatFirestoreUserMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, selectedGroup, emptySlotCount]);

  if (!open || typeof document === 'undefined') return null;

  const toggleIndex = (idx: number) => {
    setCheckedIndices((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx].sort((a, b) => a - b),
    );
  };

  const maxCopyable = overwriteFilled ? maxSquares : emptySlotCount;
  const selectedTexts = checkedIndices
    .map((idx) => sourcePredictions[idx])
    .filter((t): t is string => Boolean(t));
  const needsOverwrite = selectedTexts.length > emptySlotCount;
  const canSubmit = selectedTexts.length > 0 && (overwriteFilled || !needsOverwrite);

  const handleSelectAll = () => {
    if (checkedIndices.length === sourcePredictions.length) {
      setCheckedIndices([]);
    } else {
      const cap = overwriteFilled ? maxSquares : Math.max(emptySlotCount, 0);
      setCheckedIndices(
        sourcePredictions
          .slice(0, cap > 0 ? cap : sourcePredictions.length)
          .map((_, i) => i),
      );
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="copy-from-group-title"
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 print:hidden"
    >
      <button
        type="button"
        aria-label="Close copy from another group modal"
        onClick={onClose}
        className="absolute inset-0 bg-black/75 backdrop-blur-xs"
      />

      <div className="relative w-full sm:max-w-lg max-h-[90dvh] bg-surface border border-line-strong rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden animate-sheet-up">
        <div className="px-5 sm:px-6 pt-3 sm:pt-5 pb-4 border-b border-line shrink-0">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-line-strong mx-auto mb-3"
          />
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs text-ink-subtle font-tabular truncate mb-0.5">
                Into {currentRoomName} · {emptySlotCount}/{maxSquares} empty
              </p>
              <h2
                id="copy-from-group-title"
                className="text-xl sm:text-2xl font-bold text-ink flex items-center gap-2"
              >
                <Copy className="w-5 h-5 text-gold shrink-0" aria-hidden="true" />
                <span>Copy from another group</span>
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

        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-4">
          {/* Group selector */}
          <div>
            <p className="text-xs font-medium text-ink-subtle mb-2">Choose a previous group</p>
            <div className="flex flex-wrap gap-2">
              {otherGroups.map((group) => {
                const active = selectedGroup?.roomCode === group.roomCode;
                return (
                  <button
                    key={group.roomCode}
                    type="button"
                    onClick={() => setSelectedRoomCode(group.roomCode)}
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs sm:text-sm font-medium transition-colors inline-flex items-center gap-2 max-w-full ${
                      active
                        ? 'bg-gold-soft border-gold text-gold-bright'
                        : 'bg-canvas/75 border-line-strong text-ink-muted hover:text-ink hover:border-gold/50'
                    }`}
                  >
                    <span className="truncate max-w-[160px]">{group.roomName}</span>
                    <span className="font-mono text-[11px] opacity-80 shrink-0">
                      {group.roomCode}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Overwrite toggle when board already has some text */}
          {emptySlotCount < maxSquares && (
            <label className="flex items-start gap-2.5 rounded-xl bg-canvas/75 border border-line px-3.5 py-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={overwriteFilled}
                onChange={(e) => setOverwriteFilled(e.target.checked)}
                className="mt-0.5 accent-[#e4bd62] w-4 h-4 shrink-0"
              />
              <span className="text-xs sm:text-sm text-ink-muted leading-snug">
                Allow overwriting filled squares on this board
                <span className="block text-[11px] text-ink-subtle mt-0.5">
                  {emptySlotCount === 0
                    ? `All ${maxSquares} squares are filled right now — enable this to replace slots in order.`
                    : 'Off by default: copied predictions fill empty slots first.'}
                </span>
              </span>
            </label>
          )}

          {/* Source predictions */}
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2.5 text-sm text-ink-muted">
              <Loader2 className="w-4 h-4 animate-spin text-gold" aria-hidden="true" />
              <span>Loading predictions...</span>
            </div>
          ) : loadError ? (
            <p
              role="alert"
              className="text-sm text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-4 py-3"
            >
              {loadError}
            </p>
          ) : sourcePredictions.length === 0 ? (
            <p className="text-sm text-ink-subtle py-6 text-center">
              No predictions saved in {selectedGroup?.roomName ?? 'that group'} yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-ink-subtle font-tabular">
                  {checkedIndices.length} of {sourcePredictions.length} selected
                </p>
                <button
                  type="button"
                  onClick={handleSelectAll}
                  className="text-xs font-medium text-gold-bright hover:underline"
                >
                  {checkedIndices.length === sourcePredictions.length ? 'Clear all' : 'Select all'}
                </button>
              </div>

              <ul className="space-y-2">
                {sourcePredictions.map((text, idx) => {
                  const isChecked = checkedIndices.includes(idx);
                  const normalized = text.toLowerCase();
                  const alreadyOnBoard = currentDraftTexts.some(
                    (curr) => curr.trim().toLowerCase() === normalized,
                  );
                  return (
                    <li key={`${selectedGroup?.roomCode}-${idx}`}>
                      <button
                        type="button"
                        onClick={() => toggleIndex(idx)}
                        className={`w-full text-left rounded-xl border px-3.5 py-3 flex items-start gap-3 transition-colors ${
                          isChecked
                            ? 'bg-gold-soft/90 border-gold/75 text-ink'
                            : 'bg-canvas/75 border-line text-ink-muted hover:border-line-strong hover:text-ink'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                            isChecked
                              ? 'bg-gold border-gold text-gold-ink'
                              : 'bg-surface border-line-strong'
                          }`}
                        >
                          {isChecked && <Check className="w-3.5 h-3.5" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm leading-snug break-words">{text}</span>
                          {alreadyOnBoard && (
                            <span className="inline-block mt-1 text-[11px] text-amber-ink">
                              Already on this board
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>

              {needsOverwrite && !overwriteFilled && (
                <p className="text-xs text-amber-ink bg-amber-bg/90 border border-amber-line rounded-xl px-3.5 py-2.5">
                  You selected {selectedTexts.length}, but only {emptySlotCount}{' '}
                  {emptySlotCount === 1 ? 'slot is' : 'slots are'} empty. Uncheck some or turn on
                  overwrite above.
                </p>
              )}

              {maxCopyable === 0 && !overwriteFilled && (
                <p className="text-xs text-ink-subtle">
                  Each group keeps its own separate board — copying never changes your old group.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="px-5 sm:px-6 py-4 border-t border-line bg-canvas/70 flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-surface-muted border border-line-strong text-ink text-sm font-semibold hover:border-gold/50 transition-colors whitespace-nowrap"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => {
              onCopySelected(selectedTexts.slice(0, maxSquares), overwriteFilled);
              onClose();
            }}
            className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover disabled:opacity-45 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              {selectedTexts.length > 0
                ? `Copy Selected (${selectedTexts.length})`
                : 'Copy Selected'}
            </span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
