import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Lightbulb, Loader2, Plus, RefreshCw, X } from 'lucide-react';
import { IDEA_TABS, type IdeaCategory } from '../data/ideasPool';
import { LIMITS } from '../types/bingo';
import {
  loadStaleIdeasFromFirestore,
  normalizeIdeaKey,
  readLocalStaleIdeaKeys,
  verifyIdeasBatch,
} from '../lib/factCheck';

const IDEAS_PER_BATCH = 7;

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function sameOrder(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((val, idx) => val === b[idx]);
}

function dealFreshIdeas(
  pool: string[],
  excludedTextsLower: Set<string>,
  staleKeys: Set<string>,
  previousBatch: string[],
  count = IDEAS_PER_BATCH,
): string[] {
  const available = pool.filter((idea) => {
    const key = normalizeIdeaKey(idea);
    return !excludedTextsLower.has(key) && !staleKeys.has(key);
  });
  if (available.length === 0) return [];
  if (available.length === 1) return available;

  const targetCount = Math.min(count, available.length);
  const prevSet = new Set(previousBatch);
  const unseen = available.filter((idea) => !prevSet.has(idea));
  const seen = available.filter((idea) => prevSet.has(idea));

  let candidate: string[];
  if (unseen.length >= targetCount) {
    candidate = shuffleArray(unseen).slice(0, targetCount);
  } else {
    candidate = [
      ...shuffleArray(unseen),
      ...shuffleArray(seen).slice(0, targetCount - unseen.length),
    ];
    candidate = shuffleArray(candidate);
  }

  let attempts = 0;
  while (sameOrder(candidate, previousBatch) && attempts < 8) {
    candidate = shuffleArray(available).slice(0, targetCount);
    attempts += 1;
  }
  if (sameOrder(candidate, previousBatch) && candidate.length >= 2) {
    candidate = [...candidate.slice(1), candidate[0]];
  }

  return candidate;
}

interface IdeasDrawerProps {
  open: boolean;
  currentDraftTexts: string[];
  seasonYear?: number;
  onClose: () => void;
  onUseIdea: (idea: string) => number | null;
}

