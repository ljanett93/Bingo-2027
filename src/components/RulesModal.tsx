import { useEffect, useState } from 'react';
import {
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Gavel,
  ShieldCheck,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import type { Room } from '../types/bingo';
import { formatFinishAt, normalizeSeasonYear } from '../lib/utils';

type RulesTabId = 'golden' | 'captain' | 'tribunal' | 'winning';

interface RulesModalProps {
  open: boolean;
  room: Room | null;
  onClose: () => void;
}

const TABS: { id: RulesTabId; label: string; shortLabel: string }[] = [
  { id: 'golden', label: 'Golden Rules', shortLabel: 'Golden Rules' },
  { id: 'captain', label: 'Admin & Co-admin', shortLabel: 'Admin & Co-admin' },
  { id: 'tribunal', label: 'Disputes Tribunal', shortLabel: 'Tribunal' },
  { id: 'winning', label: 'Winning & Finish', shortLabel: 'Winning' },
];

function getGoldenRules(seasonYear: number) {
  return [
    {
      title: 'No Old News',
      body: `Predictions must happen in ${seasonYear} (nothing from ${seasonYear - 1}).`,
    },
    {
      title: 'Keep It Original',
      body: 'Unique picks only—no duplicates in the group.',
    },
    {
      title: 'Clear Yes or No',
      body: 'Objective and specific, no grey areas or opinions.',
    },
    {
      title: 'No Dead Certs',
      body: 'Skip guaranteed events (e.g., "It rains in Scotland").',
    },
    {
      title: 'Any Scale Goes',
      body: 'Group, local, national, or global—as long as it’s measurable.',
    },
    {
      title: 'Sealed Until Ready',
      body: 'Other boards stay hidden until everyone is submitted and approved.',
    },
  ];
}

export function RulesModal({ open, room, onClose }: RulesModalProps) {
  const [activeTab, setActiveTab] = useState<RulesTabId>('golden');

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

  if (!open) return null;

  const seasonYear = normalizeSeasonYear(room?.seasonYear);
  const goldenRules = getGoldenRules(seasonYear);
  const formattedFinish = formatFinishAt(room?.finishAt, seasonYear);
  const isFinalised = Boolean(room?.gameFinalised);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="rules-modal-title"
      className="fixed inset-x-0 top-14 bottom-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Close rules"
        onClick={onClose}
        className="absolute inset-0 bg-black/65 backdrop-blur-xs"
      />

      {/* Sheet / Modal */}
      <div className="relative w-full sm:max-w-xl max-h-[calc(100dvh-4.25rem)] sm:max-h-[calc(100dvh-6rem)] bg-surface border border-line-strong rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden animate-sheet-up">
        {/* Header */}
        <div className="px-5 sm:px-6 pt-3 sm:pt-5 pb-4 border-b border-line shrink-0">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-line-strong mx-auto mb-3"
          />
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              {room && (
                <p className="text-xs text-ink-subtle truncate mb-1">
                  {room.name}
                </p>
              )}
              <h2
                id="rules-modal-title"
                className="text-xl sm:text-2xl font-bold text-ink flex items-center gap-2"
              >
                <BookOpen className="w-5 h-5 text-gold shrink-0" aria-hidden="true" />
                <span>Bells Bingo Rules</span>
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-gold-soft border border-gold/65 font-mono text-xs font-bold text-gold-bright font-tabular leading-none">
                  {seasonYear}
                </span>
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close rules modal"
              className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          {/* 4 Sub-Tab Buttons */}
          <div
            role="tablist"
            aria-label="Rules sections"
            className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-xl bg-canvas border border-line"
          >
            {TABS.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-semibold leading-tight transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-gold ${
                    selected
                      ? 'bg-gold text-gold-ink'
                      : 'text-ink-muted hover:text-ink hover:bg-surface-muted/70'
                  }`}
                >
                  <span className="sm:hidden">{tab.shortLabel}</span>
                  <span className="hidden sm:inline">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5">
          {activeTab === 'golden' && (
            <div role="tabpanel" aria-label="Golden Rules" className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-gold-bright mb-1">
                <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Six Golden Rules</span>
              </div>
              <ul className="divide-y divide-line rounded-2xl bg-canvas/70 border border-line overflow-hidden">
                {goldenRules.map((rule, idx) => (
                  <li key={rule.title} className="px-4 py-3 flex items-start gap-3">
                    <span className="font-mono text-xs font-semibold text-gold-bright font-tabular mt-0.5 shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ink leading-snug">
                        {rule.title}
                      </p>
                      <p className="text-xs sm:text-sm text-ink-muted leading-relaxed mt-0.5">
                        {rule.body}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {activeTab === 'captain' && (
            <div role="tabpanel" aria-label="Admin and Co-admin" className="space-y-4">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-gold-bright">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Running the Group</span>
              </div>

              <div className="rounded-2xl bg-canvas/70 border border-line divide-y divide-line overflow-hidden">
                <div className="px-4 py-3.5 flex items-start gap-3">
                  <CheckCircle2 className="w-4 h-4 text-gold shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="text-sm text-ink-muted leading-relaxed">
                    The <span className="font-semibold text-ink">Group Admin</span> can review
                    each square on a player&apos;s bingo card or reject a bingo claim.
                  </p>
                </div>
                <div className="px-4 py-3.5 flex items-start gap-3">
                  <CheckCircle2 className="w-4 h-4 text-gold shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="text-sm text-ink-muted leading-relaxed">
                    If unsure or expecting debate, the Admin can refer a square or claim to the{' '}
                    <span className="font-semibold text-ink">Disputes Tribunal</span>.
                  </p>
                </div>
                <div className="px-4 py-3.5 flex items-start gap-3">
                  <CheckCircle2 className="w-4 h-4 text-gold shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="text-sm text-ink-muted leading-relaxed">
                    The Admin can delegate specific powers to a{' '}
                    <span className="font-semibold text-ink">Co-admin</span> at any time, and
                    reclaim control whenever they want.
                  </p>
                </div>
              </div>

              <p className="text-xs text-ink-subtle leading-relaxed">
                While delegated, the active Co-admin shows a subtle{' '}
                <span className="font-medium text-ink-muted">Co-admin</span> badge on the Group
                Wall and gets whichever permissions (approvals, reviewing boards, or adjusting
                dates) the Group Admin has granted.
              </p>
            </div>
          )}

          {activeTab === 'tribunal' && (
            <div role="tabpanel" aria-label="Disputes Tribunal" className="space-y-4">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-gold-bright">
                <Gavel className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Disputes Tribunal</span>
              </div>

              <p className="text-sm text-ink-muted leading-relaxed">
                Dedicated board of active and resolved disputes, each with its own{' '}
                <span className="font-semibold text-ink">vote system</span> (Grant / Reject or
                Uphold / Overturn) and <span className="font-semibold text-ink">mini chat</span>.
              </p>

              <div className="space-y-3">
                <div className="rounded-2xl bg-pine-soft/45 border border-pine-line/80 px-4 py-3.5">
                  <p className="text-sm font-semibold text-ink">Admin-referred claims</p>
                  <p className="text-xs sm:text-sm text-ink-muted leading-relaxed mt-1">
                    If votes are split <span className="font-semibold text-pine-ink">50/50</span>,
                    the <span className="font-semibold text-ink">Bingo is granted</span>.
                  </p>
                </div>

                <div className="rounded-2xl bg-amber-bg/75 border border-amber-line/80 px-4 py-3.5">
                  <p className="text-sm font-semibold text-ink">Player-raised disputes</p>
                  <p className="text-xs sm:text-sm text-ink-muted leading-relaxed mt-1">
                    Against another player&apos;s card or granted bingo: if votes are split{' '}
                    <span className="font-semibold text-amber-ink">50/50</span>, it escalates back
                    to the <span className="font-semibold text-ink">Group Admin</span>, who
                    decides whether to delete the square (forcing a replacement) or remove the
                    bingo claim.
                  </p>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'winning' && (
            <div role="tabpanel" aria-label="Winning and Finish" className="space-y-4">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-gold-bright">
                <Trophy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Winning &amp; Finish</span>
              </div>

              <div className="rounded-2xl bg-gold-soft/45 border border-gold/55 px-4 py-3.5 flex items-start gap-3">
                <CalendarClock className="w-5 h-5 text-gold-bright shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-wider font-semibold text-gold-bright">
                    {isFinalised ? 'Official Finish Confirmed' : 'Agreed Finish'}
                  </p>
                  <p className="text-base font-bold text-ink font-tabular mt-0.5">
                    Agreed finish: {formattedFinish}
                  </p>
                  {isFinalised && (
                    <p className="text-xs text-pine-ink mt-1 font-medium">
                      All bingos are confirmed in — final standings are official.
                    </p>
                  )}
                </div>
              </div>

              <div className="rounded-2xl bg-canvas/70 border border-line divide-y divide-line overflow-hidden">
                <div className="px-4 py-3.5">
                  <p className="text-sm font-semibold text-ink">1 Granted Bingo = 1 Point</p>
                  <p className="text-xs sm:text-sm text-ink-muted leading-relaxed mt-0.5">
                    Highest total points on the agreed finish date wins.
                  </p>
                </div>
                <div className="px-4 py-3.5">
                  <p className="text-sm font-semibold text-ink">Official Close</p>
                  <p className="text-xs sm:text-sm text-ink-muted leading-relaxed mt-0.5">
                    The game only officially closes once the finish date/time passes{' '}
                    <span className="font-semibold text-ink">AND</span> the Group Admin taps{' '}
                    <span className="font-semibold text-ink">
                      &ldquo;Confirm All Bingos Are In&rdquo;
                    </span>
                    .
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 py-3.5 border-t border-line bg-canvas/70 flex items-center justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-surface-muted border border-line-strong text-ink text-xs sm:text-sm font-semibold hover:border-gold/55 transition-colors whitespace-nowrap"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
