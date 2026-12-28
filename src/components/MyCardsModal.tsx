import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Layers,
  LayoutGrid,
  Loader2,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { LIMITS, type Guess, type RecentGroup } from '../types/bingo';
import {
  confirmBingoSquare,
  fetchAllUserCards,
  returnSquareToOpen,
  type UserCardEntry,
} from '../lib/bingoService';
import { formatFirestoreUserMessage } from '../lib/firebase';
import {
  countCrossedOff,
  formatCrossedDate,
  getGuessStatus,
  normalizeForSelfDuplicate,
} from '../lib/utils';

type ViewMode = 'prediction' | 'room';

interface PredictionOccurrence {
  roomCode: string;
  roomName: string;
  squareIndex: number;
  guess: Guess;
  card: UserCardEntry;
}

interface PredictionGroup {
  key: string;
  text: string;
  occurrences: PredictionOccurrence[];
  openOccurrences: PredictionOccurrence[];
  confirmedCount: number;
}

interface BulkConfirmTarget {
  text: string;
  occurrences: PredictionOccurrence[];
}

interface MyCardsModalProps {
  open: boolean;
  belowHeader: boolean;
  recentGroups: RecentGroup[];
  currentUserId: string | null;
  onOpenRoom: (roomCode: string) => void;
  onCelebrate?: (message: string) => void;
  onClose: () => void;
}