export function IdeasDrawer({
  open,
  currentDraftTexts,
  seasonYear = LIMITS.DEFAULT_SEASON_YEAR,
  onClose,
  onUseIdea,
}: IdeasDrawerProps) {
  const [activeTab, setActiveTab] = useState<IdeaCategory>('sport');
  const [displayedIdeas, setDisplayedIdeas] = useState<string[]>([]);
  const [addedNote, setAddedNote] = useState<string | null>(null);
  const [isSpinning, setIsSpinning] = useState(false);
  const [verifying, setVerifying] = useState(false);

  const lastBatchByTabRef = useRef<Partial<Record<IdeaCategory, string[]>>>({});
  const currentDraftTextsRef = useRef<string[]>(currentDraftTexts);
  const staleKeysRef = useRef<Set<string>>(readLocalStaleIdeaKeys());
  const spinTimerRef = useRef<number | null>(null);
  const verifyRunRef = useRef(0);

  currentDraftTextsRef.current = currentDraftTexts;

  const verifyDisplayedBatch = useCallback(async (tabId: IdeaCategory, batch: string[]) => {
    if (batch.length === 0) return;
    const runId = ++verifyRunRef.current;
    setVerifying(true);
    try {
      const stale = await verifyIdeasBatch(batch);
      if (verifyRunRef.current !== runId) return;
      stale.forEach((key) => staleKeysRef.current.add(key));

      const flaggedInBatch = batch.filter((idea) => stale.has(normalizeIdeaKey(idea)));
      if (flaggedInBatch.length > 0) {
        const tab = IDEA_TABS.find((t) => t.id === tabId) ?? IDEA_TABS[0];
        const excluded = new Set(
          currentDraftTextsRef.current
            .map((t) => normalizeIdeaKey(t))
            .filter((t) => t.length > 0),
        );
        const kept = batch.filter((idea) => !stale.has(normalizeIdeaKey(idea)));
        const usedKeys = new Set(kept.map((idea) => normalizeIdeaKey(idea)));
        const replacementsPool = shuffleArray(
          tab.ideas.filter((idea) => {
            const key = normalizeIdeaKey(idea);
            return (
              !excluded.has(key) &&
              !staleKeysRef.current.has(key) &&
              !usedKeys.has(key)
            );
          }),
        );
        const needed = Math.max(0, IDEAS_PER_BATCH - kept.length);
        const replaced = [...kept, ...replacementsPool.slice(0, needed)];
        lastBatchByTabRef.current[tabId] = replaced;
        setDisplayedIdeas(replaced);
      }
    } finally {
      if (verifyRunRef.current === runId) {
        setVerifying(false);
      }
    }
  }, []);

  const dealForTab = useCallback(
    (tabId: IdeaCategory) => {
      const tab = IDEA_TABS.find((t) => t.id === tabId) ?? IDEA_TABS[0];
      const excluded = new Set(
        currentDraftTextsRef.current
          .map((t) => normalizeIdeaKey(t))
          .filter((t) => t.length > 0),
      );
      const prev = lastBatchByTabRef.current[tab.id] ?? [];
      const nextBatch = dealFreshIdeas(
        tab.ideas,
        excluded,
        staleKeysRef.current,
        prev,
        IDEAS_PER_BATCH,
      );
      lastBatchByTabRef.current[tab.id] = nextBatch;
      setDisplayedIdeas(nextBatch);
      void verifyDisplayedBatch(tab.id, nextBatch);
    },
    [verifyDisplayedBatch],
  );

  useEffect(() => {
    if (open) {
      let cancelled = false;
      void loadStaleIdeasFromFirestore().then(({ stale }) => {
        if (cancelled) return;
        stale.forEach((key) => staleKeysRef.current.add(key));
        // If any currently displayed idea was discovered stale in Firestore, re-deal immediately
        setDisplayedIdeas((curr) => {
          const hasStale = curr.some((idea) => staleKeysRef.current.has(normalizeIdeaKey(idea)));
          if (!hasStale) return curr;
          const tab = IDEA_TABS.find((t) => t.id === activeTab) ?? IDEA_TABS[0];
          const excluded = new Set(
            currentDraftTextsRef.current
              .map((t) => normalizeIdeaKey(t))
              .filter((t) => t.length > 0),
          );
          const refreshed = dealFreshIdeas(
            tab.ideas,
            excluded,
            staleKeysRef.current,
            curr,
            IDEAS_PER_BATCH,
          );
          lastBatchByTabRef.current[tab.id] = refreshed;
          return refreshed;
        });
      });
      dealForTab(activeTab);
      return () => {
        cancelled = true;
      };
    } else {
      verifyRunRef.current += 1;
      setVerifying(false);
      setAddedNote(null);
      setIsSpinning(false);
    }
  }, [open, activeTab, dealForTab]);

  useEffect(() => {
    return () => {
      if (spinTimerRef.current !== null) {
        window.clearTimeout(spinTimerRef.current);
      }
    };
  }, []);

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

  if (!open || typeof document === 'undefined') return null;

  const totalSquares = currentDraftTexts.length;
  const emptyCount = currentDraftTexts.filter((t) => !t.trim()).length;
  const boardFull = emptyCount === 0;
  const currentTab = IDEA_TABS.find((t) => t.id === activeTab) ?? IDEA_TABS[0];

  const excludedNow = new Set(
    currentDraftTexts
      .map((t) => normalizeIdeaKey(t))
      .filter((t) => t.length > 0),
  );
  const validPool = currentTab.ideas.filter((idea) => {
    const key = normalizeIdeaKey(idea);
    return !staleKeysRef.current.has(key);
  });
  const availablePoolCount = validPool.filter(
    (idea) => !excludedNow.has(normalizeIdeaKey(idea)),
  ).length;

  const handleShuffle = () => {
    if (availablePoolCount === 0) return;
    dealForTab(activeTab);
    setIsSpinning(true);
    if (spinTimerRef.current !== null) {
      window.clearTimeout(spinTimerRef.current);
    }
    spinTimerRef.current = window.setTimeout(() => {
      setIsSpinning(false);
      spinTimerRef.current = null;
    }, 320);
  };

  const handleUse = (idea: string) => {
    const slotIndex = onUseIdea(idea);
    if (slotIndex !== null) {
      const msg = `Added to square ${String(slotIndex + 1).padStart(2, '0')}!`;
      setAddedNote(msg);
      window.setTimeout(() => {
        setAddedNote((prev) => (prev === msg ? null : prev));
      }, 2200);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ideas-drawer-title"
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 print:hidden"
    >
      <button
        type="button"
        aria-label="Close ideas drawer"
        onClick={onClose}
        className="absolute inset-0 bg-black/75 backdrop-blur-xs"
      />

      <div className="relative w-full sm:max-w-lg max-h-[88dvh] bg-surface border border-line-strong rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden animate-sheet-up">
        <div className="px-5 sm:px-6 pt-3 sm:pt-5 pb-3.5 border-b border-line shrink-0">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-line-strong mx-auto mb-3"
          />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs text-ink-subtle font-tabular mb-0.5">
                {boardFull
                  ? `All ${totalSquares} squares filled`
                  : `${emptyCount} empty ${emptyCount === 1 ? 'square' : 'squares'} left`}
                {addedNote && (
                  <span className="text-gold-bright font-medium"> · {addedNote}</span>
                )}
              </p>
              <h2
                id="ideas-drawer-title"
                className="text-xl sm:text-2xl font-bold text-ink flex items-center gap-2"
              >
                <Lightbulb className="w-5 h-5 text-gold shrink-0" aria-hidden="true" />
                <span>{seasonYear} Ideas</span>
              </h2>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleShuffle}
                disabled={availablePoolCount === 0}
                aria-label="Shuffle ideas"
                className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-surface-muted border border-line-strong text-xs font-semibold text-ink hover:border-gold/60 hover:text-gold-bright transition-colors inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 shrink-0 transition-transform duration-300 ${
                    isSpinning ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
                <span>Shuffle</span>
              </button>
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

          {/* 7 horizontally scrollable category pills */}
          <div
            role="tablist"
            aria-label="Idea categories"
            className="mt-4 -mx-5 px-5 sm:-mx-6 sm:px-6 flex items-center gap-2 overflow-x-auto pb-0.5 snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {IDEA_TABS.map((tab) => {
              const active = tab.id === activeTab;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={(e) => {
                    setActiveTab(tab.id);
                    e.currentTarget.scrollIntoView({
                      behavior: 'smooth',
                      block: 'nearest',
                      inline: 'center',
                    });
                  }}
                  className={`snap-start min-h-[38px] px-3.5 py-1.5 rounded-full border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold ${
                    active
                      ? 'bg-gold border-gold text-gold-ink'
                      : 'bg-canvas/85 border-line-strong text-ink-muted hover:text-ink hover:border-gold/50'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-4 space-y-3">
          {boardFull && (
            <p className="text-xs sm:text-sm text-amber-ink bg-amber-bg/90 border border-amber-line rounded-xl px-3.5 py-2.5 leading-snug">
              All {totalSquares} squares are full — clear a square first to drop in another idea.
            </p>
          )}

          <div className="flex items-center justify-between gap-2 text-xs text-ink-subtle">
            <p className="min-w-0 truncate">{currentTab.tagline}</p>
            <span className="font-tabular shrink-0 inline-flex items-center gap-1.5">
              {verifying && (
                <Loader2 className="w-3 h-3 animate-spin text-gold-bright shrink-0" aria-hidden="true" />
              )}
              <span>
                Showing {displayedIdeas.length} of {validPool.length}
              </span>
            </span>
          </div>

          {displayedIdeas.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-line-strong bg-canvas/55 px-4 py-8 text-center">
              <p className="text-sm font-medium text-ink">
                You&apos;ve already used every idea in {currentTab.label}!
              </p>
              <p className="text-xs text-ink-subtle mt-1">
                Try switching to another category for fresh picks.
              </p>
            </div>
          ) : (
            <ul className="space-y-2.5">
              {displayedIdeas.map((idea) => {
                const alreadyUsed = excludedNow.has(normalizeIdeaKey(idea));
                return (
                  <li
                    key={idea}
                    className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 transition-colors ${
                      alreadyUsed
                        ? 'bg-gold-soft/65 border-gold/45'
                        : 'bg-canvas/75 border-line hover:border-line-strong'
                    }`}
                  >
                    <p className="text-sm text-ink leading-snug break-words min-w-0 flex-1">
                      {idea}
                    </p>
                    <button
                      type="button"
                      disabled={alreadyUsed || boardFull}
                      onClick={() => handleUse(idea)}
                      className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 disabled:opacity-50 ${
                        alreadyUsed
                          ? 'bg-canvas/70 border border-gold/50 text-gold-bright'
                          : 'bg-gold/15 border border-gold/60 text-gold-bright hover:bg-gold hover:text-gold-ink'
                      }`}
                    >
                      {alreadyUsed ? (
                        <>
                          <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Added</span>
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Use</span>
                        </>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="px-5 sm:px-6 py-3.5 border-t border-line bg-canvas/70 shrink-0 flex items-center justify-between gap-3">
          <p className="text-xs text-ink-subtle">Ideas auto-save to your board.</p>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-surface-muted border border-line-strong text-ink text-xs sm:text-sm font-semibold hover:border-gold/50 transition-colors whitespace-nowrap"
          >
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
