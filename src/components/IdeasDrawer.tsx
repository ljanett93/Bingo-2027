import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Lightbulb, Plus, X } from 'lucide-react';

type IdeaCategory = 'sport' | 'morbid' | 'politics' | 'climate' | 'ai' | 'pop' | 'wildcards';

interface IdeaTab {
  id: IdeaCategory;
  label: string;
  tagline: string;
  ideas: string[];
}

const IDEA_TABS: IdeaTab[] = [
  {
    id: 'sport',
    label: 'Sport',
    tagline: 'Concrete 2027 sporting calls.',
    ideas: [
      "France win the Men's Rugby World Cup",
      'England lose The Ashes',
      'Europe win the Ryder Cup in Ireland',
    ],
  },
  {
    id: 'morbid',
    label: 'Morbid',
    tagline: 'Straight-up Hogmanay death pool picks.',
    ideas: [
      'David Attenborough dies',
      'Keith Richards dies',
      'Clint Eastwood dies',
    ],
  },
  {
    id: 'politics',
    label: 'UK & Politics',
    tagline: 'Major political shifts and leadership shake-ups.',
    ideas: [
      'Donald Trump leaves office early or is impeached',
      'Andy Burnham calls a snap General Election in 2027',
      'A UK Chancellor resigns or is replaced in 2027',
    ],
  },
  {
    id: 'climate',
    label: 'Climate',
    tagline: 'Extreme weather and headline climate records.',
    ideas: [
      'A massive snowstorm (Beast from the East-style) hits the UK',
      'The UK breaks its all-time hottest temperature record (over 40.3°C)',
      'A Met Office red weather warning hits Edinburgh or central Scotland',
    ],
  },
  {
    id: 'ai',
    label: 'Future & AI',
    tagline: 'Tech milestones you can verify on the news.',
    ideas: [
      'An AI-generated song reaches UK Official Chart #1',
      'Fully driverless robotaxis (no safety driver) launch publicly in London',
      'Apple launches smart glasses',
    ],
  },
  {
    id: 'pop',
    label: 'Pop Culture',
    tagline: 'Big launches, tour drama, and awards-season swings.',
    ideas: [
      'GTA 6 Online officially launches before the end of 2027',
      "Oasis cancel or postpone a date on their Live '27 tour",
      'A film based on a video game wins a major Oscar in 2027',
    ],
  },
  {
    id: 'wildcards',
    label: 'Wildcards',
    tagline: 'High-drama swings for 2027.',
    ideas: [
      'Bitcoin hits $150,000 (or drops below $40,000)',
      'A major UK airline or bank suffers a 24-hour outage in 2027',
      'A bright Northern Lights display is clearly visible from Edinburgh in 2027',
    ],
  },
];

interface IdeasDrawerProps {
  open: boolean;
  currentDraftTexts: string[];
  onClose: () => void;
  onUseIdea: (idea: string) => number | null;
}

export function IdeasDrawer({
  open,
  currentDraftTexts,
  onClose,
  onUseIdea,
}: IdeasDrawerProps) {
  const [activeTab, setActiveTab] = useState<IdeaCategory>('sport');
  const [addedNote, setAddedNote] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setAddedNote(null);
    }
  }, [open]);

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
          <div className="flex items-start justify-between gap-4">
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
                <span>2027 Ideas</span>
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

          <p className="text-xs text-ink-subtle">{currentTab.tagline}</p>

          <ul className="space-y-2.5">
            {currentTab.ideas.map((idea) => {
              const alreadyUsed = currentDraftTexts.some(
                (t) => t.trim().toLowerCase() === idea.toLowerCase(),
              );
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
        </div>

        <div className="px-5 sm:px-6 py-3.5 border-t border-line bg-canvas/70 shrink-0 flex items-center justify-between gap-3">
          <p className="text-xs text-ink-subtle">Tap Save Draft after adding ideas.</p>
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