export function MyCardsModal({
  open,
  belowHeader,
  recentGroups,
  currentUserId,
  onOpenRoom,
  onCelebrate,
  onClose,
}: MyCardsModalProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('prediction');
  const [cards, setCards] = useState<UserCardEntry[]>([]);
  const [draftCount, setDraftCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [undoEntries, setUndoEntries] = useState<PredictionOccurrence[]>([]);
  const [undoBusy, setUndoBusy] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [bulkTarget, setBulkTarget] = useState<BulkConfirmTarget | null>(null);
  const [selectedRoomCodes, setSelectedRoomCodes] = useState<Record<string, boolean>>({});
  const [bulkNote, setBulkNote] = useState('');
  const [bulkSubmitting, setBulkSubmitting] = useState(false);

  const loadCards = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchAllUserCards({
        recentGroups,
        currentUserId,
      });
      setCards(result.activeCards);
      setDraftCount(result.draftCount);
      if (result.failedCount > 0 && result.activeCards.length === 0) {
        setError('Could not load your groups right now. Please try again.');
      }
    } catch (err) {
      setError(formatFirestoreUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, [recentGroups, currentUserId]);

  useEffect(() => {
    if (!open) {
      setBulkTarget(null);
      setBulkNote('');
      setStatusNote(null);
      setUndoEntries([]);
      setError(null);
      return;
    }
    void loadCards();
  }, [open, loadCards]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (bulkTarget && !bulkSubmitting) {
          e.preventDefault();
          setBulkTarget(null);
          return;
        }
        if (!bulkSubmitting) onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, bulkTarget, bulkSubmitting, onClose]);

  const predictionGroups = useMemo<PredictionGroup[]>(() => {
    const byKey = new Map<string, PredictionGroup>();
    for (const card of cards) {
      card.player.guesses.forEach((guess, squareIndex) => {
        const trimmed = guess.text.trim();
        if (!trimmed) return;
        const normKey = normalizeForSelfDuplicate(trimmed) || trimmed.toLowerCase();
        const occ: PredictionOccurrence = {
          roomCode: card.room.code,
          roomName: card.room.name,
          squareIndex,
          guess,
          card,
        };
        const existing = byKey.get(normKey);
        if (existing) {
          existing.occurrences.push(occ);
          if (getGuessStatus(guess) === 'confirmed') {
            existing.confirmedCount += 1;
          } else {
            existing.openOccurrences.push(occ);
          }
        } else {
          const isConfirmed = getGuessStatus(guess) === 'confirmed';
          byKey.set(normKey, {
            key: normKey,
            text: trimmed,
            occurrences: [occ],
            openOccurrences: isConfirmed ? [] : [occ],
            confirmedCount: isConfirmed ? 1 : 0,
          });
        }
      });
    }
    return Array.from(byKey.values()).sort((a, b) => {
      // Surface overlapping predictions (2+ rooms) first
      if (b.occurrences.length !== a.occurrences.length) {
        return b.occurrences.length - a.occurrences.length;
      }
      // Open items before fully completed items
      if ((b.openOccurrences.length > 0 ? 1 : 0) !== (a.openOccurrences.length > 0 ? 1 : 0)) {
        return b.openOccurrences.length > 0 ? 1 : -1;
      }
      return a.text.localeCompare(b.text, undefined, { sensitivity: 'base' });
    });
  }, [cards]);

  const overlapCount = useMemo(
    () => predictionGroups.filter((g) => g.occurrences.length > 1).length,
    [predictionGroups],
  );

  const totalHits = useMemo(
    () => cards.reduce((sum, c) => sum + countCrossedOff(c.player.guesses), 0),
    [cards],
  );

  const totalSquares = useMemo(
    () => cards.reduce((sum, c) => sum + c.squareCount, 0),
    [cards],
  );

  const updateLocalGuesses = (roomCode: string, nextGuesses: Guess[]) => {
    setCards((prev) =>
      prev.map((c) =>
        c.room.code === roomCode
          ? { ...c, player: { ...c.player, guesses: nextGuesses } }
          : c,
      ),
    );
  };

  const handleMarkSingle = async (occ: PredictionOccurrence) => {
    const key = `${occ.roomCode}:${occ.squareIndex}`;
    setBusyKey(key);
    setError(null);
    setStatusNote(null);
    try {
      const nextGuesses = await confirmBingoSquare(
        occ.roomCode,
        occ.card.player,
        occ.squareIndex,
      );
      updateLocalGuesses(occ.roomCode, nextGuesses);
      setUndoEntries([{ ...occ, card: { ...occ.card, player: { ...occ.card.player, guesses: nextGuesses } } }]);
      const msg = `Bingo marked in ${occ.roomName} (${occ.roomCode})`;
      setStatusNote(msg);
      onCelebrate?.(msg);
    } catch (err) {
      setError(formatFirestoreUserMessage(err));
    } finally {
      setBusyKey(null);
    }
  };

  const openBulkConfirm = (group: PredictionGroup) => {
    const initial: Record<string, boolean> = {};
    for (const occ of group.openOccurrences) {
      initial[`${occ.roomCode}:${occ.squareIndex}`] = true;
    }
    setSelectedRoomCodes(initial);
    setBulkNote('');
    setBulkTarget({
      text: group.text,
      occurrences: group.openOccurrences,
    });
  };

  const handleConfirmBulk = async () => {
    if (!bulkTarget || bulkSubmitting) return;
    const chosen = bulkTarget.occurrences.filter(
      (occ) => selectedRoomCodes[`${occ.roomCode}:${occ.squareIndex}`],
    );
    if (chosen.length === 0) {
      setBulkTarget(null);
      return;
    }

    setBulkSubmitting(true);
    setError(null);
    setStatusNote(null);
    const cleanNote = bulkNote.trim().slice(0, LIMITS.PROOF_NOTE_MAX);
    const updatedEntries: PredictionOccurrence[] = [];
    let failed = 0;

    const results = await Promise.allSettled(
      chosen.map(async (occ) => {
        const nextGuesses = await confirmBingoSquare(
          occ.roomCode,
          occ.card.player,
          occ.squareIndex,
          cleanNote ? cleanNote : undefined,
        );
        updateLocalGuesses(occ.roomCode, nextGuesses);
        updatedEntries.push({
          ...occ,
          card: { ...occ.card, player: { ...occ.card.player, guesses: nextGuesses } },
        });
      }),
    );

    for (const r of results) {
      if (r.status === 'rejected') failed += 1;
    }

    setBulkSubmitting(false);
    setBulkTarget(null);
    setBulkNote('');

    if (updatedEntries.length > 0) {
      const codesList = updatedEntries.map((e) => e.roomCode).join(', ');
      const msg =
        failed > 0
          ? `Bingo marked in ${codesList} (${failed} failed)`
          : `Bingo marked in ${codesList}`;
      setUndoEntries(updatedEntries);
      setStatusNote(msg);
      onCelebrate?.(msg);
    }
    if (failed > 0 && updatedEntries.length === 0) {
      setError('Could not update the selected groups. Please try again.');
    }
  };

  const handleUndoLast = async () => {
    if (undoEntries.length === 0 || undoBusy) return;
    setUndoBusy(true);
    setError(null);
    const toUndo = [...undoEntries];
    let undone = 0;
    const results = await Promise.allSettled(
      toUndo.map(async (occ) => {
        const nextGuesses = await returnSquareToOpen(
          occ.roomCode,
          occ.card.player,
          occ.squareIndex,
          undefined,
          { skipBanter: true },
        );
        updateLocalGuesses(occ.roomCode, nextGuesses);
        undone += 1;
      }),
    );
    const anyFailed = results.some((r) => r.status === 'rejected');
    setUndoBusy(false);
    setUndoEntries([]);
    if (undone > 0) {
      const codesList = toUndo.map((e) => e.roomCode).join(', ');
      setStatusNote(`Undid Bingo in ${codesList}`);
    }
    if (anyFailed && undone === 0) {
      setError('Could not undo right now. Open the room to revert manually.');
    }
  };

  if (!open) return null;

  const chosenBulkCount = bulkTarget
    ? bulkTarget.occurrences.filter(
        (occ) => selectedRoomCodes[`${occ.roomCode}:${occ.squareIndex}`],
      ).length
    : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="my-cards-modal-title"
      className={`fixed inset-x-0 bottom-0 flex items-end sm:items-center justify-center p-0 sm:p-4 ${
        belowHeader ? 'top-14 z-40' : 'inset-y-0 z-50'
      }`}
    >
      <button
        type="button"
        aria-label="Close My Cards"
        onClick={() => {
          if (!bulkSubmitting) onClose();
        }}
        className="absolute inset-0 bg-black/65 backdrop-blur-xs"
      />

      <div
        className={`relative w-full sm:max-w-xl bg-surface border border-line-strong rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden animate-sheet-up ${
          belowHeader
            ? 'max-h-[calc(100dvh-4.25rem)] sm:max-h-[calc(100dvh-5.5rem)]'
            : 'max-h-[92dvh]'
        }`}
      >
        {/* Header */}
        <div className="px-5 sm:px-6 pt-3 sm:pt-5 pb-4 border-b border-line shrink-0 space-y-3">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-line-strong mx-auto mb-1"
          />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Layers className="w-5 h-5 text-gold shrink-0" aria-hidden="true" />
                <h2
                  id="my-cards-modal-title"
                  className="text-xl sm:text-2xl font-bold text-ink truncate"
                >
                  Review All
                </h2>
              </div>
              <p className="text-xs sm:text-sm text-ink-subtle mt-1 font-tabular">
                {loading && cards.length === 0
                  ? 'Loading your active cards...'
                  : cards.length === 0
                    ? 'No locked cards yet across your groups.'
                    : `${cards.length} active ${cards.length === 1 ? 'card' : 'cards'} · ${totalHits}/${totalSquares} hit${
                        overlapCount > 0 ? ` · ${overlapCount} shared` : ''
                      }`}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0 -mr-1.5">
              <button
                type="button"
                onClick={() => void loadCards()}
                disabled={loading}
                aria-label="Refresh cards"
                title="Refresh"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-ink-muted hover:text-gold-bright hover:bg-surface-muted disabled:opacity-50 transition-colors"
              >
                <RefreshCw
                  className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </button>
              <button
                type="button"
                disabled={bulkSubmitting}
                onClick={onClose}
                aria-label="Close"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-surface-muted disabled:opacity-50 transition-colors"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Toggle: Group by Prediction / By Room */}
          {cards.length > 0 && (
            <div
              role="tablist"
              aria-label="Card view mode"
              className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-canvas/85 border border-line"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'prediction'}
                onClick={() => setViewMode('prediction')}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                  viewMode === 'prediction'
                    ? 'bg-gold text-gold-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Group by Prediction</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'room'}
                onClick={() => setViewMode('room')}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                  viewMode === 'room'
                    ? 'bg-gold text-gold-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>By Room</span>
              </button>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-4 space-y-4">
          {error && (
            <p
              role="alert"
              className="text-xs sm:text-sm text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3.5 py-2.5"
            >
              {error}
            </p>
          )}

          {statusNote && (
            <div
              role="status"
              className="text-xs sm:text-sm text-pine-ink bg-pine-soft border border-pine-line rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2.5"
            >
              <span className="leading-snug min-w-0">{statusNote}</span>
              <div className="flex items-center gap-1.5 shrink-0">
                {undoEntries.length > 0 && (
                  <button
                    type="button"
                    disabled={undoBusy}
                    onClick={() => void handleUndoLast()}
                    className="min-h-[28px] px-2.5 py-1 rounded-lg bg-surface/90 border border-pine-line text-ink hover:text-gold-bright hover:border-gold/60 text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-55 transition-colors"
                  >
                    {undoBusy ? (
                      <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
                    ) : (
                      <RotateCcw className="w-3 h-3 shrink-0" aria-hidden="true" />
                    )}
                    <span>Undo</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setStatusNote(null);
                    setUndoEntries([]);
                  }}
                  aria-label="Dismiss"
                  className="text-pine-ink/80 hover:text-pine-ink shrink-0"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {loading && cards.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-sm text-ink-muted">
              <Loader2 className="w-5 h-5 text-gold animate-spin" aria-hidden="true" />
              <span>Gathering your cards across groups...</span>
            </div>
          ) : cards.length === 0 ? (
            <div className="py-10 px-4 text-center rounded-2xl bg-canvas/60 border border-line space-y-2">
              <Sparkles className="w-6 h-6 text-gold-bright mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-ink">No locked cards yet</p>
              <p className="text-xs text-ink-subtle max-w-xs mx-auto leading-relaxed">
                {draftCount > 0
                  ? `You have ${draftCount} draft ${draftCount === 1 ? 'board' : 'boards'} still in progress. Submit a board to see it here.`
                  : 'Submit a board inside any group and it will appear here for quick tracking.'}
              </p>
            </div>
          ) : viewMode === 'prediction' ? (
            <ul className="space-y-2.5">
              {predictionGroups.map((group) => {
                const isOverlap = group.occurrences.length > 1;
                const allConfirmed = group.openOccurrences.length === 0;
                return (
                  <li
                    key={group.key}
                    className={`rounded-2xl border p-3.5 space-y-2.5 ${
                      allConfirmed
                        ? 'bg-gold-soft/40 border-gold/55'
                        : isOverlap
                          ? 'bg-canvas/85 border-gold/40'
                          : 'bg-canvas/65 border-line'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-semibold text-ink leading-snug break-words">
                          {group.text}
                        </p>
                        {isOverlap && (
                          <p className="text-[11px] font-medium text-gold-bright font-tabular">
                            In {group.occurrences.length} groups · {group.confirmedCount} hit
                          </p>
                        )}
                      </div>
                      {group.openOccurrences.length > 1 && (
                        <button
                          type="button"
                          onClick={() => openBulkConfirm(group)}
                          className="min-h-[30px] px-2.5 py-1 rounded-lg bg-gold text-gold-ink text-[11px] font-semibold hover:bg-gold-hover transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span>Bingo · All ({group.openOccurrences.length})</span>
                        </button>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      {group.occurrences.map((occ) => {
                        const isConfirmed = getGuessStatus(occ.guess) === 'confirmed';
                        const occKey = `${occ.roomCode}:${occ.squareIndex}`;
                        const isBusy = busyKey === occKey;
                        const hitDate = formatCrossedDate(occ.guess.crossedDate);
                        return (
                          <div
                            key={occKey}
                            className="flex items-center justify-between gap-2 rounded-xl bg-surface/85 border border-line/80 px-2.5 py-2"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenRoom(occ.roomCode);
                              }}
                              className="min-w-0 flex items-center gap-2 text-left hover:text-gold-bright transition-colors"
                            >
                              <span
                                className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold tracking-wider border shrink-0 ${
                                  isConfirmed
                                    ? 'bg-gold-soft border-gold/60 text-gold-bright'
                                    : 'bg-surface-muted border-line-strong text-ink-muted'
                                }`}
                              >
                                {occ.roomCode}
                              </span>
                              <span className="text-xs font-medium text-ink truncate">
                                {occ.roomName}
                              </span>
                            </button>

                            {isConfirmed ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gold-soft border border-gold/60 text-[10px] font-bold text-gold-bright shrink-0 font-tabular">
                                <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span>{hitDate || 'Bingo'}</span>
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleMarkSingle(occ)}
                                className="min-h-[28px] px-2.5 py-1 rounded-lg bg-surface-muted border border-line-strong hover:border-gold/70 hover:text-gold-bright text-[11px] font-semibold text-ink disabled:opacity-55 transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                              >
                                {isBusy ? (
                                  <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
                                ) : (
                                  <Sparkles className="w-3 h-3 text-gold shrink-0" aria-hidden="true" />
                                )}
                                <span>It Happened!</span>
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <ul className="space-y-3">
              {cards.map((card) => {
                const hits = countCrossedOff(card.player.guesses);
                return (
                  <li
                    key={card.room.code}
                    className="rounded-2xl bg-canvas/70 border border-line overflow-hidden"
                  >
                    <div className="px-3.5 py-2.5 border-b border-line/80 flex items-center justify-between gap-2 bg-surface/65">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <h3 className="text-sm font-bold text-ink truncate">
                            {card.room.name}
                          </h3>
                          <span className="px-1.5 py-0.5 rounded-md bg-surface-muted border border-line-strong font-mono text-[10px] font-bold tracking-wider text-ink-muted shrink-0">
                            {card.room.code}
                          </span>
                        </div>
                        <p className="text-[11px] text-ink-subtle font-tabular mt-0.5">
                          {hits}/{card.squareCount} hit
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenRoom(card.room.code);
                        }}
                        className="min-h-[30px] px-2.5 py-1 rounded-lg bg-surface-muted border border-line-strong hover:border-gold/60 text-[11px] font-semibold text-ink hover:text-gold-bright transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                      >
                        <span>Open</span>
                        <ArrowUpRight className="w-3 h-3 shrink-0" aria-hidden="true" />
                      </button>
                    </div>

                    <ul className="divide-y divide-line/60">
                      {card.player.guesses.map((guess, squareIndex) => {
                        const isConfirmed = getGuessStatus(guess) === 'confirmed';
                        const occKey = `${card.room.code}:${squareIndex}`;
                        const isBusy = busyKey === occKey;
                        const hitDate = formatCrossedDate(guess.crossedDate);
                        const occ: PredictionOccurrence = {
                          roomCode: card.room.code,
                          roomName: card.room.name,
                          squareIndex,
                          guess,
                          card,
                        };
                        return (
                          <li
                            key={guess.id}
                            className="px-3.5 py-2.5 flex items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0 flex items-start gap-2">
                              <span className="text-[11px] font-mono text-ink-subtle pt-0.5 shrink-0">
                                {String(squareIndex + 1).padStart(2, '0')}
                              </span>
                              <p
                                className={`text-xs sm:text-sm leading-snug break-words ${
                                  isConfirmed ? 'text-gold-bright font-medium' : 'text-ink'
                                }`}
                              >
                                {guess.text}
                              </p>
                            </div>
                            {isConfirmed ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gold-soft border border-gold/60 text-[10px] font-bold text-gold-bright shrink-0 font-tabular">
                                <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span>{hitDate || 'Bingo'}</span>
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleMarkSingle(occ)}
                                className="min-h-[28px] px-2.5 py-1 rounded-lg bg-surface-muted border border-line-strong hover:border-gold/70 hover:text-gold-bright text-[11px] font-semibold text-ink disabled:opacity-55 transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                              >
                                {isBusy ? (
                                  <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
                                ) : (
                                  <Sparkles className="w-3 h-3 text-gold shrink-0" aria-hidden="true" />
                                )}
                                <span>It Happened!</span>
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </li>
                );
              })}
            </ul>
          )}

          {cards.length > 0 && draftCount > 0 && (
            <p className="text-[11px] text-ink-subtle text-center pt-1">
              {draftCount} unsubmitted draft {draftCount === 1 ? 'board is' : 'boards are'} hidden here — finish &amp; submit inside that group to add it.
            </p>
          )}
        </div>
      </div>

      {/* Confirmation step before applying a hit across overlapping rooms */}
      {bulkTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-hit-title"
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <button
            type="button"
            aria-label="Cancel bulk mark"
            disabled={bulkSubmitting}
            onClick={() => setBulkTarget(null)}
            className="absolute inset-0 bg-black/75 backdrop-blur-xs"
          />
          <div className="relative w-full sm:max-w-md bg-surface border border-line-strong rounded-t-3xl sm:rounded-2xl overflow-hidden animate-sheet-up">
            <div className="px-5 py-4 border-b border-line flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-amber-ink shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <h3 id="bulk-hit-title" className="text-base font-bold text-ink">
                  Confirm Hit Across Groups
                </h3>
                <p className="text-xs text-ink-subtle mt-0.5 leading-snug">
                  Group rules can differ — untick any room where this prediction doesn&apos;t count yet.
                </p>
              </div>
            </div>

            <div className="px-5 py-4 space-y-3 max-h-[60dvh] overflow-y-auto">
              <div className="rounded-xl bg-canvas/85 border border-line px-3.5 py-2.5">
                <p className="text-xs sm:text-sm font-semibold text-gold-bright break-words">
                  &ldquo;{bulkTarget.text}&rdquo;
                </p>
              </div>

              <ul className="space-y-2">
                {bulkTarget.occurrences.map((occ) => {
                  const key = `${occ.roomCode}:${occ.squareIndex}`;
                  const checked = Boolean(selectedRoomCodes[key]);
                  return (
                    <li key={key}>
                      <label className="flex items-center gap-3 rounded-xl bg-canvas/70 border border-line px-3 py-2.5 cursor-pointer hover:border-gold/50 transition-colors">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={bulkSubmitting}
                          onChange={(e) =>
                            setSelectedRoomCodes((prev) => ({
                              ...prev,
                              [key]: e.target.checked,
                            }))
                          }
                          className="w-4 h-4 accent-gold rounded shrink-0"
                        />
                        <div className="min-w-0 flex-1 flex items-center justify-between gap-2">
                          <span className="text-sm font-medium text-ink truncate">
                            {occ.roomName}
                          </span>
                          <span className="px-1.5 py-0.5 rounded-md bg-surface-muted border border-line-strong font-mono text-[10px] font-bold tracking-wider text-ink-muted shrink-0">
                            {occ.roomCode}
                          </span>
                        </div>
                      </label>
                    </li>
                  );
                })}
              </ul>

              <div>
                <label
                  htmlFor="bulk-hit-note"
                  className="block text-xs font-medium text-ink-muted mb-1"
                >
                  Shared proof or note (optional)
                </label>
                <input
                  id="bulk-hit-note"
                  type="text"
                  maxLength={LIMITS.PROOF_NOTE_MAX}
                  value={bulkNote}
                  disabled={bulkSubmitting}
                  onChange={(e) => setBulkNote(e.target.value.slice(0, LIMITS.PROOF_NOTE_MAX))}
                  placeholder="e.g., BBC News link or short note"
                  className="w-full rounded-xl bg-canvas border border-line-strong px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-line bg-canvas/70 flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2">
              <button
                type="button"
                disabled={bulkSubmitting}
                onClick={() => setBulkTarget(null)}
                className="flex-1 min-h-[42px] px-4 py-2 rounded-xl bg-surface-muted border border-line-strong text-sm font-semibold text-ink hover:border-gold/50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkSubmitting || chosenBulkCount === 0}
                onClick={() => void handleConfirmBulk()}
                className="flex-1 min-h-[42px] px-4 py-2 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {bulkSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                    <span>Marking...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                      Mark {chosenBulkCount} {chosenBulkCount === 1 ? 'Group' : 'Groups'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
